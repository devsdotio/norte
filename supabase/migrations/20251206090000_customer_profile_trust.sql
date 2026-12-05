-- F1.2 — customer name, privacy consent and status
--
-- Customers give a name and accept the privacy notice at sign-up; ops can
-- suspend and reinstate a customer. All three are trust state (ADR-016):
--   - written only by customer_complete_profile (any signed-in user) and
--     admin_set_customer_status (service role, web-admin);
--   - not in the authenticated column grant on profiles, and a trigger refuses
--     any other writer (service role included), as for rider kyc_status.
-- Errand creation starts checking customer_status in a later migration.

-- ---------------------------------------------------------------------------
-- 1. Columns
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column customer_status text not null default 'active'
    check (customer_status in ('active', 'suspended')),
  add column customer_privacy_accepted_at timestamptz,
  add column customer_privacy_version text;

-- Deliberately unchanged: `grant update (display_name, locale) ... to authenticated`
-- (20251202090000) does not list the new columns, so a client UPDATE of them
-- fails with 42501.

create or replace function public.profiles_guard_customer_trust()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  -- Invoker: the RPCs below run as postgres; a service-role or client write does not.
  if (new.customer_status is distinct from old.customer_status
      or new.customer_privacy_accepted_at is distinct from old.customer_privacy_accepted_at
      or new.customer_privacy_version is distinct from old.customer_privacy_version)
     and current_user not in ('postgres', 'supabase_admin') then
    raise exception 'customer status and privacy consent change only through the customer and admin RPCs'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger profiles_guard_customer_trust
  before update of customer_status, customer_privacy_accepted_at, customer_privacy_version
  on public.profiles
  for each row
  execute function public.profiles_guard_customer_trust();

-- ---------------------------------------------------------------------------
-- 2. Status history (append-only, ops only)
-- ---------------------------------------------------------------------------
create table public.customer_status_events (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles (id) on delete cascade,
  from_status text not null check (from_status in ('active', 'suspended')),
  to_status text not null check (to_status in ('active', 'suspended')),
  reason text check (reason is null or char_length(reason) between 1 and 500),
  admin_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check (from_status <> to_status)
);

create index customer_status_events_customer_created_idx
  on public.customer_status_events (customer_id, created_at desc);

-- RLS on, no policies: customers are told their status, not the ops history.
alter table public.customer_status_events enable row level security;

revoke all on table public.customer_status_events from public, anon, authenticated;
grant select on table public.customer_status_events to service_role;
revoke insert, update, delete, truncate on table public.customer_status_events from service_role;

-- ---------------------------------------------------------------------------
-- 3. customer_complete_profile — name + privacy consent (any signed-in role)
-- ---------------------------------------------------------------------------
-- p_display_name null keeps the current name (consent only). Name rules and
-- messages mirror validateCustomerName() in @norte/shared.
create or replace function public.customer_complete_profile(
  p_display_name text,
  p_privacy_version text
)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  -- Mirrors CUSTOMER_PRIVACY_VERSION in @norte/shared
  -- (packages/shared/src/domain/customer-trust.ts); bump both together.
  v_current_version constant text := '2026-12-05';
  v_name text := regexp_replace(p_display_name, '^\s+|\s+$', '', 'g');
  v_row public.profiles;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  if p_privacy_version is distinct from v_current_version then
    raise exception 'Please accept the latest privacy notice.';
  end if;

  if p_display_name is not null then
    if char_length(v_name) < 2 then
      raise exception 'Enter your name (at least 2 characters).';
    end if;
    if char_length(v_name) > 60 then
      raise exception 'Name is too long (max 60 characters).';
    end if;
  end if;

  perform public.ensure_user_profile();

  select * into v_row from public.profiles where id = v_uid for update;

  -- profiles_lock_rider_name only sees direct client updates; this RPC runs as
  -- postgres, so it repeats the rule: a rider's name is their verified name.
  if v_name is not null
     and v_name is distinct from v_row.display_name
     and exists (select 1 from public.rider_identities as i where i.rider_id = v_uid) then
    raise exception 'Your name is locked to your verified rider account.'
      using errcode = '42501';
  end if;

  update public.profiles
  set
    display_name = coalesce(v_name, display_name),
    -- Editing the name later keeps the original acceptance of this version.
    customer_privacy_accepted_at = case
      when customer_privacy_version is not distinct from v_current_version
        then coalesce(customer_privacy_accepted_at, now())
      else now()
    end,
    customer_privacy_version = v_current_version,
    updated_at = now()
  where id = v_uid
  returning * into v_row;

  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. admin_set_customer_status — suspend / reinstate (service role only)
-- ---------------------------------------------------------------------------
-- Suspending does not touch errands already under way (the rider may hold
-- goods); it only blocks new ones once errand creation checks it.
create or replace function public.admin_set_customer_status(
  p_admin_id uuid,
  p_customer_id uuid,
  p_status text,
  p_reason text
)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_from text;
  v_row public.profiles;
begin
  if not exists (
    select 1 from public.profiles as p where p.id = p_admin_id and p.role = 'admin'
  ) then
    raise exception 'admin required' using errcode = '42501';
  end if;

  if p_admin_id = p_customer_id then
    raise exception 'You cannot change your own customer account.' using errcode = '42501';
  end if;

  if p_status is null or p_status not in ('active', 'suspended') then
    raise exception 'Unknown customer status: %', p_status;
  end if;

  if p_status = 'suspended' and coalesce(char_length(v_reason), 0) < 10 then
    raise exception 'Give a reason of at least 10 characters.';
  end if;

  if char_length(v_reason) > 500 then
    raise exception 'Keep the reason under 500 characters.';
  end if;

  select p.customer_status into v_from
  from public.profiles as p
  where p.id = p_customer_id
  for update;

  if not found then
    raise exception 'Customer not found';
  end if;

  if v_from = p_status then
    raise exception 'This customer is already %. Reload the page.', p_status;
  end if;

  update public.profiles
  set customer_status = p_status, updated_at = now()
  where id = p_customer_id
  returning * into v_row;

  insert into public.customer_status_events (customer_id, from_status, to_status, reason, admin_id)
  values (p_customer_id, v_from, p_status, v_reason, p_admin_id);

  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Grants
-- ---------------------------------------------------------------------------
revoke all on function public.profiles_guard_customer_trust() from public, anon, authenticated;

revoke all on function public.customer_complete_profile(text, text) from public, anon, authenticated;
grant execute on function public.customer_complete_profile(text, text) to authenticated;

revoke all on function public.admin_set_customer_status(uuid, uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.admin_set_customer_status(uuid, uuid, text, text) to service_role;
