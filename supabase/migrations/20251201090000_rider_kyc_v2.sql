-- F1.4 / F1.5 — rider KYC v2
--
-- Adds on top of 20251128100000_kyc_documents_f1_4:
--   * license front AND back, vehicle OR, vehicle CR, verification selfie
--   * per-document review state + rejection note (the rider is told what to fix)
--   * structured unit details (`rider_vehicle_details`)
--   * consent record
--   * draft → pending submit gate (`rider_submit_kyc`) so ops never sees a
--     half-finished application
--
-- Every KYC image is captured in-app with the camera (no gallery uploads), so
-- nothing records a capture source. Ops compares the selfie to the license by
-- eye; automated liveness / face-match stays Phase 2 (docs/PHASE1_LOCKED.md).
--
-- Retention (docs/COMPLIANCE.md): images are kept 12 months after a rider is
-- deactivated. There is no deactivation flag or purge job yet; tracked in
-- docs/PHASE1_STATUS.md.

-- ---------------------------------------------------------------------------
-- 1. rider_kyc_documents — new kinds + review columns
-- ---------------------------------------------------------------------------
alter table public.rider_kyc_documents
  drop constraint rider_kyc_documents_kind_check;

alter table public.rider_kyc_documents
  add constraint rider_kyc_documents_kind_check
  check (
    kind in (
      'government_id',
      'drivers_license_front',
      'drivers_license_back',
      'vehicle_or',
      'vehicle_cr',
      'selfie',
      -- pre-v2 test uploads only (no live riders at cutover); kept so the
      -- constraint can be added without deleting rows
      'drivers_license',
      'vehicle_registration'
    )
  );

alter table public.rider_kyc_documents
  add column review_status text not null default 'pending'
    check (review_status in ('pending', 'approved', 'rejected')),
  add column review_note text,
  add column reviewed_by uuid references public.profiles (id) on delete set null,
  add column reviewed_at timestamptz;

alter table public.rider_kyc_documents
  add constraint rider_kyc_documents_rejection_note
  check (
    review_status <> 'rejected'
    or (review_note is not null and length(btrim(review_note)) >= 10)
  );

-- ---------------------------------------------------------------------------
-- 2. rider_profiles — draft state, submit + consent
-- ---------------------------------------------------------------------------
alter table public.rider_profiles
  drop constraint rider_profiles_kyc_status_check;

alter table public.rider_profiles
  add constraint rider_profiles_kyc_status_check
  check (kyc_status in ('draft', 'pending', 'approved', 'rejected', 'resubmit'));

-- New riders start as drafts; only rider_submit_kyc() moves them to pending.
alter table public.rider_profiles
  alter column kyc_status set default 'draft';

alter table public.rider_profiles
  add column kyc_submitted_at timestamptz,
  add column kyc_consent_at timestamptz,
  add column kyc_consent_version text;

