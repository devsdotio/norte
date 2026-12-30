-- F4.1 — Pasakay part 1: ride profiles, ride permits, admin review, eligibility, permit retention
-- (docs/superpowers/specs/2026-12-30-pasakay-design.md; ADR-069).
--
-- Switched-off groundwork: nobody can book a ride yet.
--   - rider_ride_profiles     a rider's application per ride type: unit owner or not, the zone that franchised the
--                             tricycle, and how many passengers it carries (a motorcycle carries 1).
--   - rider_ride_permits      one current upload per rider, ride type and permit kind (a motorcycle OR/CR never stands
--                             in for the tricycle's), with its expiry and review. Images live in the private
--                             kyc-documents bucket at {rider_id}/ride/{ride_type}/{kind}/{uuid}.jpg (ride-permit-upload).
--   - rider_apply_ride_type        the rider applies (KYC approved, account not deleted). Changing the franchise
--                                  town, tricycle ownership or passenger limit sends every permit of that type back to
--                                  pending (and moves uploaded_at on); the same application again changes nothing.
--   - ride_permit_record_upload    the Edge Function records an upload (account re-checked under its lock); it
--                                  goes back to pending (RF4).
--   - admin_review_ride_permit     ops approve (and may correct the expiry) or reject with a note, only the
--                                  upload they opened (p_expected_uploaded_at).
--   - rider_ride_eligible          internal; mirrors rideEligibility (packages/shared/src/domain/rides.ts) for
--                                  Part 2's matching. A permit expiring on D is valid through D in Asia/Manila.
--   - F1.16 retention: ride permit images sit in the rider's KYC folder, so kyc_purge_begin already returns them;
--     kyc_purge_candidates now also lists riders with only ride permit rows on file, kyc_purge_finish deletes the
--     permit rows with the rest, and permit rows can't be saved while a purge runs. Ride profiles (no images, no
--     personal details) are kept, like rider_profiles.
--   - ride_fare_for now refuses a fare config of a different ride type than the one priced.
--
-- No errand, KYC or delivery fare behaviour changes. Riders read their own rows; nobody writes from a client.
-- Tests: supabase/tests/ride_permits.test.sql, kyc_retention.test.sql, permission_matrix.

-- ---------------------------------------------------------------------------
-- 1. The permit rules (mirror requiredRidePermitKinds and ridePermitNeedsExpiry)
-- ---------------------------------------------------------------------------
create or replace function public.ride_permit_required_kinds(p_ride_type text, p_is_unit_owner boolean)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case
    when p_ride_type = 'tricycle' then
      array['mtop', 'toda_membership', 'vehicle_or', 'vehicle_cr', 'professional_license', 'ppai_insurance']
      || case when coalesce(p_is_unit_owner, false) then '{}'::text[] else array['operator_authorization'] end
    when p_ride_type = 'motorcycle' then
      array['ltfrb_registration', 'professional_license', 'vehicle_or', 'vehicle_cr', 'passenger_helmet', 'ppai_insurance']
    else '{}'::text[]
  end;
$$;

