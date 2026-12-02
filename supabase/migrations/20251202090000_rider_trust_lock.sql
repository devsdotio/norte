-- F1.8 — rider trust lock (ADR-022)
--
-- Closes, in one place, every path by which a client could set its own trust
-- state, and enforces one rider account per person:
--   1. Grants: `revoke ... from public` left Supabase's direct grants to
--      anon/authenticated in place, so internal helpers such as
--      release_errand_float() were callable without signing in.
--   2. `rider_profiles` accepted a client INSERT with kyc_status = 'approved'.
--   3. Presence RPCs never checked KYC, so a draft rider could go online.
--   4. Name, phone and vehicle details were writable after approval.
--   5. Duplicate identities were only flagged, never blocked.
--
-- Rider writes now go through rider_register / rider_save_identity /
-- rider_save_vehicle / rider_submit_kyc; ops writes through admin_* (service
-- role only). Statuses are editable by the rider in draft, resubmit, rejected.

-- ---------------------------------------------------------------------------
-- 1. Grants
-- ---------------------------------------------------------------------------
-- Future functions and tables start closed; migrations grant what they need.
-- EXECUTE TO PUBLIC is a global default, so it has to be revoked globally.
alter default privileges revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;

do $$
declare
  v_table text;
begin
  foreach v_table in array array[
    'profiles', 'service_zones', 'rider_profiles', 'rider_presence',
    'rider_kyc_documents', 'rider_vehicle_details', 'errands',
    'errand_status_events', 'errand_receipts', 'errand_settlements'
  ]
  loop
    execute format('revoke all on table public.%I from anon, authenticated', v_table);
    execute format('grant select on table public.%I to authenticated', v_table);
  end loop;
end;
$$;

-- Riders see the outcome of a review, not which staff member did it.
revoke select on table public.rider_kyc_documents from authenticated;
grant select (id, rider_id, kind, storage_path, mime_type, review_status, review_note, uploaded_at)
  on table public.rider_kyc_documents to authenticated;

-- Even server code goes through the RPCs below. This also makes a kyc-upload
-- deployed before this migration fail closed instead of bypassing the lock.
revoke insert, update, delete, truncate on table public.rider_kyc_documents from service_role;

-- phone mirrors auth.users and role is ops-managed: column grant, not a trigger.
grant update (display_name, locale) on table public.profiles to authenticated;

do $$
declare
  v_fn regprocedure;
begin
  -- Nothing in this schema is callable without signing in.
  for v_fn in
    select p.oid::regprocedure
    from pg_catalog.pg_proc as p
    where p.pronamespace = 'public'::regnamespace
      and p.prokind = 'f'
      and not exists (
        select 1 from pg_catalog.pg_depend as d
        where d.classid = 'pg_catalog.pg_proc'::regclass
          and d.objid = p.oid
          and d.deptype = 'e'
      )
  loop
    execute format('revoke execute on function %s from public, anon', v_fn);
  end loop;

  -- Trigger bodies, cron jobs and helpers: not callable by a user session.
  for v_fn in
    select p.oid::regprocedure
    from pg_catalog.pg_proc as p
    where p.pronamespace = 'public'::regnamespace
      and (
        p.prorettype = 'pg_catalog.trigger'::regtype
        or p.proname in (
          'log_errand_status_event',
          'release_errand_float',
          'expire_stale_rider_confirms',
          'set_profile_role'
        )
      )
  loop
    execute format('revoke execute on function %s from authenticated', v_fn);
  end loop;
end;
$$;

-- Client table writes replaced by RPCs.
drop policy if exists rider_profiles_insert_own on public.rider_profiles;
drop policy if exists rider_vehicle_details_insert_own on public.rider_vehicle_details;
drop policy if exists rider_vehicle_details_update_own on public.rider_vehicle_details;
-- Never matched (its subquery is itself RLS-filtered); would expose exact
-- location and cash if rider_profiles ever became readable. Customers use
-- match_riders_nearby().
drop policy if exists rider_presence_select_online_for_matching on public.rider_presence;

-- ---------------------------------------------------------------------------
-- 2. Statuses: add 'suspended', force offline when a rider is not approved
-- ---------------------------------------------------------------------------
alter table public.rider_profiles
  drop constraint rider_profiles_kyc_status_check;

alter table public.rider_profiles
  add constraint rider_profiles_kyc_status_check
  check (kyc_status in ('draft', 'pending', 'approved', 'rejected', 'resubmit', 'suspended'));

-- Reason for the current rejected/suspended state; history is in rider_kyc_events.
alter table public.rider_profiles
  add column kyc_status_note text;

-- Was open to any service-role write; now only definer RPCs (which run as
-- postgres), the SQL editor and migrations may change these columns.
create or replace function public.rider_profiles_guard_protected_columns()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (new.kyc_status is distinct from old.kyc_status
      or new.vehicle_tier is distinct from old.vehicle_tier)
     and current_user not in ('postgres', 'supabase_admin') then
    raise exception 'kyc_status and vehicle_tier change only through the rider and admin RPCs'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create or replace function public.rider_profiles_force_offline()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.rider_presence
  set online = false, updated_at = now()
  where rider_id = new.profile_id and online = true;
  return new;
end;
$$;