-- ---------------------------------------------------------------------------
-- 3. rider_vehicle_details — structured unit data
-- ---------------------------------------------------------------------------
create table public.rider_vehicle_details (
  rider_id uuid primary key
    references public.rider_profiles (profile_id) on delete cascade,
  plate_number text,
  or_number text,
  cr_number text,
  make text,
  model text,
  color text,
  franchise_number text,
  engine_number text,
  chassis_number text,
  license_number text,
  license_expiry date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger rider_vehicle_details_set_updated_at
  before update on public.rider_vehicle_details
  for each row
  execute function public.set_updated_at();

alter table public.rider_vehicle_details enable row level security;

create policy rider_vehicle_details_select_own
  on public.rider_vehicle_details
  for select
  to authenticated
  using (rider_id = (select auth.uid()));

create policy rider_vehicle_details_insert_own
  on public.rider_vehicle_details
  for insert
  to authenticated
  with check (rider_id = (select auth.uid()));

create policy rider_vehicle_details_update_own
  on public.rider_vehicle_details
  for update
  to authenticated
  using (rider_id = (select auth.uid()))
  with check (rider_id = (select auth.uid()));

grant select, insert, update on table public.rider_vehicle_details to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Client writes always restart review
--
-- Any client upload/replace resets that document to pending and parks the rider
-- back in draft, so ops never approves a file it has not seen. Service-role
-- writes (web-admin) keep their review state.
-- ---------------------------------------------------------------------------
drop trigger if exists rider_kyc_documents_reset_review on public.rider_kyc_documents;
drop function if exists public.rider_kyc_documents_reset_review();

create or replace function public.rider_kyc_documents_guard_review()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Only end-user JWT sessions are the rider; service role, SQL editor and
  -- migrations may set review state directly.
  if coalesce((select auth.role()), '') = 'authenticated' then
    new.review_status := 'pending';
    new.review_note := null;
    new.reviewed_by := null;
    new.reviewed_at := null;

    update public.rider_profiles
    set kyc_status = 'draft', updated_at = now()
    where profile_id = new.rider_id
      and kyc_status <> 'draft';
  end if;

  return new;
end;
$$;

revoke all on function public.rider_kyc_documents_guard_review() from public;

create trigger rider_kyc_documents_guard_review
  before insert or update on public.rider_kyc_documents
  for each row
  execute function public.rider_kyc_documents_guard_review();

-- Changing the unit means the paperwork must be looked at again.
create or replace function public.rider_vehicle_details_guard_review()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce((select auth.role()), '') = 'authenticated' then
    update public.rider_profiles
    set kyc_status = 'draft', updated_at = now()
    where profile_id = new.rider_id
      and kyc_status <> 'draft';
  end if;

  return new;
end;
$$;

revoke all on function public.rider_vehicle_details_guard_review() from public;

create trigger rider_vehicle_details_guard_review
  before insert or update on public.rider_vehicle_details
  for each row
  execute function public.rider_vehicle_details_guard_review();

-- ---------------------------------------------------------------------------
-- 5. RPC: consent record
-- ---------------------------------------------------------------------------
create or replace function public.rider_accept_kyc_consent(p_version text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
begin
  if v_rider_id is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  if p_version is null or length(btrim(p_version)) = 0 then
    raise exception 'consent version required';
  end if;

  update public.rider_profiles
  set
    kyc_consent_at = now(),
    kyc_consent_version = btrim(p_version),
    updated_at = now()
  where profile_id = v_rider_id;

  if not found then
    raise exception 'rider profile required';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. RPC: submit for review (server-enforced completeness gate)
-- ---------------------------------------------------------------------------
create or replace function public.rider_submit_kyc()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
  v_tier smallint;
  v_consent_at timestamptz;
  v_required text[];
  v_missing text[];
  v_vehicle public.rider_vehicle_details;
begin
  if v_rider_id is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  select rp.vehicle_tier, rp.kyc_consent_at
  into v_tier, v_consent_at
  from public.rider_profiles as rp
  where rp.profile_id = v_rider_id;

  if not found then
    raise exception 'rider profile required';
  end if;

  if v_consent_at is null then
    raise exception 'KYC consent required';
  end if;

  -- Keep aligned with requiredKycKindsForTier() in @norte/shared.
  if v_tier = 1 then
    v_required := array['government_id', 'selfie'];
  else
    v_required := array[
      'government_id',
      'drivers_license_front',
      'drivers_license_back',
      'vehicle_or',
      'vehicle_cr',
      'selfie'
    ];
  end if;

  select coalesce(array_agg(k), '{}') into v_missing
  from unnest(v_required) as k
  where not exists (
    select 1
    from public.rider_kyc_documents as d
    where d.rider_id = v_rider_id
      and d.kind = k
      and d.review_status <> 'rejected'
  );

  if cardinality(v_missing) > 0 then
    raise exception 'missing or rejected KYC documents: %', array_to_string(v_missing, ', ');
  end if;

  if v_tier >= 2 then
    select * into v_vehicle
    from public.rider_vehicle_details as v
    where v.rider_id = v_rider_id;

    if not found then
      raise exception 'vehicle details required';
    end if;

    if nullif(btrim(coalesce(v_vehicle.plate_number, '')), '') is null
       or nullif(btrim(coalesce(v_vehicle.or_number, '')), '') is null
       or nullif(btrim(coalesce(v_vehicle.cr_number, '')), '') is null
       or nullif(btrim(coalesce(v_vehicle.make, '')), '') is null
       or nullif(btrim(coalesce(v_vehicle.model, '')), '') is null
       or nullif(btrim(coalesce(v_vehicle.color, '')), '') is null
       or nullif(btrim(coalesce(v_vehicle.license_number, '')), '') is null
       or v_vehicle.license_expiry is null then
      raise exception 'vehicle details incomplete';
    end if;

    if v_vehicle.license_expiry < current_date then
      raise exception 'driver license is expired';
    end if;
  end if;

  update public.rider_profiles
  set
    kyc_status = 'pending',
    kyc_submitted_at = now(),
    updated_at = now()
  where profile_id = v_rider_id
    and kyc_status in ('draft', 'rejected', 'resubmit');

  if not found then
    raise exception 'KYC cannot be submitted in its current state';
  end if;
end;
$$;

revoke all on function public.rider_accept_kyc_consent(text) from public;
revoke all on function public.rider_submit_kyc() from public;
grant execute on function public.rider_accept_kyc_consent(text) to authenticated;
grant execute on function public.rider_submit_kyc() to authenticated;
