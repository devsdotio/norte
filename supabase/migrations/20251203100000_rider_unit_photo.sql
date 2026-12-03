-- F1.7 / ADR-021 (decided 2026-12-03) — every rider photographs their unit.
--
-- New document kind `vehicle_photo`, taken on the Unit step for every tier
-- (Tier 1 included: this is ADR-021's vehicle photo). Submit and ops approval
-- now need it. Make, model and color are no longer typed: ops reads them off
-- the photo, so the submit gate stops requiring them; old values stay stored.
--
-- Cutover: a rider already `pending` without a unit photo cannot be approved
-- until ops sends them back with `resubmit`; no live riders at the pilot yet.
-- Mirrors submitKycKindsForTier() / requiredVehicleFieldsForTier() in @norte/shared.

-- ---------------------------------------------------------------------------
-- 1. Allow the new kind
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
      'vehicle_photo',
      -- pre-v2 test uploads only (see 20251201090000)
      'drivers_license',
      'vehicle_registration'
    )
  );

-- ---------------------------------------------------------------------------
-- 2. Required kinds: the unit photo for every tier
-- ---------------------------------------------------------------------------
create or replace function public.rider_required_kyc_kinds(p_tier smallint)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case
    when p_tier = 1 then array['government_id', 'selfie', 'vehicle_photo']
    else array[
      'government_id', 'drivers_license_front', 'drivers_license_back',
      'vehicle_or', 'vehicle_cr', 'selfie', 'vehicle_photo'
    ]
  end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Submit / approve gate: same as 20251202090000 without make, model, color
-- ---------------------------------------------------------------------------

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

-- ---------------------------------------------------------------------------
-- 4. A new tier means a different unit: its photo is looked at again too
-- ---------------------------------------------------------------------------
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
      and kind in ('drivers_license_front', 'drivers_license_back', 'vehicle_or', 'vehicle_cr', 'vehicle_photo')
      and review_status = 'approved';
  end if;

  return v_row;
end;
$$;

-- Internal helpers stay internal after create or replace (privileges carry
-- over); restated so this file is safe on its own.
revoke all on function public.rider_required_kyc_kinds(smallint) from public, anon, authenticated;
revoke all on function public.rider_assert_kyc_complete(uuid, boolean) from public, anon, authenticated;
