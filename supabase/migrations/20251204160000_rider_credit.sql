-- F6.3 / F6.4 / F7.6 — rider commission credit (ADR-028), part 1: the money.
--
-- Riders collect cash at the door, so Norte's 12% commission comes out of
-- prepaid credit. This migration adds where credit lives and how it gets in:
--   - payment_settings     Norte's GCash details + the limits ops can change;
--   - rider_credit_topups  a rider's "I sent ₱X, GCash ref Y" request;
--   - rider_credit_ledger  append-only rows; the balance is their SUM.
-- Part 2 (20251204170000) holds / charges / releases credit per job.
--
-- Ledger rows (mirrors CreditEntry in @norte/shared):
--   topup (+)  approved top-up          hold (−)        commission held at accept
--   release (+) undoes the job's hold    commission (−)  the charge, at delivery
--   adjustment (±) ops correction with a reason
-- One hold and at most one release per job: a hold is open until its release.
-- Top-ups carry a GCash reference number, not a screenshot: rider photos are
-- camera-only, and ops checks the number in Norte's GCash history anyway.

-- ---------------------------------------------------------------------------
-- 1. Payment settings (one row)
-- ---------------------------------------------------------------------------
create table if not exists public.payment_settings (
  id boolean primary key default true check (id),
  gcash_account_name text check (gcash_account_name is null or char_length(btrim(gcash_account_name)) between 2 and 80),
  gcash_number text check (gcash_number is null or gcash_number ~ '^09[0-9]{9}$'),
  min_online_credit_centavos bigint not null default 20000 check (min_online_credit_centavos >= 0),
  topup_min_centavos bigint not null default 10000 check (topup_min_centavos > 0),
  topup_max_centavos bigint not null default 500000,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint payment_settings_topup_range check (topup_max_centavos >= topup_min_centavos)
);

insert into public.payment_settings (id) values (true) on conflict (id) do nothing;

alter table public.payment_settings enable row level security;

-- Riders need Norte's GCash details to top up; nothing here is secret.
drop policy if exists payment_settings_select_signed_in on public.payment_settings;
create policy payment_settings_select_signed_in
  on public.payment_settings for select to authenticated using (true);

revoke all on table public.payment_settings from public, anon, authenticated;
grant select on table public.payment_settings to authenticated;
revoke insert, update, delete, truncate on table public.payment_settings from service_role;
grant select on table public.payment_settings to service_role;

-- ---------------------------------------------------------------------------
-- 2. Top-up requests
-- ---------------------------------------------------------------------------
create table if not exists public.rider_credit_topups (
  id uuid primary key default gen_random_uuid(),
  rider_id uuid not null references public.profiles (id) on delete restrict,
  amount_centavos bigint not null check (amount_centavos > 0),
  gcash_reference text not null check (gcash_reference ~ '^[0-9]{10,16}$'),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  review_note text check (review_note is null or char_length(review_note) between 1 and 500),
  reviewed_by uuid references public.profiles (id) on delete restrict,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint rider_credit_topups_review_shape check (
    (status = 'pending' and reviewed_by is null and reviewed_at is null and review_note is null)
    or (status = 'approved' and reviewed_by is not null and reviewed_at is not null)
    or (status = 'rejected' and reviewed_by is not null and reviewed_at is not null and review_note is not null)
  )
);

-- A GCash transfer can be claimed once (a rejected claim frees the number).
create unique index if not exists rider_credit_topups_reference_idx
  on public.rider_credit_topups (gcash_reference) where status <> 'rejected';
-- Admin queue: oldest pending first.
create index if not exists rider_credit_topups_pending_idx
  on public.rider_credit_topups (created_at) where status = 'pending';
create index if not exists rider_credit_topups_rider_idx
  on public.rider_credit_topups (rider_id, created_at desc);

alter table public.rider_credit_topups enable row level security;

drop policy if exists rider_credit_topups_select_own on public.rider_credit_topups;
create policy rider_credit_topups_select_own
  on public.rider_credit_topups for select to authenticated
  using (rider_id = (select auth.uid()));

revoke all on table public.rider_credit_topups from public, anon, authenticated;
grant select on table public.rider_credit_topups to authenticated;
revoke insert, update, delete, truncate on table public.rider_credit_topups from service_role;
grant select on table public.rider_credit_topups to service_role;

