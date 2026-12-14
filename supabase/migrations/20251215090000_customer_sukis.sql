-- F9.5 — suki riders (ADR-045, plan docs/superpowers/plans/2026-12-14-suki-riders.md).
--
--   customer_sukis        the customer's own list of riders they book directly: one row per pair, an optional private
--                         nickname only the customer sees. Written only by the RPCs below (ADR-016).
--   set_suki              add (after 3 delivered errands together, at most 10) or remove.
--   set_suki_nickname     the customer's private nickname for a suki (1–30 characters, or none).
--   suki_states           per rider the caller has had: short name, errands together, suki yet, can add.
--   my_sukis              the caller's sukis with short name, nickname, tier, errands together and a one-word state
--                         (available / busy / offline) — never a position.
--   rider_errand_is_suki  the rider on an errand sees whether this customer saved them as suki.
--
-- Suki never changes who is offered a job or the order of the rider list (nearest first, match_riders_nearby is
-- unchanged); booking a suki goes through customer_select_rider and all its checks.
-- Numbers match packages/shared/src/domain/suki.ts (SUKI; suki.test.ts reads this file to check).

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. Table
-- ---------------------------------------------------------------------------

create table public.customer_sukis (
  customer_id uuid not null references public.profiles (id) on delete cascade,
  rider_id uuid not null references public.rider_profiles (profile_id) on delete cascade,
  nickname text check (nickname is null or char_length(nickname) between 1 and 30),
  created_at timestamptz not null default now(),
  primary key (customer_id, rider_id),
  constraint customer_sukis_not_self check (customer_id <> rider_id)
);

comment on table public.customer_sukis is
  'F9.5 / ADR-045: riders a customer saved as suki to book directly. The nickname is private to the customer. '
  'Written only by set_suki() and set_suki_nickname().';

-- rider_errand_is_suki and account clean-up look rows up by rider.
create index customer_sukis_rider_idx on public.customer_sukis (rider_id);
-- suki_states / set_suki count a customer's errands with one rider.
create index errands_customer_rider_idx on public.errands (customer_id, rider_id, status) where rider_id is not null;

alter table public.customer_sukis enable row level security;

create policy customer_sukis_select_own on public.customer_sukis
  for select to authenticated
  using (customer_id = (select auth.uid()));

revoke all on table public.customer_sukis from public, anon, authenticated;
grant select on table public.customer_sukis to authenticated;
revoke insert, update, delete, truncate on table public.customer_sukis from service_role;
grant select on table public.customer_sukis to service_role;

-- ---------------------------------------------------------------------------
-- 2. Helpers (internal)
-- ---------------------------------------------------------------------------

-- Delivered errands between a customer and a rider. Uses errands_customer_created_idx.
create or replace function public.suki_errands_together(p_customer_id uuid, p_rider_id uuid)
returns integer
language sql
stable
security invoker
set search_path = ''
as $$
  select count(*)::integer
  from public.errands as e
  where e.customer_id = p_customer_id
    and e.rider_id = p_rider_id
    and e.status = 'delivered';
$$;

-- "Juan D.": verified first name + last initial (RA 10173: the least that lets the customer check the rider).
create or replace function public.rider_short_name(p_rider_id uuid)
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  -- A rider no longer approved shows no verified name.
  select coalesce(
    (select btrim(i.first_name) || ' ' || upper(left(btrim(i.last_name), 1)) || '.'
     from public.rider_identities as i
     inner join public.rider_profiles as rp on rp.profile_id = i.rider_id
     where i.rider_id = p_rider_id and rp.kyc_status = 'approved'),
    'Your rider'
  );
$$;