create or replace function public.ride_permit_needs_expiry(p_kind text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_kind not in ('passenger_helmet', 'operator_authorization');
$$;

-- ---------------------------------------------------------------------------
-- 2. Ride profiles
-- ---------------------------------------------------------------------------
create table public.rider_ride_profiles (
  rider_id uuid not null references public.profiles (id) on delete cascade,
  ride_type text not null check (ride_type in ('tricycle', 'motorcycle')),
  is_unit_owner boolean not null,
  -- The town that franchised the tricycle (MTOP); motorcycles have none.
  franchise_zone_id uuid references public.service_zones (id) on delete restrict,
  passenger_limit smallint not null,
  applied_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (rider_id, ride_type),
  constraint rider_ride_profiles_shape check (
    (ride_type = 'tricycle' and franchise_zone_id is not null and passenger_limit between 1 and 6)
    or (ride_type = 'motorcycle' and franchise_zone_id is null and passenger_limit = 1)
  )
);

comment on table public.rider_ride_profiles is
  'F4.1 Pasakay: a rider''s application per ride type (ownership, franchise zone, passenger limit).';

create index rider_ride_profiles_franchise_zone_idx
  on public.rider_ride_profiles (franchise_zone_id) where franchise_zone_id is not null;

alter table public.rider_ride_profiles enable row level security;

create policy rider_ride_profiles_select_own
  on public.rider_ride_profiles
  for select
  to authenticated
  using (rider_id = (select auth.uid()));

revoke all on table public.rider_ride_profiles from public, anon, authenticated, service_role;
grant select on table public.rider_ride_profiles to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Ride permits
-- ---------------------------------------------------------------------------
create table public.rider_ride_permits (
  id uuid primary key default gen_random_uuid(),
  rider_id uuid not null references public.profiles (id) on delete cascade,
  ride_type text not null check (ride_type in ('tricycle', 'motorcycle')),
  kind text not null check (kind in (
    'mtop', 'toda_membership', 'operator_authorization', 'ltfrb_registration', 'professional_license',
    'vehicle_or', 'vehicle_cr', 'passenger_helmet', 'ppai_insurance'
  )),
  storage_path text not null
    constraint rider_ride_permits_path_prefix
    check (storage_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'),
  mime_type text not null check (mime_type like 'image/%'),
  sha256 text check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  -- Valid through this day in Asia/Manila; null only for kinds that don't expire.
  expires_on date,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  review_note text check (review_note is null or char_length(review_note) <= 500),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  uploaded_at timestamptz not null default now(),
  constraint rider_ride_permits_rider_type_kind_unique unique (rider_id, ride_type, kind)
);

comment on table public.rider_ride_permits is
  'F4.1 Pasakay: the current upload per rider, ride type and permit kind, with expiry and admin review.';

-- The admin review queue, oldest first.
create index rider_ride_permits_pending_idx
  on public.rider_ride_permits (uploaded_at) where status = 'pending';

alter table public.rider_ride_permits enable row level security;

create policy rider_ride_permits_select_own
  on public.rider_ride_permits
  for select
  to authenticated
  using (rider_id = (select auth.uid()));

revoke all on table public.rider_ride_permits from public, anon, authenticated, service_role;
grant select on table public.rider_ride_permits to authenticated, service_role;

-- No permit row saved while the rider's KYC folder is being purged (F1.16, 20260108090000).
create trigger rider_ride_permits_guard_purge
  before insert or update on public.rider_ride_permits
  for each row execute function public.rider_kyc_guard_purge();

-- ---------------------------------------------------------------------------
-- 4. The rider applies for a ride type
-- ---------------------------------------------------------------------------
create or replace function public.rider_apply_ride_type(
  p_ride_type text,
  p_is_unit_owner boolean,
  p_franchise_zone_id uuid,
  p_passenger_limit integer
)
returns public.rider_ride_profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_status text;
  v_zone uuid;
  v_limit integer;
  v_cur public.rider_ride_profiles;
  v_row public.rider_ride_profiles;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;

  select rp.kyc_status into v_status
  from public.rider_profiles as rp
  join public.profiles as p on p.id = rp.profile_id
  where rp.profile_id = v_uid and p.deleted_at is null
  for update of rp;
  if v_status is distinct from 'approved' then
    raise exception 'Your rider account must be approved before you can apply for passenger rides.'
      using errcode = '42501';
  end if;

  if p_ride_type is null or p_ride_type not in ('tricycle', 'motorcycle') then
    raise exception 'Choose tricycle or motorcycle.';
  end if;
  if p_is_unit_owner is null then
    raise exception 'Say whether you own the vehicle.';
  end if;

  if p_ride_type = 'motorcycle' then
    -- A motorcycle carries exactly one passenger and needs no franchise.
    v_zone := null;
    v_limit := 1;
  else
    if p_franchise_zone_id is null
       or not exists (select 1 from public.service_zones as z where z.id = p_franchise_zone_id) then
      raise exception 'Choose the town that franchised your tricycle.';
    end if;
    if p_passenger_limit is null or p_passenger_limit not between 1 and 6 then
      raise exception 'A tricycle carries 1 to 6 passengers.';
    end if;
    v_zone := p_franchise_zone_id;
    v_limit := p_passenger_limit;
  end if;

  select * into v_cur
  from public.rider_ride_profiles as r
  where r.rider_id = v_uid and r.ride_type = p_ride_type
  for update;

  if not found then
    insert into public.rider_ride_profiles (
      rider_id, ride_type, is_unit_owner, franchise_zone_id, passenger_limit, applied_at, updated_at
    )
    values (v_uid, p_ride_type, p_is_unit_owner, v_zone, v_limit, now(), now())
    returning * into v_row;
    return v_row;
  end if;

  -- The same application again changes nothing.
  if (v_cur.is_unit_owner, v_cur.franchise_zone_id, v_cur.passenger_limit::integer)
     is not distinct from (p_is_unit_owner, v_zone, v_limit) then
    return v_cur;
  end if;

  update public.rider_ride_profiles
  set is_unit_owner = p_is_unit_owner,
      franchise_zone_id = v_zone,
      passenger_limit = v_limit,
      updated_at = now()
  where rider_id = v_uid and ride_type = p_ride_type
  returning * into v_row;

  -- A changed application (another franchise town, ownership, or passenger limit) is reviewed again: every
  -- permit of this ride type goes back to pending, as a re-upload does, so approvals for the old facts can't
  -- carry over (an MTOP approved for one town, a raised passenger limit and so a higher fare). Ownership changes
  -- no motorcycle requirement, so a motorcycle owner flip is stored but keeps its approvals.
  if (v_cur.franchise_zone_id, v_cur.passenger_limit::integer) is distinct from (v_zone, v_limit)
     or (p_ride_type = 'tricycle' and v_cur.is_unit_owner is distinct from p_is_unit_owner) then
    -- uploaded_at moves on too, so an admin who opened a permit before the change can't approve it
    -- (admin_review_ride_permit's p_expected_uploaded_at). clock_timestamp(): never the same twice in one transaction.
    update public.rider_ride_permits
    set status = 'pending',
        review_note = null,
        reviewed_by = null,
        reviewed_at = null,
        uploaded_at = clock_timestamp()
    where rider_id = v_uid and ride_type = p_ride_type;
  end if;

  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. ride-permit-upload records an upload (service_role)
-- ---------------------------------------------------------------------------
create or replace function public.ride_permit_record_upload(
  p_rider_id uuid,
  p_ride_type text,
  p_kind text,
  p_storage_path text,
  p_mime text,
  p_sha256 text,
  p_expires_on date
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner boolean;
  v_status text;
  v_prefix text;
  v_id uuid;
begin
  if p_rider_id is null or p_ride_type is null or p_ride_type not in ('tricycle', 'motorcycle') then
    raise exception 'Choose tricycle or motorcycle.';
  end if;

  -- The account is checked again under its lock (same order as rider_apply_ride_type): a rider suspended,
  -- rejected or deleted since applying can't add permits.
  select rp.kyc_status into v_status
  from public.rider_profiles as rp
  join public.profiles as p on p.id = rp.profile_id
  where rp.profile_id = p_rider_id and p.deleted_at is null
  for update of rp;
  if v_status is distinct from 'approved' then
    raise exception 'Your rider account must be approved before you can upload ride permits.'
      using errcode = '42501';
  end if;

  -- One upload at a time per application; also holds off a change of ownership mid-upload.
  select r.is_unit_owner into v_owner
  from public.rider_ride_profiles as r
  where r.rider_id = p_rider_id and r.ride_type = p_ride_type
  for update;
  if not found then
    raise exception 'Apply for % rides before uploading permits.', p_ride_type;
  end if;

  if p_kind is null or not (p_kind = any (public.ride_permit_required_kinds(p_ride_type, v_owner))) then
    raise exception 'That permit isn''t needed for % rides.', p_ride_type;
  end if;

  if p_expires_on is null and public.ride_permit_needs_expiry(p_kind) then
    raise exception 'Enter the date this permit expires.';
  end if;
  if p_expires_on < (now() at time zone 'Asia/Manila')::date then
    raise exception 'This permit has already expired. Upload a current one.';
  end if;

  v_prefix := p_rider_id::text || '/ride/' || p_ride_type || '/' || p_kind || '/';
  if p_storage_path is null or not starts_with(p_storage_path, v_prefix) or position('..' in p_storage_path) > 0 then
    raise exception 'storage path must be under the rider''s ride permit folder';
  end if;
  if p_mime is null or p_mime not like 'image/%' then
    raise exception 'Upload a photo.';
  end if;

  -- A new upload always waits for review again, even after approval (RF4).
  insert into public.rider_ride_permits as p (
    rider_id, ride_type, kind, storage_path, mime_type, sha256, expires_on, status, uploaded_at
  )
  values (p_rider_id, p_ride_type, p_kind, p_storage_path, p_mime, p_sha256, p_expires_on, 'pending', clock_timestamp())
  on conflict (rider_id, ride_type, kind) do update
  set storage_path = excluded.storage_path,
      mime_type = excluded.mime_type,
      sha256 = excluded.sha256,
      expires_on = excluded.expires_on,
      status = 'pending',
      review_note = null,
      reviewed_by = null,
      reviewed_at = null,
      uploaded_at = excluded.uploaded_at
  returning p.id into v_id;

  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Ops review a permit
-- ---------------------------------------------------------------------------
create or replace function public.admin_review_ride_permit(
  p_admin_id uuid,
  p_permit_id uuid,
  p_approve boolean,
  p_expires_on date,
  p_note text,
  p_expected_uploaded_at timestamptz
)
returns public.rider_ride_permits
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_permit public.rider_ride_permits;
  v_expires date;
  v_row public.rider_ride_permits;
begin
  perform public.assert_admin_actor(p_admin_id);

  if p_approve is null then
    raise exception 'decision required';
  end if;
  if not p_approve and coalesce(char_length(v_note), 0) < 10 then
    raise exception 'Give the rider a reason of at least 10 characters.';
  end if;
  if char_length(v_note) > 500 then
    raise exception 'Keep the reason under 500 characters.';
  end if;

  select * into v_permit from public.rider_ride_permits as p where p.id = p_permit_id for update;
  if not found then
    raise exception 'Permit not found.';
  end if;
  -- Only the upload the admin was looking at: a decided permit waits for a new upload.
  if v_permit.status <> 'pending' then
    raise exception 'This permit changed since you opened it. Reload the queue.';
  end if;
  -- p_expected_uploaded_at is the uploaded_at the admin saw. A re-upload or a changed application moves it on
  -- (ride_permit_record_upload, rider_apply_ride_type), so a decision on an older view is refused.
  if p_expected_uploaded_at is null or v_permit.uploaded_at is distinct from p_expected_uploaded_at then
    raise exception 'This permit changed since you opened it. Reload and check it again.';
  end if;

  if p_approve then
    v_expires := coalesce(p_expires_on, v_permit.expires_on);
    if v_expires is null and public.ride_permit_needs_expiry(v_permit.kind) then
      raise exception 'Enter the date this permit expires.';
    end if;
    if v_expires < (now() at time zone 'Asia/Manila')::date then
      raise exception 'This permit has already expired. Reject it and ask for a current one.';
    end if;
  else
    v_expires := v_permit.expires_on;
  end if;

  update public.rider_ride_permits
  set status = case when p_approve then 'approved' else 'rejected' end,
      expires_on = v_expires,
      review_note = v_note,
      reviewed_by = p_admin_id,
      reviewed_at = now()
  where id = p_permit_id
  returning * into v_row;

  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Eligibility (mirrors rideEligibility; internal, for Part 2's matching)
-- ---------------------------------------------------------------------------
-- KYC approved, account active (not deleted, not suspended), a tricycle franchised in p_zone_id (motorcycles
-- ignore the zone), and every required permit for this ride type approved and in date: a permit with
-- expires_on = D is valid through D in Asia/Manila; an approved permit that needs an expiry but has none counts as
-- expired; a rejected one counts as missing.
create or replace function public.rider_ride_eligible(p_rider_id uuid, p_ride_type text, p_zone_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select rp.kyc_status = 'approved'
       and p.deleted_at is null
       and p.customer_status = 'active'
       and (r.ride_type = 'motorcycle' or r.franchise_zone_id = p_zone_id)
       and not exists (
         select 1
         from unnest(public.ride_permit_required_kinds(r.ride_type, r.is_unit_owner)) as k (kind)
         where not exists (
           select 1
           from public.rider_ride_permits as pm
           where pm.rider_id = r.rider_id
             and pm.ride_type = r.ride_type
             and pm.kind = k.kind
             and pm.status = 'approved'
             and case
                   when pm.expires_on is null then not public.ride_permit_needs_expiry(k.kind)
                   else pm.expires_on >= (now() at time zone 'Asia/Manila')::date
                 end
         )
       )
    from public.rider_profiles as rp
    join public.profiles as p on p.id = rp.profile_id
    join public.rider_ride_profiles as r on r.rider_id = rp.profile_id and r.ride_type = p_ride_type
    where rp.profile_id = p_rider_id
  ), false);
$$;

-- ---------------------------------------------------------------------------
-- 8. F1.16 retention: ride permits go with the rider's KYC
-- ---------------------------------------------------------------------------
-- Same as 20260108090000, plus riders whose only file-backed rows left are ride permits.
create or replace function public.kyc_purge_candidates(p_limit integer default 50)
returns table (rider_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select rp.profile_id
  from public.rider_profiles as rp
  join public.profiles as p on p.id = rp.profile_id
  where (rp.kyc_status in ('suspended', 'rejected') or p.deleted_at is not null)
    and public.kyc_purge_due(rp.profile_id)
    and not public.kyc_purge_in_progress(rp.profile_id)
    and (
      exists (select 1 from public.rider_kyc_documents as d where d.rider_id = rp.profile_id)
      or exists (select 1 from public.rider_identities as i where i.rider_id = rp.profile_id)
      or exists (select 1 from public.rider_vehicle_details as v where v.rider_id = rp.profile_id)
      or exists (select 1 from public.rider_ride_permits as rr where rr.rider_id = rp.profile_id)
      or exists (select 1 from storage.objects as o
                 where o.bucket_id = 'kyc-documents' and o.name like rp.profile_id::text || '/%')
    )
  order by rp.kyc_purge_started_at nulls first, rp.profile_id
  limit greatest(1, least(coalesce(p_limit, 50), 200));
$$;

-- Same as 20260108090000, plus the ride permit rows (their images were in the folder kyc_purge_begin returned).
create or replace function public.kyc_purge_finish(p_rider_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_rider_id is null then
    return 'not_due';
  end if;
  -- Serialises with admin status changes and the rider's own KYC saves on this row.
  perform 1 from public.rider_profiles where profile_id = p_rider_id for update;
  if not found or not public.kyc_purge_due(p_rider_id) then
    return 'not_due';
  end if;
  if exists (select 1 from storage.objects as o
             where o.bucket_id = 'kyc-documents' and o.name like p_rider_id::text || '/%') then
    return 'files_left';
  end if;
  -- Already purged and nothing new since: a repeated call does nothing.
  if exists (select 1 from public.rider_profiles where profile_id = p_rider_id and kyc_purged_at is not null)
     and not exists (select 1 from public.rider_kyc_documents where rider_id = p_rider_id)
     and not exists (select 1 from public.rider_identities where rider_id = p_rider_id)
     and not exists (select 1 from public.rider_vehicle_details where rider_id = p_rider_id)
     and not exists (select 1 from public.rider_ride_permits where rider_id = p_rider_id) then
    update public.rider_profiles set kyc_purge_started_at = null where profile_id = p_rider_id;
    return 'not_due';
  end if;

  delete from public.rider_kyc_documents where rider_id = p_rider_id;
  delete from public.rider_identities where rider_id = p_rider_id;
  delete from public.rider_vehicle_details where rider_id = p_rider_id;
  delete from public.rider_ride_permits where rider_id = p_rider_id;

  update public.rider_profiles set kyc_purged_at = now(), kyc_purge_started_at = null where profile_id = p_rider_id;
  -- The name came from the verified identity; a deleted account already reads 'Deleted account'.
  update public.profiles set display_name = 'Rider' where id = p_rider_id and deleted_at is null;
  perform public.log_rider_kyc_event(p_rider_id, null, 'kyc_purged', null,
    'KYC files and details removed after the 12-month retention period.');
  return 'purged';
end;
$$;

-- ---------------------------------------------------------------------------
-- 9. ride_fare_for: refuse a config of another ride type (same body as 20260120090000 otherwise)
-- ---------------------------------------------------------------------------
create or replace function public.ride_fare_for(
  p_config public.zone_ride_fare_config,
  p_ride_type text,
  p_meters integer,
  p_passengers integer,
  p_passenger_limit integer,
  p_trip text,
  p_discounted integer,
  p_discount_permille integer
)
returns table (gross_centavos bigint, discount_centavos bigint, fare_centavos bigint)
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_unit bigint;
  v_limit integer;
  v_gross bigint;
  v_share bigint;
  v_discount bigint;
begin
  if p_ride_type is null or p_ride_type not in ('tricycle', 'motorcycle') then
    raise exception 'unknown ride type %', p_ride_type;
  end if;
  -- A motorcycle fare must never price a tricycle ride, or the reverse.
  if p_config.ride_type is distinct from p_ride_type then
    raise exception 'fare config is for %, not %', p_config.ride_type, p_ride_type;
  end if;
  if p_trip is null or p_trip not in ('regular', 'special') then
    raise exception 'unknown trip %', p_trip;
  end if;
  if p_discount_permille is null or p_discount_permille not between 0 and 1000 then
    raise exception 'discount must be 0 to 1000 permille';
  end if;

  -- Raises on a negative distance, as distanceFareCentavos throws.
  v_unit := public.fare_for_distance(
    p_config.pricing_model, p_config.base_fee_centavos, p_config.included_meters,
    p_config.per_km_centavos, p_config.bands, 0, null,
    p_config.rounding_step_centavos, p_config.max_distance_meters, p_meters
  );
  if v_unit is null then
    return;
  end if;

  v_limit := case when p_ride_type = 'motorcycle' then 1 else coalesce(p_passenger_limit, 0) end;
  if p_passengers is null or p_passengers < 1 or p_passengers > v_limit then
    return;
  end if;
  if p_discounted is null or p_discounted < 0 or p_discounted > p_passengers then
    return;
  end if;

  if p_trip = 'special' then
    if p_ride_type = 'motorcycle' or p_config.special_trip_fee_centavos is null then
      return;
    end if;
    v_gross := p_config.special_trip_fee_centavos + v_unit;
    v_share := v_gross / p_passengers;
  else
    v_gross := case when p_ride_type = 'tricycle' then v_unit * p_passengers else v_unit end;
    v_share := v_unit;
  end if;

  v_discount := (v_share * p_discount_permille / 1000) * p_discounted;
  gross_centavos := v_gross;
  discount_centavos := v_discount;
  fare_centavos := v_gross - v_discount;
  return next;
end;
$$;

-- ---------------------------------------------------------------------------
-- 10. Grants
-- ---------------------------------------------------------------------------
-- internal: rules and eligibility (only other functions call them)
revoke all on function public.ride_permit_required_kinds(text, boolean) from public, anon, authenticated, service_role;
revoke all on function public.ride_permit_needs_expiry(text) from public, anon, authenticated, service_role;
revoke all on function public.rider_ride_eligible(uuid, text, uuid) from public, anon, authenticated, service_role;
revoke all on function public.ride_fare_for(public.zone_ride_fare_config, text, integer, integer, integer, text, integer, integer)
  from public, anon, authenticated, service_role;

-- service: the ride-permit-upload Edge Function, the admin server, the purge (unchanged audiences)
revoke all on function public.ride_permit_record_upload(uuid, text, text, text, text, text, date) from public, anon, authenticated;
grant execute on function public.ride_permit_record_upload(uuid, text, text, text, text, text, date) to service_role;
revoke all on function public.admin_review_ride_permit(uuid, uuid, boolean, date, text, timestamptz) from public, anon, authenticated;
grant execute on function public.admin_review_ride_permit(uuid, uuid, boolean, date, text, timestamptz) to service_role;
revoke all on function public.kyc_purge_candidates(integer) from public, anon, authenticated;
grant execute on function public.kyc_purge_candidates(integer) to service_role;
revoke all on function public.kyc_purge_finish(uuid) from public, anon, authenticated;
grant execute on function public.kyc_purge_finish(uuid) to service_role;

-- client: the signed-in rider
revoke all on function public.rider_apply_ride_type(text, boolean, uuid, integer) from public, anon;
grant execute on function public.rider_apply_ride_type(text, boolean, uuid, integer) to authenticated, service_role;
