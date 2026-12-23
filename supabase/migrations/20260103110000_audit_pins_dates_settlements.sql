-- Audit fixes 2026-12-21, part 2.
--
-- 1. Wrong-pin reports are one per pin per RIDER, not per pin. After a give-back the next rider could neither report
--    the pin (the first rider's report took the key) nor, with an open drop-off report, be let through by
--    rider_arrive_dropoff, which looks for a report filed by the caller. rider_report_wrong_pin is copied from
--    20251204190000 with only its ON CONFLICT target changed. customer_track_record and admin_customers now count
--    distinct pins, so the customer's wrong-pin flag doesn't double.
-- 2. Age and licence-expiry checks use the Bogo calendar day. current_date is the server's (UTC) day, so between
--    00:00 and 08:00 Manila time a rider turning 18 today, or a licence expiring yesterday, was judged on the wrong day.
--    rider_save_identity, rider_save_vehicle (20251203090000) and rider_assert_kyc_complete (20251203100000) are
--    copied with only current_date replaced; CREATE OR REPLACE keeps their grants.
-- 3. errand_settlements is append-only, as rider_credit_ledger is: the door-settlement record is the money evidence,
--    and nothing in the apps or RPCs updates or deletes it. Revoked from service_role too, so a web-admin bug can't
--    rewrite it.

set local lock_timeout = '5s';

-- 1 -------------------------------------------------------------------------
alter table public.job_pin_reports drop constraint job_pin_reports_one_per_pin;
alter table public.job_pin_reports
  add constraint job_pin_reports_one_per_rider_pin unique (job_kind, job_id, pin, rider_id);

create or replace function public.rider_report_wrong_pin(
  p_errand_id uuid,
  p_pin text,
  p_note text default null
)
returns public.job_pin_reports
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
  v_row public.errands;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_report public.job_pin_reports;
  v_location extensions.geography;
  v_location_at timestamptz;
begin
  if v_rider_id is null then
    raise exception 'not authenticated';
  end if;

  select * into v_row
  from public.errands
  where id = p_errand_id and rider_id = v_rider_id
  for update;

  if not found then
    raise exception 'errand not found';
  end if;

  if v_row.status not in ('confirmed', 'purchasing', 'picking_up', 'in_transit') then
    raise exception 'This errand has already ended, so the pin can''t be reported.';
  end if;

  if p_pin is null or p_pin not in ('pickup', 'dropoff') then
    raise exception 'Choose which pin was wrong.' using errcode = '22023';
  end if;

  if p_pin = 'pickup' and v_row.pickup_location is null then
    raise exception 'This errand has no store pin. Report the drop-off pin instead.' using errcode = '22023';
  end if;

  if v_note is not null and char_length(v_note) > 300 then
    raise exception 'Keep the note under 300 characters.' using errcode = '22023';
  end if;

  select pr.last_location, pr.last_location_at
  into v_location, v_location_at
  from public.rider_presence as pr
  where pr.rider_id = v_rider_id;

  insert into public.job_pin_reports (
    job_kind, job_id, pin, rider_id, customer_id, job_status, note, rider_location, rider_location_at
  )
  values (
    'errand', p_errand_id, p_pin, v_rider_id, v_row.customer_id, v_row.status, v_note, v_location, v_location_at
  )
  on conflict (job_kind, job_id, pin, rider_id) do nothing -- audit 2026-12-21: per rider
  returning * into v_report;

  if v_report.id is null then
    raise exception 'You already reported this pin. Norte will look into it.';
  end if;

  return v_report;
end;
$$;

revoke all on function public.rider_report_wrong_pin(uuid, text, text) from public, anon;

-- The customer's wrong-pin flag counts pins, not reports: two riders reporting the same bad pin after a give-back
-- are one mistake by the customer. Copied from 20251206120000 with only the count changed; grants are kept.
create or replace function public.customer_track_record(p_customer_id uuid)
returns table (delivered_count int, at_fault_cancel_count int, wrong_pin_reports int)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select count(*)::int from public.errands as e
     where e.customer_id = p_customer_id and e.status = 'delivered'),
    (select count(*)::int from public.errand_cancel_cases as c
     where c.customer_id = p_customer_id and c.customer_at_fault),
    -- audit 2026-12-21: one per pin, however many riders reported it.
    (select count(distinct (r.job_kind, r.job_id, r.pin))::int from public.job_pin_reports as r
     where r.customer_id = p_customer_id);
$$;

create or replace function public.admin_customers(p_admin_id uuid)
returns table (
  id uuid,
  display_name text,
  phone text,
  created_at timestamptz,
  customer_status text,
  delivered_count int,
  at_fault_cancel_count int,
  wrong_pin_reports int
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin_actor(p_admin_id);

  return query
  with errand_counts as (
    select e.customer_id, count(*) filter (where e.status = 'delivered')::int as delivered
    from public.errands as e
    group by e.customer_id
  ),
  fault_counts as (
    select c.customer_id, count(*)::int as at_fault
    from public.errand_cancel_cases as c
    where c.customer_at_fault
    group by c.customer_id
  ),
  pin_counts as (
    -- audit 2026-12-21: one per pin, however many riders reported it.
    select r.customer_id, count(distinct (r.job_kind, r.job_id, r.pin))::int as reports
    from public.job_pin_reports as r
    group by r.customer_id
  )
  select
    p.id,
    p.display_name,
    p.phone,
    p.created_at,
    p.customer_status,
    coalesce(ec.delivered, 0),
    coalesce(fc.at_fault, 0),
    coalesce(pc.reports, 0)
  from public.profiles as p
  left join errand_counts as ec on ec.customer_id = p.id
  left join fault_counts as fc on fc.customer_id = p.id
  left join pin_counts as pc on pc.customer_id = p.id
  where (
      p.role = 'customer'
      and not exists (select 1 from public.rider_profiles as rp where rp.profile_id = p.id)
    )
    or ec.customer_id is not null
  order by p.created_at desc;
end;
$$;


-- 2 -------------------------------------------------------------------------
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
     or p_birthdate > ((now() at time zone 'Asia/Manila')::date /* audit 2026-12-21 */ - interval '18 years')::date
     or p_birthdate < ((now() at time zone 'Asia/Manila')::date /* audit 2026-12-21 */ - interval '101 years')::date then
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
    if p_license_expiry < (now() at time zone 'Asia/Manila')::date /* audit 2026-12-21 */ then
      raise exception 'This driver''s license has expired. Renew it before applying.';
    end if;
    if p_license_expiry > (now() at time zone 'Asia/Manila')::date /* audit 2026-12-21 */ + 7305 then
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

    if v_vehicle.license_expiry < (now() at time zone 'Asia/Manila')::date /* audit 2026-12-21 */ then
      raise exception 'driver license is expired';
    end if;
    if v_vehicle.license_expiry > (now() at time zone 'Asia/Manila')::date /* audit 2026-12-21 */ + 7305 then
      raise exception 'Check the license expiry date.';
    end if;
  end if;
end;
$$;

-- 3 -------------------------------------------------------------------------
revoke insert, update, delete, truncate on table public.errand_settlements from public, anon, authenticated;
revoke insert, update, delete, truncate on table public.errand_settlements from service_role;