-- ---------------------------------------------------------------------------
-- 3. The ledger
-- ---------------------------------------------------------------------------
create table if not exists public.rider_credit_ledger (
  id uuid primary key default gen_random_uuid(),
  rider_id uuid not null references public.profiles (id) on delete restrict,
  entry text not null check (entry in ('topup', 'hold', 'release', 'commission', 'adjustment')),
  amount_centavos bigint not null,
  job_kind text check (job_kind in ('errand')),
  job_id uuid,
  topup_id uuid references public.rider_credit_topups (id) on delete restrict,
  actor_id uuid references public.profiles (id) on delete restrict,
  reason text check (reason is null or char_length(reason) between 1 and 500),
  created_at timestamptz not null default now(),
  constraint rider_credit_ledger_shape check (
    case entry
      when 'topup' then amount_centavos > 0 and topup_id is not null and job_kind is null and job_id is null
      when 'hold' then amount_centavos < 0 and job_kind is not null and job_id is not null and topup_id is null
      when 'release' then amount_centavos > 0 and job_kind is not null and job_id is not null and topup_id is null
      when 'commission' then amount_centavos < 0 and job_kind is not null and job_id is not null and topup_id is null
      when 'adjustment' then amount_centavos <> 0 and actor_id is not null and reason is not null
        and job_kind is null and job_id is null and topup_id is null
    end
  )
);

-- One hold per job, ever: a job is accepted once. Re-dispatch only happens
-- before accept (awaiting_confirm). If a confirmed job could ever change
-- rider, key this on rider_id too.
create unique index if not exists rider_credit_ledger_job_entry_idx
  on public.rider_credit_ledger (job_kind, job_id, entry)
  where entry in ('hold', 'release', 'commission');
create unique index if not exists rider_credit_ledger_topup_idx
  on public.rider_credit_ledger (topup_id) where entry = 'topup';
-- Balance = sum per rider; history newest first.
create index if not exists rider_credit_ledger_rider_idx
  on public.rider_credit_ledger (rider_id, created_at desc) include (amount_centavos);

alter table public.rider_credit_ledger enable row level security;

drop policy if exists rider_credit_ledger_select_own on public.rider_credit_ledger;
create policy rider_credit_ledger_select_own
  on public.rider_credit_ledger for select to authenticated
  using (rider_id = (select auth.uid()));

revoke all on table public.rider_credit_ledger from public, anon, authenticated;
grant select on table public.rider_credit_ledger to authenticated;
revoke insert, update, delete, truncate on table public.rider_credit_ledger from service_role;
grant select on table public.rider_credit_ledger to service_role;

-- Append-only, even for the table owner (definer functions only insert).
create or replace function public.rider_credit_ledger_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'rider_credit_ledger is append-only';
end;
$$;

drop trigger if exists rider_credit_ledger_append_only on public.rider_credit_ledger;
create trigger rider_credit_ledger_append_only
  before update or delete on public.rider_credit_ledger
  for each row execute function public.rider_credit_ledger_append_only();

revoke all on function public.rider_credit_ledger_append_only() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Internal helpers
-- ---------------------------------------------------------------------------
create or replace function public.rider_credit_available_centavos(p_rider_id uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(l.amount_centavos), 0)::bigint
  from public.rider_credit_ledger as l
  where l.rider_id = p_rider_id;
$$;

-- Serialises every credit write for one rider, so checks and inserts can't interleave.
create or replace function public.rider_credit_lock(p_rider_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('rider_credit:' || p_rider_id::text, 0));
$$;

-- 12% of the delivery fee (ADR-010). Same rounding as rider_settle_errand.
create or replace function public.commission_for_delivery_fee(p_delivery_fee_centavos bigint)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select round(coalesce(p_delivery_fee_centavos, 0) * 0.12)::bigint;
$$;