-- available: online, approved, location from the last 10 minutes, no job under way.
-- busy: online with a job under way. offline: everything else. A word only, never a position.
create or replace function public.rider_availability_word(p_rider_id uuid)
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select case
    when not coalesce(pr.online, false) or rp.kyc_status is distinct from 'approved' then 'offline'
    -- Busy means accepted and under way (a pick still waiting for the rider doesn't count).
    when exists (
      select 1 from public.errands as e
      where e.rider_id = p_rider_id
        and e.status in ('confirmed', 'purchasing', 'picking_up', 'in_transit')
    ) then 'busy'
    when pr.last_location_at is null or pr.last_location_at < now() - interval '10 minutes' then 'offline'
    else 'available'
  end
  from public.rider_profiles as rp
  left join public.rider_presence as pr on pr.rider_id = rp.profile_id
  where rp.profile_id = p_rider_id;
$$;

-- ---------------------------------------------------------------------------
-- 3. Writes
-- ---------------------------------------------------------------------------

create or replace function public.set_suki(p_rider_id uuid, p_on boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_count integer;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_rider_id is null or p_on is null then
    raise exception 'rider and choice are required' using errcode = '22023';
  end if;

  if not p_on then
    delete from public.customer_sukis where customer_id = v_uid and rider_id = p_rider_id;
    return false;
  end if;

  if p_rider_id = v_uid then
    raise exception 'cannot save yourself as suki' using errcode = '22023';
  end if;

  -- One add at a time per customer, so two taps can't pass the cap together.
  perform pg_advisory_xact_lock(hashtextextended('customer_sukis:' || v_uid::text, 0));

  if exists (select 1 from public.customer_sukis where customer_id = v_uid and rider_id = p_rider_id) then
    return true;
  end if;

  if public.suki_errands_together(v_uid, p_rider_id) < 3 then
    raise exception 'suki needs 3 errands together' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.rider_profiles as rp where rp.profile_id = p_rider_id and rp.kyc_status = 'approved'
  ) then
    raise exception 'rider not approved' using errcode = '22023';
  end if;

  select count(*)::integer into v_count from public.customer_sukis where customer_id = v_uid;
  if v_count >= 10 then
    raise exception 'suki list is full' using errcode = '22023';
  end if;

  insert into public.customer_sukis (customer_id, rider_id)
  values (v_uid, p_rider_id)
  on conflict do nothing;
  return true;
end;
$$;

comment on function public.set_suki(uuid, boolean) is
  'F9.5: the caller saves (after 3 delivered errands together, at most 10) or removes a suki rider.';

create or replace function public.set_suki_nickname(p_rider_id uuid, p_nickname text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  -- Trimmed like JavaScript's trim() (any whitespace), so the app and the server agree.
  v_nick text := nullif(regexp_replace(coalesce(p_nickname, ''), '^[[:space:]\u00a0\u3000]+|[[:space:]\u00a0\u3000]+$', '', 'g'), '');
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if v_nick is not null and char_length(v_nick) > 30 then
    raise exception 'nickname too long' using errcode = '22023';
  end if;
  if v_nick ~ '[[:cntrl:]]' then
    raise exception 'nickname has control characters' using errcode = '22023';
  end if;

  update public.customer_sukis
  set nickname = v_nick
  where customer_id = v_uid and rider_id = p_rider_id;
  if not found then
    raise exception 'not your suki' using errcode = 'P0002';
  end if;
  return v_nick;
end;
$$;

comment on function public.set_suki_nickname(uuid, text) is
  'F9.5: the caller''s private nickname for one of their sukis (1–30 characters, or null to clear).';

-- ---------------------------------------------------------------------------
-- 4. Reads
-- ---------------------------------------------------------------------------

-- For riders the caller has had (a delivered errand, or one the rider accepted and is doing now); others are left
-- out, including a rider who was picked but hasn't accepted (their name isn't shown before they take the job).
-- At most 50 ids. One pass over the caller's errands with those riders (errands_customer_rider_idx).
create or replace function public.suki_states(p_rider_ids uuid[])
returns table (rider_id uuid, short_name text, errands_together integer, is_suki boolean, can_add boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with had as (
    select e.rider_id as id, count(*) filter (where e.status = 'delivered')::integer as together
    from public.errands as e
    where auth.uid() is not null
      and e.customer_id = auth.uid()
      and e.rider_id = any ((coalesce(p_rider_ids, '{}'))[1:50])
      and e.rider_id <> auth.uid()
      and e.status in ('delivered', 'confirmed', 'purchasing', 'picking_up', 'in_transit')
    group by e.rider_id
  )
  select
    h.id,
    public.rider_short_name(h.id),
    h.together,
    (s.rider_id is not null),
    (s.rider_id is null and h.together >= 3)
  from had as h
  left join public.customer_sukis as s on s.customer_id = auth.uid() and s.rider_id = h.id;
$$;

create or replace function public.my_sukis()
returns table (
  rider_id uuid,
  short_name text,
  nickname text,
  vehicle_tier smallint,
  errands_together integer,
  availability text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    s.rider_id,
    public.rider_short_name(s.rider_id),
    s.nickname,
    rp.vehicle_tier,
    public.suki_errands_together(s.customer_id, s.rider_id),
    coalesce(public.rider_availability_word(s.rider_id), 'offline'),
    s.created_at
  from public.customer_sukis as s
  inner join public.rider_profiles as rp on rp.profile_id = s.rider_id
  where s.customer_id = auth.uid()
  order by s.created_at
  limit 10;
$$;

-- The errand's rider sees whether the customer saved them as suki, only while the errand is open: on old errands
-- the answer would change when the customer removes them and tell the rider who did.
create or replace function public.rider_errand_is_suki(p_errand_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.errands as e
    inner join public.customer_sukis as s
      on s.customer_id = e.customer_id and s.rider_id = e.rider_id
    where e.id = p_errand_id
      and auth.uid() is not null
      and e.rider_id = auth.uid()
      and e.status in ('awaiting_confirm', 'confirmed', 'purchasing', 'picking_up', 'in_transit')
  );
$$;

-- ---------------------------------------------------------------------------
-- 5. Grants (supabase/tests/permission_matrix.test.sql)
-- ---------------------------------------------------------------------------

revoke all on function public.suki_errands_together(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.rider_short_name(uuid) from public, anon, authenticated, service_role;
revoke all on function public.rider_availability_word(uuid) from public, anon, authenticated, service_role;

revoke all on function public.set_suki(uuid, boolean) from public, anon, authenticated, service_role;
revoke all on function public.set_suki_nickname(uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.suki_states(uuid[]) from public, anon, authenticated, service_role;
revoke all on function public.my_sukis() from public, anon, authenticated, service_role;
revoke all on function public.rider_errand_is_suki(uuid) from public, anon, authenticated, service_role;
grant execute on function public.set_suki(uuid, boolean) to authenticated, service_role;
grant execute on function public.set_suki_nickname(uuid, text) to authenticated, service_role;
grant execute on function public.suki_states(uuid[]) to authenticated, service_role;
grant execute on function public.my_sukis() to authenticated, service_role;
grant execute on function public.rider_errand_is_suki(uuid) to authenticated, service_role;