create trigger rider_profiles_force_offline
  after update of kyc_status on public.rider_profiles
  for each row
  when (new.kyc_status <> 'approved' and old.kyc_status is distinct from new.kyc_status)
  execute function public.rider_profiles_force_offline();

-- Anyone already online without approval (the old RPC allowed it).
update public.rider_presence as pr
set online = false
from public.rider_profiles as rp
where rp.profile_id = pr.rider_id
  and pr.online
  and rp.kyc_status <> 'approved';

-- ---------------------------------------------------------------------------
-- 3. Tables
-- ---------------------------------------------------------------------------
create table public.rider_identities (
  rider_id uuid primary key
    references public.rider_profiles (profile_id) on delete cascade,
  first_name text not null check (length(btrim(first_name)) between 2 and 80),
  middle_name text check (middle_name is null or length(middle_name) <= 80),
  last_name text not null check (length(btrim(last_name)) between 2 and 80),
  birthdate date not null,
  government_id_type text not null
    check (government_id_type in (
      'philsys', 'drivers_license', 'passport', 'umid', 'voters', 'postal', 'prc'
    )),
  government_id_number text not null check (length(government_id_number) <= 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Same name + birthdate is an advisory flag in the admin queue.
create index rider_identities_person_idx
  on public.rider_identities (lower(last_name), lower(first_name), birthdate);

create trigger rider_identities_set_updated_at
  before update on public.rider_identities
  for each row
  execute function public.set_updated_at();

alter table public.rider_identities enable row level security;

create policy rider_identities_select_own
  on public.rider_identities
  for select
  to authenticated
  using (rider_id = (select auth.uid()));

grant select on table public.rider_identities to authenticated, service_role;
revoke insert, update, delete, truncate on table public.rider_identities from service_role;

-- One row per identifier in use. 'identity' holds government ID and license
-- numbers in the same namespace, so a license presented as a government ID on a
-- second account still collides. Taken at submit, so an unfinished draft cannot
-- squat on someone else's number.
create table public.rider_unique_claims (
  kind text not null check (kind in ('identity', 'plate')),
  match_key text not null check (length(match_key) >= 4),
  rider_id uuid not null references public.rider_profiles (profile_id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (kind, match_key)
);

create index rider_unique_claims_rider_idx on public.rider_unique_claims (rider_id);

-- Ops only: RLS on, no policies, no grants.
alter table public.rider_unique_claims enable row level security;

grant select on table public.rider_unique_claims to service_role;
revoke insert, update, delete, truncate on table public.rider_unique_claims from service_role;

-- Append-only remark history: nothing the rider was told is ever overwritten.
create table public.rider_kyc_events (
  id uuid primary key default gen_random_uuid(),
  rider_id uuid not null references public.rider_profiles (profile_id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  event text not null check (event in (
    'submitted', 'document_approved', 'document_rejected', 'approved', 'rejected',
    'reopened', 'suspended', 'reinstated', 'claims_released'
  )),
  document_kind text,
  note text,
  created_at timestamptz not null default now()
);

create index rider_kyc_events_rider_created_idx
  on public.rider_kyc_events (rider_id, created_at desc);

alter table public.rider_kyc_events enable row level security;

create policy rider_kyc_events_select_own
  on public.rider_kyc_events
  for select
  to authenticated
  using (rider_id = (select auth.uid()));

-- Riders read what they were told, not which staff member said it.
grant select (id, rider_id, event, document_kind, note, created_at)
  on table public.rider_kyc_events to authenticated;
grant select on table public.rider_kyc_events to service_role;
revoke insert, update, delete, truncate on table public.rider_kyc_events from service_role;

-- ---------------------------------------------------------------------------
-- 4. Internal helpers (no client EXECUTE)
-- ---------------------------------------------------------------------------
-- Mirrors normalizeKycMatchKey() in @norte/shared.
create or replace function public.kyc_match_key(p_value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    -- ASCII only: look-alike letters (Cyrillic T, full-width digits) would
    -- otherwise slip past the uniqueness rule while looking identical to ops.
    when btrim(p_value) !~ '^[A-Za-z0-9 ./-]+$' then null
    when length(regexp_replace(p_value, '[^A-Za-z0-9]', '', 'g')) >= 4
      -- O/0 and I/1 are the same key: both are common misreadings.
      then translate(upper(regexp_replace(p_value, '[^A-Za-z0-9]', '', 'g')), 'OI', '01')
  end;
$$;

-- Mirrors canEditKyc() in @norte/shared.
create or replace function public.rider_kyc_is_editable(p_status text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_status in ('draft', 'resubmit', 'rejected'), false);
$$;

-- Mirrors requiredKycKindsForTier() in @norte/shared.
create or replace function public.rider_required_kyc_kinds(p_tier smallint)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case
    when p_tier = 1 then array['government_id', 'selfie']
    else array[
      'government_id', 'drivers_license_front', 'drivers_license_back',
      'vehicle_or', 'vehicle_cr', 'selfie'
    ]
  end;
$$;

-- Locks the caller's rider row so an edit cannot interleave with submit/review.
create or replace function public.rider_lock_editable()
returns public.rider_profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.rider_profiles;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  select * into v_row
  from public.rider_profiles
  where profile_id = auth.uid()
  for update;

  if not found then
    raise exception 'Start your rider registration first.';
  end if;

  if not public.rider_kyc_is_editable(v_row.kyc_status) then
    raise exception 'Your details are locked while they are under review or after approval.'
      using errcode = '42501';
  end if;

  return v_row;
end;
$$;

-- Approved riders only. Share lock: ops cannot un-approve mid-call.
create or replace function public.rider_assert_approved(p_rider_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  select rp.kyc_status into v_status
  from public.rider_profiles as rp
  where rp.profile_id = p_rider_id
  for share;

  if v_status is distinct from 'approved' then
    raise exception 'Your rider account must be approved first.' using errcode = '42501';
  end if;
end;
$$;

-- Throws when anything required is missing. p_require_approved: ops approval
-- needs every document approved; submission only needs none rejected.
create or replace function public.rider_assert_kyc_complete(
  p_rider_id uuid,
  p_require_approved boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tier smallint;
  v_consent_at timestamptz;
  v_identity public.rider_identities;
  v_vehicle public.rider_vehicle_details;
  v_missing text[];
begin
  select rp.vehicle_tier, rp.kyc_consent_at
  into v_tier, v_consent_at
  from public.rider_profiles as rp
  where rp.profile_id = p_rider_id;

  if not found then
    raise exception 'rider profile required';
  end if;

  if v_consent_at is null then
    raise exception 'KYC consent required';
  end if;

  select * into v_identity from public.rider_identities where rider_id = p_rider_id;
  if not found or public.kyc_match_key(v_identity.government_id_number) is null then
    raise exception 'Personal details and government ID number are required.';
  end if;

  select coalesce(array_agg(k), '{}') into v_missing
  from unnest(public.rider_required_kyc_kinds(v_tier)) as k
  where not exists (
    select 1
    from public.rider_kyc_documents as d
    where d.rider_id = p_rider_id
      and d.kind = k
      and case
        when p_require_approved then d.review_status = 'approved'
        else d.review_status <> 'rejected'
      end
  );

  if cardinality(v_missing) > 0 then
    raise exception '%: %',
      case when p_require_approved
        then 'Approve every required document first'
        else 'missing or rejected KYC documents'
      end,
      array_to_string(v_missing, ', ');
  end if;

  if v_tier >= 2 then
    select * into v_vehicle
    from public.rider_vehicle_details as v
    where v.rider_id = p_rider_id;

    if not found then
      raise exception 'vehicle details required';
    end if;

    if nullif(btrim(coalesce(v_vehicle.or_number, '')), '') is null
       or nullif(btrim(coalesce(v_vehicle.cr_number, '')), '') is null
       or nullif(btrim(coalesce(v_vehicle.make, '')), '') is null
       or nullif(btrim(coalesce(v_vehicle.model, '')), '') is null
       or nullif(btrim(coalesce(v_vehicle.color, '')), '') is null
       or v_vehicle.license_expiry is null then
      raise exception 'vehicle details incomplete';
    end if;

    -- Must normalise to a usable key or the uniqueness claim would be skipped.
    if public.kyc_match_key(v_vehicle.plate_number) is null then
      raise exception 'Enter the full plate number using letters, numbers, spaces or dashes.';
    end if;
    if public.kyc_match_key(v_vehicle.license_number) is null then
      raise exception 'Enter the full driver''s license number using letters, numbers, spaces or dashes.';
    end if;

    if v_vehicle.license_expiry < current_date then
      raise exception 'driver license is expired';
    end if;
    if v_vehicle.license_expiry > current_date + 7305 then
      raise exception 'Check the license expiry date.';
    end if;
  end if;
end;
$$;

-- (Re)takes this rider's identifiers. The primary key makes a concurrent
-- second account wait and then fail; sorted inserts avoid deadlocks.
create or replace function public.rider_take_claims(p_rider_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tier smallint;
  v_plate text;
  v_claim record;
  v_owner uuid;
begin
  select rp.vehicle_tier into v_tier
  from public.rider_profiles as rp
  where rp.profile_id = p_rider_id;

  if v_tier >= 2 then
    select public.kyc_match_key(v.plate_number) into v_plate
    from public.rider_vehicle_details as v
    where v.rider_id = p_rider_id;
  end if;

  for v_claim in
    select c.kind, c.match_key, min(c.label) as label
    from (
      select 'identity' as kind,
             public.kyc_match_key(i.government_id_number) as match_key,
             'government ID number' as label
      from public.rider_identities as i
      where i.rider_id = p_rider_id
      union all
      select 'identity', public.kyc_match_key(v.license_number), 'license number'
      from public.rider_vehicle_details as v
      where v.rider_id = p_rider_id and v_tier >= 2
      union all
      select 'plate', v_plate, 'plate number'
    ) as c
    where c.match_key is not null
    group by c.kind, c.match_key
    order by c.kind, c.match_key
  loop
    insert into public.rider_unique_claims (kind, match_key, rider_id)
    values (v_claim.kind, v_claim.match_key, p_rider_id)
    on conflict (kind, match_key) do nothing;

    select u.rider_id into v_owner
    from public.rider_unique_claims as u
    where u.kind = v_claim.kind and u.match_key = v_claim.match_key;

    if v_owner is distinct from p_rider_id then
      raise exception 'This % is already registered to another rider account. Contact Norte support if this is a mistake.',
        v_claim.label
        using errcode = '23505';
    end if;
  end loop;

  -- A rider may change unit, but identity numbers are only ever released by ops:
  -- otherwise a rejected rider could free their own ID for a second account.
  delete from public.rider_unique_claims
  where rider_id = p_rider_id
    and kind = 'plate'
    and match_key is distinct from v_plate;
end;
$$;

-- One phone per rider: an email or unconfirmed-phone session is not enough.
create or replace function public.rider_assert_phone_verified()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from auth.users as u
    where u.id = auth.uid()
      and nullif(u.phone, '') is not null
      and u.phone_confirmed_at is not null
  ) then
    raise exception 'Verify your mobile number first.' using errcode = '42501';
  end if;
end;
$$;

-- The public name is always the verified legal name.
create or replace function public.rider_sync_display_name(p_rider_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.profiles as p
  set display_name = i.first_name || ' ' || i.last_name
  from public.rider_identities as i
  where i.rider_id = p_rider_id and p.id = p_rider_id;
$$;

create or replace function public.log_rider_kyc_event(
  p_rider_id uuid,
  p_actor_id uuid,
  p_event text,
  p_document_kind text default null,
  p_note text default null
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.rider_kyc_events (rider_id, actor_id, event, document_kind, note)
  values (p_rider_id, p_actor_id, p_event, p_document_kind, p_note);
$$;

create or replace function public.assert_admin_profile(p_admin_id uuid, p_rider_id uuid)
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

  if p_admin_id = p_rider_id then
    raise exception 'You cannot review your own rider account.' using errcode = '42501';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Name is part of the verified identity once a rider has entered it
-- ---------------------------------------------------------------------------
create or replace function public.profiles_lock_rider_name()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  -- Invoker: a direct client update runs as 'authenticated', the RPCs as postgres.
  if current_user = 'authenticated'
     and exists (
       select 1 from public.rider_identities as i where i.rider_id = new.id
     ) then
    raise exception 'Your name is locked to your verified rider account.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger profiles_lock_rider_name
  before update of display_name on public.profiles
  for each row
  when (new.display_name is distinct from old.display_name)
  execute function public.profiles_lock_rider_name();

-- ---------------------------------------------------------------------------
-- 6. Rider RPCs: registration
-- ---------------------------------------------------------------------------
-- Creates the rider row, or corrects the tier while it is still editable.
create or replace function public.rider_register(p_vehicle_tier smallint)
returns public.rider_profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.rider_profiles;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  if p_vehicle_tier is null or p_vehicle_tier not between 1 and 4 then
    raise exception 'invalid vehicle tier';
  end if;

  perform public.rider_assert_phone_verified();

  perform public.ensure_user_profile();

  insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status)
  values (auth.uid(), p_vehicle_tier, 'draft')
  on conflict (profile_id) do nothing;

  v_row := public.rider_lock_editable();

  if v_row.vehicle_tier is distinct from p_vehicle_tier then
    update public.rider_profiles
    set vehicle_tier = p_vehicle_tier, kyc_status = 'draft', updated_at = now()
    where profile_id = auth.uid()
    returning * into v_row;

    -- The tier sets the float cap, so the unit must be looked at again.
    update public.rider_kyc_documents
    set review_status = 'pending', review_note = null, reviewed_by = null, reviewed_at = null
    where rider_id = auth.uid()
      and kind in ('drivers_license_front', 'drivers_license_back', 'vehicle_or', 'vehicle_cr')
      and review_status = 'approved';
  end if;

  return v_row;
end;
$$;

create or replace function public.rider_save_identity(
  p_first_name text,
  p_middle_name text,
  p_last_name text,
  p_birthdate date,
  p_government_id_type text,
  p_government_id_number text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
begin
  perform public.rider_lock_editable();

  if p_birthdate is null
     or p_birthdate > (current_date - interval '18 years')::date
     or p_birthdate < (current_date - interval '101 years')::date then
    raise exception 'Riders must be at least 18 years old.';
  end if;

  if public.kyc_match_key(p_government_id_number) is null then
    raise exception 'Enter the full ID number using letters, numbers, spaces or dashes.';
  end if;

  insert into public.rider_identities as i (
    rider_id, first_name, middle_name, last_name, birthdate,
    government_id_type, government_id_number
  )
  values (
    v_rider_id,
    btrim(p_first_name),
    nullif(btrim(coalesce(p_middle_name, '')), ''),
    btrim(p_last_name),
    p_birthdate,
    p_government_id_type,
    upper(btrim(p_government_id_number))
  )
  on conflict (rider_id) do update set
    first_name = excluded.first_name,
    middle_name = excluded.middle_name,
    last_name = excluded.last_name,
    birthdate = excluded.birthdate,
    government_id_type = excluded.government_id_type,
    government_id_number = excluded.government_id_number
  where (i.first_name, i.middle_name, i.last_name, i.birthdate,
         i.government_id_type, i.government_id_number)
    is distinct from
        (excluded.first_name, excluded.middle_name, excluded.last_name, excluded.birthdate,
         excluded.government_id_type, excluded.government_id_number);

  -- Saving an unchanged form must not undo document approvals.
  if not found then
    return;
  end if;

  perform public.rider_sync_display_name(v_rider_id);

  -- The ID photo was checked against the old values.
  update public.rider_kyc_documents
  set review_status = 'pending', review_note = null, reviewed_by = null, reviewed_at = null
  where rider_id = v_rider_id
    and kind = 'government_id'
    and review_status = 'approved';

  update public.rider_profiles
  set kyc_status = 'draft', updated_at = now()
  where profile_id = v_rider_id and kyc_status <> 'draft';
end;
$$;

create or replace function public.rider_save_vehicle(
  p_plate_number text,
  p_or_number text,
  p_cr_number text,
  p_make text,
  p_model text,
  p_color text,
  p_franchise_number text,
  p_engine_number text,
  p_chassis_number text,
  p_license_number text,
  p_license_expiry date
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
begin
  perform public.rider_lock_editable();

  insert into public.rider_vehicle_details as v (
    rider_id, plate_number, or_number, cr_number, make, model, color,
    franchise_number, engine_number, chassis_number, license_number, license_expiry
  )
  values (
    v_rider_id,
    nullif(upper(btrim(left(p_plate_number, 60))), ''),
    nullif(btrim(left(p_or_number, 60)), ''),
    nullif(btrim(left(p_cr_number, 60)), ''),
    nullif(btrim(left(p_make, 60)), ''),
    nullif(btrim(left(p_model, 60)), ''),
    nullif(btrim(left(p_color, 60)), ''),
    nullif(btrim(left(p_franchise_number, 60)), ''),
    nullif(btrim(left(p_engine_number, 60)), ''),
    nullif(btrim(left(p_chassis_number, 60)), ''),
    nullif(upper(btrim(left(p_license_number, 60))), ''),
    p_license_expiry
  )
  on conflict (rider_id) do update set
    plate_number = excluded.plate_number,
    or_number = excluded.or_number,
    cr_number = excluded.cr_number,
    make = excluded.make,
    model = excluded.model,
    color = excluded.color,
    franchise_number = excluded.franchise_number,
    engine_number = excluded.engine_number,
    chassis_number = excluded.chassis_number,
    license_number = excluded.license_number,
    license_expiry = excluded.license_expiry
  where (v.plate_number, v.or_number, v.cr_number, v.make, v.model, v.color,
         v.franchise_number, v.engine_number, v.chassis_number,
         v.license_number, v.license_expiry)
    is distinct from
        (excluded.plate_number, excluded.or_number, excluded.cr_number, excluded.make,
         excluded.model, excluded.color, excluded.franchise_number, excluded.engine_number,
         excluded.chassis_number, excluded.license_number, excluded.license_expiry);

  -- Saving an unchanged form must not undo document approvals.
  if not found then
    return;
  end if;

  -- Photos approved against the old values must be looked at again.
  update public.rider_kyc_documents
  set review_status = 'pending', review_note = null, reviewed_by = null, reviewed_at = null
  where rider_id = v_rider_id
    and kind in ('drivers_license_front', 'drivers_license_back', 'vehicle_or', 'vehicle_cr')
    and review_status = 'approved';

  update public.rider_profiles
  set kyc_status = 'draft', updated_at = now()
  where profile_id = v_rider_id and kyc_status <> 'draft';
end;
$$;

-- Superseded by the RPCs above, which do the same reset explicitly.
drop trigger if exists rider_vehicle_details_guard_review on public.rider_vehicle_details;
drop function if exists public.rider_vehicle_details_guard_review();
drop trigger if exists rider_kyc_documents_guard_review on public.rider_kyc_documents;
drop function if exists public.rider_kyc_documents_guard_review();

-- Adds the editable gate: consent given before review stays as given.
create or replace function public.rider_accept_kyc_consent(p_version text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.rider_lock_editable();

  if p_version is null or length(btrim(p_version)) not between 1 and 40 then
    raise exception 'consent version required';
  end if;

  update public.rider_profiles
  set
    kyc_consent_at = now(),
    kyc_consent_version = btrim(p_version),
    updated_at = now()
  where profile_id = auth.uid();
end;
$$;

create or replace function public.rider_submit_kyc()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
begin
  perform public.rider_lock_editable();
  perform public.rider_assert_phone_verified();
  perform public.rider_assert_kyc_complete(v_rider_id, false);
  perform public.rider_take_claims(v_rider_id);

  update public.rider_profiles
  set
    kyc_status = 'pending',
    kyc_status_note = null,
    -- Identifies this exact submission; admin decisions are pinned to it.
    kyc_submitted_at = clock_timestamp(),
    updated_at = now()
  where profile_id = v_rider_id;

  perform public.rider_sync_display_name(v_rider_id);
  perform public.log_rider_kyc_event(v_rider_id, v_rider_id, 'submitted');
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Rider RPCs: KYC gate on presence and accept
-- ---------------------------------------------------------------------------
create or replace function public.rider_update_declared_cash(p_declared_centavos bigint)
returns public.rider_presence
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
  v_tier smallint;
  v_row public.rider_presence;
begin
  if v_rider_id is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  perform public.rider_assert_approved(v_rider_id);

  select rp.vehicle_tier into v_tier
  from public.rider_profiles as rp
  where rp.profile_id = v_rider_id;

  if p_declared_centavos is null
     or p_declared_centavos < 0
     or p_declared_centavos > public.tier_cap_centavos(v_tier) then
    raise exception 'declared cash exceeds tier cap or is negative';
  end if;

  insert into public.rider_presence (rider_id)
  values (v_rider_id)
  on conflict (rider_id) do nothing;

  update public.rider_presence
  set declared_cash_centavos = p_declared_centavos, updated_at = now()
  where rider_id = v_rider_id
    and reserved_float_centavos <= p_declared_centavos
  returning * into v_row;

  if not found then
    raise exception 'reserved float exceeds declared cash';
  end if;

  return v_row;
end;
$$;

create or replace function public.rider_set_online(
  p_online boolean,
  p_zone_id uuid default null,
  p_lng double precision default null,
  p_lat double precision default null
)
returns public.rider_presence
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
  v_row public.rider_presence;
begin
  if v_rider_id is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  -- Going offline is always allowed (sign-out, suspension).
  if not coalesce(p_online, false) then
    update public.rider_presence
    set online = false, updated_at = now()
    where rider_id = v_rider_id
    returning * into v_row;
    return v_row;
  end if;

  perform public.rider_assert_approved(v_rider_id);

  if p_zone_id is null then
    raise exception 'zone_id required when going online';
  end if;

  if not exists (
    select 1 from public.service_zones as z
    where z.id = p_zone_id and z.enabled = true
  ) then
    raise exception 'invalid or disabled zone';
  end if;

  insert into public.rider_presence (rider_id)
  values (v_rider_id)
  on conflict (rider_id) do nothing;

  update public.rider_presence
  set
    online = true,
    zone_id = p_zone_id,
    last_location = case
      when p_lng is not null and p_lat is not null then
        extensions.ST_SetSRID(extensions.ST_MakePoint(p_lng, p_lat), 4326)::extensions.geography
      else last_location
    end,
    last_location_at = case
      when p_lng is not null and p_lat is not null then now()
      else last_location_at
    end,
    updated_at = now()
  where rider_id = v_rider_id
  returning * into v_row;

  return v_row;
end;
$$;

-- Adds the approval check to the F2.3 accept; float logic unchanged.
create or replace function public.rider_accept_errand(p_errand_id uuid)
returns public.errands
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
  v_row public.errands;
  v_from text;
  v_reserve bigint := 0;
  v_tier smallint;
  v_declared bigint;
  v_reserved bigint;
begin
  if v_rider_id is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  perform public.rider_assert_approved(v_rider_id);

  select * into v_row
  from public.errands
  where id = p_errand_id and rider_id = v_rider_id
  for update;

  if not found then
    raise exception 'errand not found';
  end if;

  if v_row.status != 'awaiting_confirm' then
    raise exception 'errand not awaiting confirm';
  end if;

  if v_row.confirm_expires_at is not null and v_row.confirm_expires_at < now() then
    raise exception 'confirm window expired';
  end if;

  v_from := v_row.status;

  if v_row.settlement_mode = 'rider_fronts_cod' and v_row.kind = 'pabili' then
    v_reserve := public.float_reserve_centavos(v_row.estimated_goods_centavos);

    select rp.vehicle_tier into v_tier
    from public.rider_profiles as rp
    where rp.profile_id = v_rider_id;

    select pr.declared_cash_centavos, pr.reserved_float_centavos
    into v_declared, v_reserved
    from public.rider_presence as pr
    where pr.rider_id = v_rider_id
    for update;

    if v_reserve > public.rider_available_float_centavos(v_declared, v_reserved, v_tier) then
      raise exception 'insufficient float to accept';
    end if;

    update public.rider_presence
    set reserved_float_centavos = v_reserved + v_reserve, updated_at = now()
    where rider_id = v_rider_id;
  end if;

  update public.errands
  set
    status = 'confirmed',
    reserved_float_centavos = v_reserve,
    confirm_expires_at = null,
    updated_at = now()
  where id = p_errand_id
  returning * into v_row;

  perform public.log_errand_status_event(p_errand_id, v_from, 'confirmed', v_rider_id);
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Service-role RPCs
-- ---------------------------------------------------------------------------
-- Called by kyc-upload after it stored a new object. Atomic with the status
-- check, so an upload can never replace evidence under review or after approval.
-- Returns the previous object path for cleanup.
create or replace function public.kyc_record_upload(
  p_rider_id uuid,
  p_kind text,
  p_storage_path text,
  p_sha256 text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_previous text;
begin
  select rp.kyc_status into v_status
  from public.rider_profiles as rp
  where rp.profile_id = p_rider_id
  for update;

  if not public.rider_kyc_is_editable(v_status) then
    raise exception 'Your documents are locked while they are under review or after approval.'
      using errcode = '42501';
  end if;

  if split_part(p_storage_path, '/', 1) <> p_rider_id::text then
    raise exception 'storage path must be under the rider folder';
  end if;

  select d.storage_path into v_previous
  from public.rider_kyc_documents as d
  where d.rider_id = p_rider_id and d.kind = p_kind;

  insert into public.rider_kyc_documents (
    rider_id, kind, storage_path, mime_type, sha256, review_status, uploaded_at
  )
  values (p_rider_id, p_kind, p_storage_path, 'image/jpeg', p_sha256, 'pending', now())
  on conflict (rider_id, kind) do update set
    storage_path = excluded.storage_path,
    mime_type = excluded.mime_type,
    sha256 = excluded.sha256,
    review_status = 'pending',
    review_note = null,
    reviewed_by = null,
    reviewed_at = null,
    uploaded_at = excluded.uploaded_at;

  update public.rider_profiles
  set kyc_status = 'draft', updated_at = now()
  where profile_id = p_rider_id and kyc_status <> 'draft';

  return v_previous;
end;
$$;

-- p_submitted_at pins the decision to the submission the admin was looking at:
-- any rider edit (photo, ID number, plate, tier) forces a new submission.
create or replace function public.admin_review_kyc_document(
  p_admin_id uuid,
  p_rider_id uuid,
  p_kind text,
  p_approve boolean,
  p_note text,
  p_submitted_at timestamptz
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_submitted_at timestamptz;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  perform public.assert_admin_profile(p_admin_id, p_rider_id);

  if p_approve is null then
    raise exception 'decision required';
  end if;

  if not p_approve and coalesce(length(v_note), 0) < 10 then
    raise exception 'Give the rider a reason of at least 10 characters.';
  end if;

  select rp.kyc_status, rp.kyc_submitted_at into v_status, v_submitted_at
  from public.rider_profiles as rp
  where rp.profile_id = p_rider_id
  for update;

  if v_status is null
     or v_status not in ('pending', 'resubmit')
     or v_submitted_at is distinct from p_submitted_at then
    raise exception 'This application changed since you opened it. Reload the queue.';
  end if;

  update public.rider_kyc_documents
  set
    review_status = case when p_approve then 'approved' else 'rejected' end,
    review_note = case when p_approve then null else v_note end,
    reviewed_by = p_admin_id,
    reviewed_at = now()
  where rider_id = p_rider_id
    and kind = p_kind;

  if not found then
    raise exception 'That document has not been uploaded yet.';
  end if;

  if not p_approve then
    update public.rider_profiles
    set kyc_status = 'resubmit', updated_at = now()
    where profile_id = p_rider_id;
  end if;

  perform public.log_rider_kyc_event(
    p_rider_id,
    p_admin_id,
    case when p_approve then 'document_approved' else 'document_rejected' end,
    p_kind,
    case when p_approve then null else v_note end
  );
end;
$$;

-- The only way ops moves a rider between states.
--   approved   ← pending / resubmit (complete) or suspended (complete)
--   resubmit   ← suspended               (reason; way back for an incomplete rider)
--   rejected   ← pending / resubmit        (reason; rider may resubmit)
--   pending    ← rejected                  (undo a mistaken reject)
--   suspended  ← any                       (reason; rider is blocked)
create or replace function public.admin_set_rider_status(
  p_admin_id uuid,
  p_rider_id uuid,
  p_status text,
  p_note text default null,
  p_submitted_at timestamptz default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_from text;
  v_submitted_at timestamptz;
  v_event text;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_errand record;
begin
  perform public.assert_admin_profile(p_admin_id, p_rider_id);

  select rp.kyc_status, rp.kyc_submitted_at into v_from, v_submitted_at
  from public.rider_profiles as rp
  where rp.profile_id = p_rider_id
  for update;

  if not found then
    raise exception 'Rider not found';
  end if;

  v_event := case
    when p_status = 'approved' and v_from in ('pending', 'resubmit') then 'approved'
    when p_status in ('approved', 'resubmit') and v_from = 'suspended' then 'reinstated'
    when p_status = 'rejected' and v_from in ('pending', 'resubmit') then 'rejected'
    when p_status = 'pending' and v_from = 'rejected' then 'reopened'
    when p_status = 'suspended' and v_from <> 'suspended' then 'suspended'
  end;

  if v_event is null then
    raise exception 'Cannot change a rider from % to %. Reload the page.', v_from, p_status;
  end if;

  if v_event in ('approved', 'rejected', 'reopened')
     and v_submitted_at is distinct from p_submitted_at then
    raise exception 'This application changed since you opened it. Reload the queue.';
  end if;

  if p_status in ('rejected', 'suspended', 'resubmit') and coalesce(length(v_note), 0) < 10 then
    raise exception 'Give the rider a reason of at least 10 characters.';
  end if;

  if p_status = 'approved' then
    perform public.rider_assert_kyc_complete(p_rider_id, true);
  end if;
  -- Reopening puts the unit back in play, so it needs its plate claim again.
  if p_status in ('approved', 'pending') then
    perform public.rider_take_claims(p_rider_id);
    perform public.rider_sync_display_name(p_rider_id);
  end if;

  -- A rejected unit may be registered by its real owner; the person may not
  -- re-register under another number, so identity claims stay.
  if p_status = 'rejected' then
    delete from public.rider_unique_claims
    where rider_id = p_rider_id and kind = 'plate';
  end if;

  -- A pick the rider can no longer accept goes straight back to the customer.
  -- Confirmed errands stay: the rider may be holding the customer's goods, so
  -- they finish and settle it (ADR-022).
  if p_status = 'suspended' then
    for v_errand in
      select e.id from public.errands as e
      where e.rider_id = p_rider_id and e.status = 'awaiting_confirm'
      for update
    loop
      update public.errands
      set status = 'awaiting_rider', rider_id = null, confirm_expires_at = null,
          updated_at = now()
      where id = v_errand.id;
      perform public.log_errand_status_event(
        v_errand.id, 'awaiting_confirm', 'awaiting_rider', p_admin_id);
    end loop;
  end if;

  update public.rider_profiles
  set
    kyc_status = p_status,
    kyc_status_note = case
      when p_status in ('rejected', 'suspended', 'resubmit') then v_note
    end,
    updated_at = now()
  where profile_id = p_rider_id;

  perform public.log_rider_kyc_event(p_rider_id, p_admin_id, v_event, null, v_note);
end;
$$;

-- Frees numbers this rider no longer needs: a typo, or someone else's ID on a
-- rejected application.
create or replace function public.admin_release_rider_claims(
  p_admin_id uuid,
  p_rider_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  perform public.assert_admin_profile(p_admin_id, p_rider_id);

  select rp.kyc_status into v_status
  from public.rider_profiles as rp
  where rp.profile_id = p_rider_id
  for update;

  if not found then
    raise exception 'Rider not found';
  end if;

  delete from public.rider_unique_claims where rider_id = p_rider_id;

  -- A live application keeps its current numbers; only old ones (typos) go.
  if v_status in ('pending', 'resubmit', 'approved') then
    perform public.rider_take_claims(p_rider_id);
  end if;

  perform public.log_rider_kyc_event(p_rider_id, p_admin_id, 'claims_released');
end;
$$;

-- ---------------------------------------------------------------------------
-- 9. Grants for the functions above
-- ---------------------------------------------------------------------------
do $$
declare
  v_fn regprocedure;
begin
  -- Functions created before the default-privilege change keep their grants, so
  -- set every new one explicitly: closed first, then opened by audience.
  for v_fn in
    select p.oid::regprocedure
    from pg_catalog.pg_proc as p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in (
        'rider_profiles_force_offline', 'profiles_lock_rider_name',
        'rider_assert_phone_verified', 'rider_sync_display_name',
        'kyc_match_key', 'rider_kyc_is_editable', 'rider_required_kyc_kinds',
        'rider_lock_editable', 'rider_assert_approved', 'rider_assert_kyc_complete',
        'rider_take_claims', 'log_rider_kyc_event', 'assert_admin_profile',
        'kyc_record_upload', 'admin_review_kyc_document', 'admin_set_rider_status',
        'admin_release_rider_claims',
        'rider_register', 'rider_save_identity', 'rider_save_vehicle'
      )
  loop
    execute format('revoke all on function %s from public, anon, authenticated', v_fn);
  end loop;

  for v_fn in
    select p.oid::regprocedure
    from pg_catalog.pg_proc as p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in (
        'kyc_record_upload', 'admin_review_kyc_document', 'admin_set_rider_status',
        'admin_release_rider_claims'
      )
  loop
    execute format('grant execute on function %s to service_role', v_fn);
  end loop;

  for v_fn in
    select p.oid::regprocedure
    from pg_catalog.pg_proc as p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('rider_register', 'rider_save_identity', 'rider_save_vehicle')
  loop
    execute format('grant execute on function %s to authenticated', v_fn);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 10. Riders from before this migration
-- ---------------------------------------------------------------------------
-- Claims: approved riders first, then oldest. A clash stays visible as a
-- duplicate flag in the admin queue.
insert into public.rider_unique_claims (kind, match_key, rider_id)
select c.kind, c.match_key, c.rider_id
from (
  select 'identity' as kind, public.kyc_match_key(v.license_number) as match_key,
         v.rider_id, rp.created_at, rp.kyc_status
  from public.rider_vehicle_details as v
  join public.rider_profiles as rp on rp.profile_id = v.rider_id
  where rp.vehicle_tier >= 2
    and rp.kyc_status in ('pending', 'approved', 'resubmit', 'rejected')
  union all
  select 'plate', public.kyc_match_key(v.plate_number), v.rider_id, rp.created_at, rp.kyc_status
  from public.rider_vehicle_details as v
  join public.rider_profiles as rp on rp.profile_id = v.rider_id
  where rp.vehicle_tier >= 2
    and rp.kyc_status in ('pending', 'approved', 'resubmit')
) as c
where c.match_key is not null
order by (c.kyc_status = 'approved') desc, c.created_at
on conflict (kind, match_key) do nothing;

-- No ID number on file means the one-account rule cannot be checked, so they
-- add it and resubmit. Pre-launch: this only touches test riders.
insert into public.rider_kyc_events (rider_id, event, note)
select rp.profile_id, 'reopened', 'Add your personal details and government ID number, then submit again.'
from public.rider_profiles as rp
where rp.kyc_status in ('pending', 'approved');

update public.rider_profiles
set
  kyc_status = 'resubmit',
  kyc_status_note = 'Add your personal details and government ID number, then submit again.'
where kyc_status in ('pending', 'approved');