revoke all on function public.rider_credit_available_centavos(uuid) from public, anon, authenticated, service_role;
revoke all on function public.rider_credit_lock(uuid) from public, anon, authenticated, service_role;
revoke all on function public.commission_for_delivery_fee(bigint) from public, anon;
grant execute on function public.commission_for_delivery_fee(bigint) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. Rider: balance and top-up requests
-- ---------------------------------------------------------------------------
create or replace function public.rider_credit_summary()
returns table (
  available_centavos bigint,
  held_centavos bigint,
  min_online_centavos bigint,
  pending_topup_centavos bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
begin
  if v_rider_id is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  return query
  select
    public.rider_credit_available_centavos(v_rider_id),
    coalesce((
      select -sum(h.amount_centavos)
      from public.rider_credit_ledger as h
      where h.rider_id = v_rider_id and h.entry = 'hold'
        and not exists (
          select 1 from public.rider_credit_ledger as r
          where r.job_kind = h.job_kind and r.job_id = h.job_id and r.entry = 'release'
        )
    ), 0)::bigint,
    (select s.min_online_credit_centavos from public.payment_settings as s where s.id),
    coalesce((
      select sum(t.amount_centavos) from public.rider_credit_topups as t
      where t.rider_id = v_rider_id and t.status = 'pending'
    ), 0)::bigint;
end;
$$;

create or replace function public.rider_request_topup(p_amount_centavos bigint, p_gcash_reference text)
returns public.rider_credit_topups
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
  v_settings public.payment_settings;
  v_reference text := regexp_replace(coalesce(p_gcash_reference, ''), '[\s-]', '', 'g');
  v_row public.rider_credit_topups;
begin
  if v_rider_id is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  perform public.rider_assert_approved(v_rider_id);

  select * into v_settings from public.payment_settings where id;
  if v_settings.gcash_number is null or v_settings.gcash_account_name is null then
    raise exception 'Top-ups aren''t open yet. Contact Norte.';
  end if;

  if p_amount_centavos is null or p_amount_centavos < v_settings.topup_min_centavos then
    raise exception 'Top up at least ₱%.', to_char(v_settings.topup_min_centavos / 100.0, 'FM999,999,990');
  end if;
  if p_amount_centavos > v_settings.topup_max_centavos then
    raise exception 'Top up at most ₱% at a time.', to_char(v_settings.topup_max_centavos / 100.0, 'FM999,999,990');
  end if;
  if v_reference !~ '^[0-9]{10,16}$' then
    raise exception 'Enter the reference number from your GCash receipt.';
  end if;

  perform public.rider_credit_lock(v_rider_id);

  if (select count(*) from public.rider_credit_topups as t
      where t.rider_id = v_rider_id and t.status = 'pending') >= 3 then
    raise exception 'You already have 3 top-ups waiting. Wait for Norte to check them.';
  end if;

  if exists (select 1 from public.rider_credit_topups as t
             where t.gcash_reference = v_reference and t.status <> 'rejected') then
    raise exception 'That GCash reference number was already sent.';
  end if;

  insert into public.rider_credit_topups (rider_id, amount_centavos, gcash_reference)
  values (v_rider_id, p_amount_centavos, v_reference)
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.rider_credit_summary() from public, anon;
revoke all on function public.rider_request_topup(bigint, text) from public, anon;
grant execute on function public.rider_credit_summary() to authenticated;
grant execute on function public.rider_request_topup(bigint, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Admin (service role from web-admin, after its own admin check)
-- ---------------------------------------------------------------------------
create or replace function public.assert_admin_actor(p_admin_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.profiles as p where p.id = p_admin_id and p.role = 'admin'
  ) then
    raise exception 'admin required' using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.assert_admin_actor(uuid) from public, anon, authenticated, service_role;

create or replace function public.admin_review_topup(
  p_admin_id uuid,
  p_topup_id uuid,
  p_approve boolean,
  p_note text
)
returns public.rider_credit_topups
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.rider_credit_topups;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  perform public.assert_admin_actor(p_admin_id);

  if p_approve is null then
    raise exception 'Choose approve or reject.' using errcode = '22023';
  end if;
  if not p_approve and (v_note is null or char_length(v_note) < 10) then
    raise exception 'Give the rider a reason of at least 10 characters.' using errcode = '22023';
  end if;
  if v_note is not null and char_length(v_note) > 500 then
    raise exception 'Keep the note under 500 characters.' using errcode = '22023';
  end if;

  select * into v_row from public.rider_credit_topups where id = p_topup_id for update;
  if not found then
    raise exception 'top-up not found';
  end if;
  if v_row.rider_id = p_admin_id then
    raise exception 'You cannot review your own top-up.' using errcode = '42501';
  end if;
  if v_row.status <> 'pending' then
    raise exception 'This top-up was already reviewed. Refresh the page to see the latest.';
  end if;

  perform public.rider_credit_lock(v_row.rider_id);

  update public.rider_credit_topups
  set status = case when p_approve then 'approved' else 'rejected' end,
      review_note = v_note,
      reviewed_by = p_admin_id,
      reviewed_at = now()
  where id = p_topup_id
  returning * into v_row;

  if p_approve then
    insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, topup_id, actor_id)
    values (v_row.rider_id, 'topup', v_row.amount_centavos, v_row.id, p_admin_id);
  end if;

  return v_row;
end;
$$;

create or replace function public.admin_adjust_rider_credit(
  p_admin_id uuid,
  p_rider_id uuid,
  p_amount_centavos bigint,
  p_reason text
)
returns public.rider_credit_ledger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := btrim(coalesce(p_reason, ''));
  v_row public.rider_credit_ledger;
begin
  perform public.assert_admin_actor(p_admin_id);

  if p_rider_id = p_admin_id then
    raise exception 'You cannot adjust your own credit.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.rider_profiles as rp where rp.profile_id = p_rider_id) then
    raise exception 'rider not found';
  end if;
  if p_amount_centavos is null or p_amount_centavos = 0 then
    raise exception 'Enter an amount to add or take off.' using errcode = '22023';
  end if;
  if abs(p_amount_centavos) > 1000000 then
    raise exception 'Adjust at most ₱10,000 at a time.' using errcode = '22023';
  end if;
  if char_length(v_reason) < 10 then
    raise exception 'Give a reason of at least 10 characters.' using errcode = '22023';
  end if;
  if char_length(v_reason) > 500 then
    raise exception 'Keep the reason under 500 characters.' using errcode = '22023';
  end if;

  perform public.rider_credit_lock(p_rider_id);

  if public.rider_credit_available_centavos(p_rider_id) + p_amount_centavos < 0 then
    raise exception 'That would take the rider''s credit below zero.' using errcode = '22023';
  end if;

  insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason)
  values (p_rider_id, 'adjustment', p_amount_centavos, p_admin_id, v_reason)
  returning * into v_row;

  return v_row;
