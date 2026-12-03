-- F1.8 / ADR-022 — rider registration: validate on save, not only on submit.
--
-- Before this, `rider_save_identity` left name length and ID type to table
-- checks (raw "violates check constraint" errors reached the rider), and
-- `rider_save_vehicle` cut every field to 60 characters without saying so and
-- accepted an expired license until submit. Both now refuse bad input with a
-- sentence the app can show as-is. Mirrors `validateRiderIdentity` and
-- `validateRiderVehicle` in @norte/shared.

-- ---------------------------------------------------------------------------
-- 1. Name check — digits and symbols never appear on a Philippine ID.
--    A deny list, so accented letters and ñ pass whatever the DB collation.
-- ---------------------------------------------------------------------------
create or replace function public.rider_name_is_valid(p_value text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_value !~ '[]0-9!@#$%^&*()_+=<>?/\\|{}~`;:",[]';
$$;

revoke all on function public.rider_name_is_valid(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. rider_save_identity — same upsert as 20251202090000, checks first.
-- ---------------------------------------------------------------------------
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
  v_middle text := nullif(btrim(coalesce(p_middle_name, '')), '');
begin
  perform public.rider_lock_editable();

  if length(btrim(coalesce(p_first_name, ''))) < 2 then
    raise exception 'Enter your first name as printed on your ID.';
  end if;
  if length(btrim(coalesce(p_last_name, ''))) < 2 then
    raise exception 'Enter your last name as printed on your ID.';
  end if;
  if length(btrim(p_first_name)) > 80
     or length(btrim(p_last_name)) > 80
     or length(coalesce(v_middle, '')) > 80 then
    raise exception 'Keep each name to 80 characters or fewer.';
  end if;
  if not public.rider_name_is_valid(p_first_name)
     or not public.rider_name_is_valid(p_last_name)
     or not public.rider_name_is_valid(coalesce(v_middle, '')) then
    raise exception 'Use letters only in your name — no numbers or symbols.';
  end if;

  if p_birthdate is null
     or p_birthdate > (current_date - interval '18 years')::date
     or p_birthdate < (current_date - interval '101 years')::date then
    raise exception 'Riders must be at least 18 years old.';
  end if;

  if p_government_id_type is null or p_government_id_type not in (
    'philsys', 'drivers_license', 'passport', 'umid', 'voters', 'postal', 'prc'
  ) then
    raise exception 'Choose the ID you will photograph.';
  end if;

  if length(btrim(coalesce(p_government_id_number, ''))) > 60 then
    raise exception 'Keep the ID number to 60 characters or fewer.';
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
    v_middle,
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

-- ---------------------------------------------------------------------------
-- 3. rider_save_vehicle — refuse instead of truncating; check what is given.
--    Required-field presence stays a submit-time rule (rider_assert_kyc_complete)
--    so a Tier 1 rider, or a half-filled draft, can still save.
-- ---------------------------------------------------------------------------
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

  if exists (
    select 1
    from unnest(array[
      p_plate_number, p_or_number, p_cr_number, p_make, p_model, p_color,
      p_franchise_number, p_engine_number, p_chassis_number, p_license_number
    ]) as f(value)
    where length(btrim(f.value)) > 60
  ) then
    raise exception 'Keep each unit detail to 60 characters or fewer.';
  end if;

  if nullif(btrim(coalesce(p_plate_number, '')), '') is not null
     and public.kyc_match_key(p_plate_number) is null then
    raise exception 'Enter the full plate number using letters, numbers, spaces or dashes.';
  end if;
  if nullif(btrim(coalesce(p_license_number, '')), '') is not null
     and public.kyc_match_key(p_license_number) is null then
    raise exception 'Enter the full driver''s license number using letters, numbers, spaces or dashes.';
  end if;

  if p_license_expiry is not null then
    if p_license_expiry < current_date then
      raise exception 'This driver''s license has expired. Renew it before applying.';
    end if;
    if p_license_expiry > current_date + 7305 then
      raise exception 'Check the license expiry date.';
    end if;
  end if;

  insert into public.rider_vehicle_details as v (
    rider_id, plate_number, or_number, cr_number, make, model, color,
    franchise_number, engine_number, chassis_number, license_number, license_expiry
  )
  values (
    v_rider_id,
    nullif(upper(btrim(p_plate_number)), ''),
    nullif(btrim(p_or_number), ''),
    nullif(btrim(p_cr_number), ''),
    nullif(btrim(p_make), ''),
    nullif(btrim(p_model), ''),
    nullif(btrim(p_color), ''),
    nullif(btrim(p_franchise_number), ''),
    nullif(btrim(p_engine_number), ''),
    nullif(btrim(p_chassis_number), ''),
    nullif(upper(btrim(p_license_number)), ''),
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

  -- Photos approved against the old values must be looked at again
  -- (the unit photo shows the plate; kind added in 20251203100000).
  update public.rider_kyc_documents
  set review_status = 'pending', review_note = null, reviewed_by = null, reviewed_at = null
  where rider_id = v_rider_id
    and kind in ('drivers_license_front', 'drivers_license_back', 'vehicle_or', 'vehicle_cr', 'vehicle_photo')
    and review_status = 'approved';

  update public.rider_profiles
  set kyc_status = 'draft', updated_at = now()
  where profile_id = v_rider_id and kyc_status <> 'draft';
end;
$$;