end;
$$;

create or replace function public.admin_set_payment_settings(
  p_admin_id uuid,
  p_gcash_account_name text,
  p_gcash_number text,
  p_min_online_credit_centavos bigint,
  p_topup_min_centavos bigint,
  p_topup_max_centavos bigint
)
returns public.payment_settings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := nullif(btrim(coalesce(p_gcash_account_name, '')), '');
  v_number text := nullif(regexp_replace(coalesce(p_gcash_number, ''), '[\s-]', '', 'g'), '');
  v_row public.payment_settings;
begin
  perform public.assert_admin_actor(p_admin_id);

  if (v_name is null) <> (v_number is null) then
    raise exception 'Enter both the GCash account name and number, or neither.' using errcode = '22023';
  end if;
  if v_number is not null and v_number !~ '^09[0-9]{9}$' then
    raise exception 'Enter the GCash number as 11 digits starting with 09.' using errcode = '22023';
  end if;
  if p_min_online_credit_centavos is null or p_min_online_credit_centavos < 0
     or p_topup_min_centavos is null or p_topup_min_centavos <= 0
     or p_topup_max_centavos is null or p_topup_max_centavos < p_topup_min_centavos then
    raise exception 'Check the amounts: the smallest top-up must be above zero and not more than the largest.' using errcode = '22023';
  end if;

  update public.payment_settings
  set gcash_account_name = v_name,
      gcash_number = v_number,
      min_online_credit_centavos = p_min_online_credit_centavos,
      topup_min_centavos = p_topup_min_centavos,
      topup_max_centavos = p_topup_max_centavos,
      updated_by = p_admin_id,
      updated_at = now()
  where id
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.admin_review_topup(uuid, uuid, boolean, text) from public, anon, authenticated;
revoke all on function public.admin_adjust_rider_credit(uuid, uuid, bigint, text) from public, anon, authenticated;
revoke all on function public.admin_set_payment_settings(uuid, text, text, bigint, bigint, bigint) from public, anon, authenticated;
grant execute on function public.admin_review_topup(uuid, uuid, boolean, text) to service_role;
grant execute on function public.admin_adjust_rider_credit(uuid, uuid, bigint, text) to service_role;
grant execute on function public.admin_set_payment_settings(uuid, text, text, bigint, bigint, bigint) to service_role;

-- ---------------------------------------------------------------------------
-- Web-admin: balances for the riders on screen (read only; service_role only).
-- One row per rider id passed in; riders with no ledger rows get zeros.
-- ---------------------------------------------------------------------------
create or replace function public.admin_rider_credit_balances(p_rider_ids uuid[])
returns table (rider_id uuid, available_centavos bigint, held_centavos bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select
    r.id,
    coalesce((select sum(l.amount_centavos) from public.rider_credit_ledger as l where l.rider_id = r.id), 0)::bigint,
    coalesce((
      select -sum(h.amount_centavos)
      from public.rider_credit_ledger as h
      where h.rider_id = r.id and h.entry = 'hold'
        and not exists (
          select 1 from public.rider_credit_ledger as x
          where x.job_kind = h.job_kind and x.job_id = h.job_id and x.entry = 'release'
        )
    ), 0)::bigint
  from unnest(coalesce(p_rider_ids, '{}'::uuid[])) as r(id);
$$;

revoke all on function public.admin_rider_credit_balances(uuid[]) from public, anon, authenticated;
grant execute on function public.admin_rider_credit_balances(uuid[]) to service_role;
