-- F4.1 Pasakay part 1 — ride profiles, ride permits, admin review, eligibility, permit retention
-- (20260121090000_pasakay_ride_permits.sql). Run with: pnpm test:db
-- rider_ride_eligible mirrors rideEligibility in packages/shared/src/domain/rides.ts.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

-- a1 admin · c1 customer · d1 rider (KYC approved) · d2 another approved rider · d3 rider with KYC pending
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at) values
  ('00000000-0000-4000-8000-0000000043a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990004301', now()),
  ('00000000-0000-4000-8000-0000000043c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990004302', now()),
  ('00000000-0000-4000-8000-0000000043d1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990004303', now()),
  ('00000000-0000-4000-8000-0000000043d2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990004304', now()),
  ('00000000-0000-4000-8000-0000000043d3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990004305', now());
update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-0000000043a1';
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values
  ('00000000-0000-4000-8000-0000000043d1', 2, 'approved'),
  ('00000000-0000-4000-8000-0000000043d2', 2, 'approved'),
  ('00000000-0000-4000-8000-0000000043d3', 2, 'pending');

create function pg_temp.bogo() returns uuid language sql as
  $$select id from public.service_zones where slug = 'bogo-city'$$;
grant execute on function pg_temp.bogo() to public;
create function pg_temp.act_as(p_id text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.act_as(text) to public;
create function pg_temp.today() returns date language sql as
  $$select (now() at time zone 'Asia/Manila')::date$$;
grant execute on function pg_temp.today() to public;

-- Uploads one permit for a rider, as the ride-permit-upload Edge Function does.
create function pg_temp.up(p_rider text, p_type text, p_kind text, p_expires date default (now() at time zone 'Asia/Manila')::date + 365)
returns uuid language sql as
  $$select public.ride_permit_record_upload(p_rider::uuid, p_type, p_kind,
      p_rider || '/ride/' || p_type || '/' || p_kind || '/' || gen_random_uuid() || '.jpg',
      'image/jpeg', repeat('a', 64), p_expires)$$;
-- Reviews a permit as the admin who opened it; p_seen is the uploaded_at they saw (default: the current one).
create function pg_temp.review(p_permit uuid, p_approve boolean, p_expires date default null, p_note text default null,
                               p_seen timestamptz default null)
returns public.rider_ride_permits language sql as
  $$select public.admin_review_ride_permit('00000000-0000-4000-8000-0000000043a1', p_permit, p_approve, p_expires, p_note,
      coalesce(p_seen, (select pm.uploaded_at from public.rider_ride_permits as pm where pm.id = p_permit)))$$;
create function pg_temp.eligible(p_rider text, p_type text, p_zone uuid default null)
returns boolean language sql as
  $$select public.rider_ride_eligible(p_rider::uuid, p_type, coalesce(p_zone, pg_temp.bogo()))$$;
create function pg_temp.permit(p_rider text, p_type text, p_kind text) returns uuid language sql as
  $$select id from public.rider_ride_permits where rider_id = p_rider::uuid and ride_type = p_type and kind = p_kind$$;

-- 1. Applying for a ride type -----------------------------------------------------------------
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000043d3');
select throws_ok(
  $$select public.rider_apply_ride_type('tricycle', true, pg_temp.bogo(), 3)$$,
  '42501', null, 'a rider whose KYC isn''t approved cannot apply');
select pg_temp.act_as('00000000-0000-4000-8000-0000000043c1');
select throws_ok(
  $$select public.rider_apply_ride_type('tricycle', true, pg_temp.bogo(), 3)$$,
  '42501', null, 'a customer with no rider profile cannot apply');

select pg_temp.act_as('00000000-0000-4000-8000-0000000043d1');
select throws_ok(
  $$select public.rider_apply_ride_type('tricycle', true, null, 3)$$,
  'P0001', null, 'a tricycle needs the zone that franchised it');
select throws_ok(
  $$select public.rider_apply_ride_type('tricycle', true, pg_temp.bogo(), 7)$$,
  'P0001', null, 'a tricycle carries 1 to 6 passengers');
select throws_ok(
  $$select public.rider_apply_ride_type('jeepney', true, pg_temp.bogo(), 1)$$,
  'P0001', null, 'an unknown ride type is refused');
select is(
  (select passenger_limit::int from public.rider_apply_ride_type('motorcycle', true, null, 4)),
  1, 'a motorcycle application stores passenger_limit = 1 whatever is passed');
select is(
  (select franchise_zone_id from public.rider_apply_ride_type('motorcycle', true, pg_temp.bogo(), 2)),
  null::uuid, 'a motorcycle keeps no franchise zone');
select is(
  (select array[passenger_limit::int] from public.rider_apply_ride_type('tricycle', true, pg_temp.bogo(), 3)),
  array[3], 'a tricycle application stores its passenger limit');
select is((select count(*)::int from public.rider_ride_profiles), 2,
  'the rider reads their own two ride profiles');
select throws_ok(
  $$insert into public.rider_ride_profiles (rider_id, ride_type, is_unit_owner, passenger_limit)
    values ('00000000-0000-4000-8000-0000000043d1', 'motorcycle', true, 1)$$,
  '42501', null, 'no client writes to ride profiles');
select throws_ok(
  $$update public.rider_ride_permits set status = 'approved'$$,
  '42501', null, 'no client writes to ride permits');
select throws_ok(
  $$select public.ride_permit_record_upload('00000000-0000-4000-8000-0000000043d1', 'tricycle', 'mtop',
      '00000000-0000-4000-8000-0000000043d1/ride/tricycle/mtop/x.jpg', 'image/jpeg', null, current_date + 30)$$,
  '42501', null, 'a rider cannot call ride_permit_record_upload directly');
select throws_ok(
  $$select public.admin_review_ride_permit('00000000-0000-4000-8000-0000000043d1', gen_random_uuid(), true, null, null, now())$$,
  '42501', null, 'a rider cannot call admin_review_ride_permit');
select throws_ok(
  $$select public.rider_ride_eligible('00000000-0000-4000-8000-0000000043d1', 'tricycle', pg_temp.bogo())$$,
  '42501', null, 'a rider cannot call rider_ride_eligible');
select pg_temp.act_as('00000000-0000-4000-8000-0000000043c1');
select throws_ok(
  $$select public.admin_review_ride_permit('00000000-0000-4000-8000-0000000043c1', gen_random_uuid(), true, null, null, now())$$,
  '42501', null, 'a customer cannot call admin_review_ride_permit');
select throws_ok(
  $$select public.ride_permit_record_upload('00000000-0000-4000-8000-0000000043c1', 'tricycle', 'mtop',
      '00000000-0000-4000-8000-0000000043c1/ride/tricycle/mtop/x.jpg', 'image/jpeg', null, current_date + 30)$$,
  '42501', null, 'a customer cannot call ride_permit_record_upload');
select throws_ok(
  $$select public.rider_ride_eligible('00000000-0000-4000-8000-0000000043d1', 'tricycle', pg_temp.bogo())$$,
  '42501', null, 'a customer cannot call rider_ride_eligible');
select is((select count(*)::int from public.rider_ride_profiles), 0, 'a customer reads no ride profiles');
reset role;

-- 2. Recording uploads ------------------------------------------------------------------------
select throws_ok(
  $$select pg_temp.up('00000000-0000-4000-8000-0000000043d1', 'motorcycle', 'mtop')$$,
  'P0001', null, 'mtop is refused for a motorcycle');
select throws_ok(
  $$select pg_temp.up('00000000-0000-4000-8000-0000000043d1', 'tricycle', 'operator_authorization', null)$$,
  'P0001', null, 'an owner needs no operator authorisation, so it is refused');
select throws_ok(
  $$select pg_temp.up('00000000-0000-4000-8000-0000000043d1', 'tricycle', 'ppai_insurance', null)$$,
  'P0001', null, 'a missing expiry for ppai_insurance is refused');
select throws_ok(
  $$select pg_temp.up('00000000-0000-4000-8000-0000000043d1', 'tricycle', 'mtop', pg_temp.today() - 1)$$,
  'P0001', null, 'an already expired permit is refused');
select throws_ok(
  $$select public.ride_permit_record_upload('00000000-0000-4000-8000-0000000043d1', 'tricycle', 'mtop',
      '00000000-0000-4000-8000-0000000043d2/ride/tricycle/mtop/x.jpg', 'image/jpeg', null, current_date + 30)$$,
  'P0001', null, 'a path outside the rider''s own ride folder is refused');
select throws_ok(
  $$select pg_temp.up('00000000-0000-4000-8000-0000000043d2', 'tricycle', 'mtop')$$,
  'P0001', null, 'a rider who hasn''t applied for the type cannot upload for it');
select throws_ok(
  $$select pg_temp.up('00000000-0000-4000-8000-0000000043d3', 'tricycle', 'mtop')$$,
  '42501', null, 'a rider whose KYC isn''t approved cannot upload');
select lives_ok(
  $$select pg_temp.up('00000000-0000-4000-8000-0000000043d1', 'motorcycle', 'passenger_helmet', null)$$,
  'a helmet photo needs no expiry');

-- Every tricycle permit the owner needs: uploaded, pending, not yet eligible.
select pg_temp.up('00000000-0000-4000-8000-0000000043d1', 'tricycle', k)
from unnest(array['mtop', 'toda_membership', 'vehicle_or', 'vehicle_cr', 'professional_license', 'ppai_insurance']) as k;
select is((select count(*)::int from public.rider_ride_permits
           where rider_id = '00000000-0000-4000-8000-0000000043d1' and ride_type = 'tricycle' and status = 'pending'),
  6, 'six tricycle permits wait for review');
select ok(not pg_temp.eligible('00000000-0000-4000-8000-0000000043d1', 'tricycle'), 'pending permits are not eligible');

-- 3. Admin review -----------------------------------------------------------------------------
select throws_ok(
  $$select pg_temp.review(pg_temp.permit('00000000-0000-4000-8000-0000000043d1', 'tricycle', 'mtop'), false)$$,
  'P0001', null, 'rejecting without a note is refused');
select throws_ok(
  $$select public.admin_review_ride_permit('00000000-0000-4000-8000-0000000043c1',
      pg_temp.permit('00000000-0000-4000-8000-0000000043d1', 'tricycle', 'mtop'), true, null, null, now())$$,
  '42501', 'admin required', 'a non-admin id cannot review');
select is(
  (pg_temp.review(pg_temp.permit('00000000-0000-4000-8000-0000000043d1', 'tricycle', 'mtop'), true, pg_temp.today() + 100)).expires_on,
  pg_temp.today() + 100, 'the admin may correct the expiry date on approval');
select pg_temp.review(pg_temp.permit('00000000-0000-4000-8000-0000000043d1', 'tricycle', k), true)
from unnest(array['toda_membership', 'vehicle_or', 'vehicle_cr', 'professional_license', 'ppai_insurance']) as k;
select is(
  (select array[status, reviewed_by::text] from public.rider_ride_permits
   where id = pg_temp.permit('00000000-0000-4000-8000-0000000043d1', 'tricycle', 'vehicle_or')),
  array['approved', '00000000-0000-4000-8000-0000000043a1'], 'approval records the reviewer');
select throws_ok(
  $$select pg_temp.review(pg_temp.permit('00000000-0000-4000-8000-0000000043d1', 'tricycle', 'mtop'), true)$$,
  'P0001', null, 'an already reviewed permit cannot be reviewed again until re-uploaded');

-- 4. Eligibility (RF1, RF2) -------------------------------------------------------------------
select ok(pg_temp.eligible('00000000-0000-4000-8000-0000000043d1', 'tricycle'),
  'eligible when every required permit is approved and in date');
update public.rider_ride_permits set expires_on = pg_temp.today()
where id = pg_temp.permit('00000000-0000-4000-8000-0000000043d1', 'tricycle', 'ppai_insurance');
select ok(pg_temp.eligible('00000000-0000-4000-8000-0000000043d1', 'tricycle'),
  'RF1: still eligible on the day the permit expires (Manila)');
update public.rider_ride_permits set expires_on = pg_temp.today() - 1
where id = pg_temp.permit('00000000-0000-4000-8000-0000000043d1', 'tricycle', 'ppai_insurance');
select ok(not pg_temp.eligible('00000000-0000-4000-8000-0000000043d1', 'tricycle'),
  'RF1: not eligible once it expired the day before');
update public.rider_ride_permits set expires_on = null
where id = pg_temp.permit('00000000-0000-4000-8000-0000000043d1', 'tricycle', 'ppai_insurance');
select ok(not pg_temp.eligible('00000000-0000-4000-8000-0000000043d1', 'tricycle'),
  'an approved permit that needs an expiry but has none counts as expired');
update public.rider_ride_permits set expires_on = pg_temp.today() + 30
where id = pg_temp.permit('00000000-0000-4000-8000-0000000043d1', 'tricycle', 'ppai_insurance');
select ok(pg_temp.eligible('00000000-0000-4000-8000-0000000043d1', 'tricycle'), 'eligible again with a valid date');

select ok(not pg_temp.eligible('00000000-0000-4000-8000-0000000043d1', 'tricycle', gen_random_uuid()),
  'not eligible for a tricycle in another zone');
select ok(not pg_temp.eligible('00000000-0000-4000-8000-0000000043d1', 'motorcycle'),
  'the tricycle permits do not make the rider eligible for motorcycle rides');
select ok(not pg_temp.eligible('00000000-0000-4000-8000-0000000043d2', 'tricycle'),
  'a rider with no ride profile is not eligible');

update public.rider_profiles set kyc_status = 'suspended' where profile_id = '00000000-0000-4000-8000-0000000043d1';
select ok(not pg_temp.eligible('00000000-0000-4000-8000-0000000043d1', 'tricycle'), 'RF2: a suspended rider is not eligible');
update public.rider_profiles set kyc_status = 'resubmit' where profile_id = '00000000-0000-4000-8000-0000000043d1';
select ok(not pg_temp.eligible('00000000-0000-4000-8000-0000000043d1', 'tricycle'), 'RF2: KYC not approved is not eligible');
update public.rider_profiles set kyc_status = 'approved' where profile_id = '00000000-0000-4000-8000-0000000043d1';
update public.profiles set customer_status = 'suspended' where id = '00000000-0000-4000-8000-0000000043d1';
select ok(not pg_temp.eligible('00000000-0000-4000-8000-0000000043d1', 'tricycle'), 'RF2: a suspended account is not eligible');
update public.profiles set customer_status = 'active' where id = '00000000-0000-4000-8000-0000000043d1';
select ok(pg_temp.eligible('00000000-0000-4000-8000-0000000043d1', 'tricycle'), 'eligible again once reinstated');
select ok(not public.rider_ride_eligible('00000000-0000-4000-8000-0000000043d1', 'tricycle', null),
  'a tricycle asked for no zone is not eligible');

-- A non-owner also needs the operator's authorisation.
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000043d1');
select public.rider_apply_ride_type('tricycle', false, pg_temp.bogo(), 3);
reset role;
select ok(not pg_temp.eligible('00000000-0000-4000-8000-0000000043d1', 'tricycle'),
  'a non-owner without operator authorisation is not eligible');
select pg_temp.up('00000000-0000-4000-8000-0000000043d1', 'tricycle', 'operator_authorization', null);
-- The ownership change sent every permit back for review (section 5b covers it); approve them all again.
select pg_temp.review(id, true) from public.rider_ride_permits
where rider_id = '00000000-0000-4000-8000-0000000043d1' and ride_type = 'tricycle' and status = 'pending';
select ok(pg_temp.eligible('00000000-0000-4000-8000-0000000043d1', 'tricycle'),
  'eligible once the operator authorisation (no expiry) is approved');

-- 5. Re-upload after approval (RF4) -----------------------------------------------------------
select is(pg_temp.up('00000000-0000-4000-8000-0000000043d1', 'tricycle', 'vehicle_or'),
  pg_temp.permit('00000000-0000-4000-8000-0000000043d1', 'tricycle', 'vehicle_or'),
  'a re-upload keeps the same permit row');
select is(
  (select array[status, coalesce(reviewed_by::text, 'none')] from public.rider_ride_permits
   where id = pg_temp.permit('00000000-0000-4000-8000-0000000043d1', 'tricycle', 'vehicle_or')),
  array['pending', 'none'], 'RF4: re-uploading an approved permit sets it back to pending');
select ok(not pg_temp.eligible('00000000-0000-4000-8000-0000000043d1', 'tricycle'),
  'RF4: and the rider is ineligible until it is reviewed again');

-- A rejected permit counts as missing.
select pg_temp.review(pg_temp.permit('00000000-0000-4000-8000-0000000043d1', 'tricycle', 'vehicle_or'), false, null,
  'The receipt is blurry, please retake it.');
select is(
  (select array[status, review_note] from public.rider_ride_permits
   where id = pg_temp.permit('00000000-0000-4000-8000-0000000043d1', 'tricycle', 'vehicle_or')),
  array['rejected', 'The receipt is blurry, please retake it.'], 'rejection keeps the note for the rider');
select ok(not pg_temp.eligible('00000000-0000-4000-8000-0000000043d1', 'tricycle'), 'a rejected permit is not eligible');

-- 5b. A changed application is reviewed again ------------------------------------------------
-- Approves every pending tricycle permit of d1.
create function pg_temp.approve_all() returns void language sql as
  $$select null from (select pg_temp.review(id, true) from public.rider_ride_permits
    where rider_id = '00000000-0000-4000-8000-0000000043d1' and ride_type = 'tricycle' and status = 'pending') as x$$;
create function pg_temp.trike_statuses() returns text[] language sql as
  $$select array_agg(distinct status order by status) from public.rider_ride_permits
    where rider_id = '00000000-0000-4000-8000-0000000043d1' and ride_type = 'tricycle'$$;
create function pg_temp.apply(p_owner boolean, p_zone uuid, p_limit integer) returns void language plpgsql as $$
begin
  set local role authenticated;
  perform pg_temp.act_as('00000000-0000-4000-8000-0000000043d1');
  perform public.rider_apply_ride_type('tricycle', p_owner, p_zone, p_limit);
  reset role;
end $$;
create temp table other_zone as select gen_random_uuid() as id;
insert into public.service_zones (id, slug, name, municipality_code, boundary)
  select o.id, 'pasakay-permit-probe-' || left(o.id::text, 8), 'Permit probe', 'PROBE', z.boundary
  from other_zone as o, public.service_zones as z where z.slug = 'bogo-city';

select pg_temp.review(pg_temp.up('00000000-0000-4000-8000-0000000043d1', 'tricycle', 'vehicle_or'), true);
select ok(pg_temp.eligible('00000000-0000-4000-8000-0000000043d1', 'tricycle'), 'eligible with every permit approved');

-- (d) the same application again keeps the approvals
select pg_temp.apply(false, pg_temp.bogo(), 3);
select is(pg_temp.trike_statuses(), array['approved'], '(d) an identical re-apply keeps every approval');
select ok(pg_temp.eligible('00000000-0000-4000-8000-0000000043d1', 'tricycle'), '(d) and the rider stays eligible');

-- (c) a higher passenger limit (and so a higher fare) is reviewed again
select pg_temp.apply(false, pg_temp.bogo(), 4);
select is(pg_temp.trike_statuses(), array['pending'], '(c) raising passenger_limit sends every permit back to pending');
select is(
  (select count(*)::int from public.rider_ride_permits
   where rider_id = '00000000-0000-4000-8000-0000000043d1' and ride_type = 'tricycle'
     and (reviewed_by is not null or reviewed_at is not null or review_note is not null)),
  0, '(c) and clears the review fields');
select ok(not pg_temp.eligible('00000000-0000-4000-8000-0000000043d1', 'tricycle'), '(c) not eligible until re-reviewed');
select is(
  (select status from public.rider_ride_permits
   where id = pg_temp.permit('00000000-0000-4000-8000-0000000043d1', 'motorcycle', 'passenger_helmet')),
  'pending', 'the motorcycle permits are not touched by a tricycle change');
select pg_temp.approve_all();
select ok(pg_temp.eligible('00000000-0000-4000-8000-0000000043d1', 'tricycle'), 'eligible again after re-review');

-- (a) another franchise town: permits approved for Bogo don't count there, nor in Bogo any more
select pg_temp.apply(false, (select id from other_zone), 4);
select ok(not pg_temp.eligible('00000000-0000-4000-8000-0000000043d1', 'tricycle', (select id from other_zone)),
  '(a) a zone change is not eligible in the new zone until re-review');
select ok(not pg_temp.eligible('00000000-0000-4000-8000-0000000043d1', 'tricycle'),
  '(a) nor in the old zone');
select pg_temp.approve_all();
select ok(pg_temp.eligible('00000000-0000-4000-8000-0000000043d1', 'tricycle', (select id from other_zone)),
  '(a) eligible in the new zone after re-review');
select ok(not pg_temp.eligible('00000000-0000-4000-8000-0000000043d1', 'tricycle'), '(a) and still not in the old zone');

-- (b) flipping to owner doesn't drop a rejected operator authorisation into eligibility
select pg_temp.apply(false, pg_temp.bogo(), 4);
select pg_temp.approve_all();
select pg_temp.review(pg_temp.up('00000000-0000-4000-8000-0000000043d1', 'tricycle', 'operator_authorization', null), false,
  null, 'The operator did not sign this.');
select ok(not pg_temp.eligible('00000000-0000-4000-8000-0000000043d1', 'tricycle'),
  'a non-owner with a rejected operator authorisation is not eligible');
select pg_temp.apply(true, pg_temp.bogo(), 4);
select ok(not pg_temp.eligible('00000000-0000-4000-8000-0000000043d1', 'tricycle'),
  '(b) flipping to owner does not restore eligibility');
select is(pg_temp.trike_statuses(), array['pending'], '(b) every permit waits for review again');
select pg_temp.approve_all();
select ok(pg_temp.eligible('00000000-0000-4000-8000-0000000043d1', 'tricycle'), '(b) eligible as an owner after re-review');

-- 5c. The admin decides on the upload they opened, not whatever is pending now ---------------------
create temp table seen (label text primary key, at timestamptz);
create function pg_temp.seen_now(p_label text, p_permit uuid) returns void language sql as
  $$insert into seen select p_label, pm.uploaded_at from public.rider_ride_permits as pm where pm.id = p_permit
    on conflict (label) do update set at = excluded.at$$;
create function pg_temp.seen_at(p_label text) returns timestamptz language sql as
  $$select at from seen where label = p_label$$;

-- (a) the rider re-uploads another image after the admin opened the queue
select pg_temp.up('00000000-0000-4000-8000-0000000043d1', 'tricycle', 'vehicle_or');
select pg_temp.seen_now('first', pg_temp.permit('00000000-0000-4000-8000-0000000043d1', 'tricycle', 'vehicle_or'));
select pg_temp.up('00000000-0000-4000-8000-0000000043d1', 'tricycle', 'vehicle_or');
select ok(
  (select uploaded_at from public.rider_ride_permits
   where id = pg_temp.permit('00000000-0000-4000-8000-0000000043d1', 'tricycle', 'vehicle_or')) > pg_temp.seen_at('first'),
  'every re-upload moves uploaded_at on, even within one transaction');
select throws_ok(
  $$select pg_temp.review(pg_temp.permit('00000000-0000-4000-8000-0000000043d1', 'tricycle', 'vehicle_or'), true,
      null, null, pg_temp.seen_at('first'))$$,
  'P0001', 'This permit changed since you opened it. Reload and check it again.',
  'approving an upload replaced since the admin opened it is refused');
select throws_ok(
  $$select pg_temp.review(pg_temp.permit('00000000-0000-4000-8000-0000000043d1', 'tricycle', 'vehicle_or'), false,
      null, 'The receipt is blurry, please retake it.', pg_temp.seen_at('first'))$$,
  'P0001', 'This permit changed since you opened it. Reload and check it again.',
  'and so is rejecting it');
select throws_ok(
  $$select public.admin_review_ride_permit('00000000-0000-4000-8000-0000000043a1',
      pg_temp.permit('00000000-0000-4000-8000-0000000043d1', 'tricycle', 'vehicle_or'), true, null, null, null)$$,
  'P0001', 'This permit changed since you opened it. Reload and check it again.',
  'a review that names no upload is refused');
select pg_temp.seen_now('second', pg_temp.permit('00000000-0000-4000-8000-0000000043d1', 'tricycle', 'vehicle_or'));

-- (b) the rider changes the application (here the passenger limit) while the admin has it open
select pg_temp.apply(true, pg_temp.bogo(), 5);
select throws_ok(
  $$select pg_temp.review(pg_temp.permit('00000000-0000-4000-8000-0000000043d1', 'tricycle', 'vehicle_or'), true,
      null, null, pg_temp.seen_at('second'))$$,
  'P0001', 'This permit changed since you opened it. Reload and check it again.',
  'approving a pending permit after the application changed is refused');

-- (c) the current upload is approved
select pg_temp.seen_now('current', pg_temp.permit('00000000-0000-4000-8000-0000000043d1', 'tricycle', 'vehicle_or'));
select is(
  (pg_temp.review(pg_temp.permit('00000000-0000-4000-8000-0000000043d1', 'tricycle', 'vehicle_or'), true,
     null, null, pg_temp.seen_at('current'))).status,
  'approved', 'approving with the current uploaded_at works');
select pg_temp.approve_all();
select ok(pg_temp.eligible('00000000-0000-4000-8000-0000000043d1', 'tricycle'), '5c: eligible again after re-review');

-- 5d. Ownership matters only for a tricycle ---------------------------------------------------
select pg_temp.review(pg_temp.permit('00000000-0000-4000-8000-0000000043d1', 'motorcycle', 'passenger_helmet'), true);
select pg_temp.seen_now('helmet', pg_temp.permit('00000000-0000-4000-8000-0000000043d1', 'motorcycle', 'passenger_helmet'));
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000043d1');
select is((select is_unit_owner from public.rider_apply_ride_type('motorcycle', false, null, 1)), false,
  'a motorcycle ownership change is stored');
reset role;
select is(
  (select array[status, uploaded_at::text] from public.rider_ride_permits
   where id = pg_temp.permit('00000000-0000-4000-8000-0000000043d1', 'motorcycle', 'passenger_helmet')),
  array['approved', pg_temp.seen_at('helmet')::text],
  'but keeps the motorcycle approvals: ownership changes no motorcycle requirement');
select pg_temp.apply(false, pg_temp.bogo(), 5);
select is(pg_temp.trike_statuses(), array['pending'], 'a tricycle ownership change still sends every permit back');
select pg_temp.approve_all();
select ok(pg_temp.eligible('00000000-0000-4000-8000-0000000043d1', 'tricycle'), '5d: eligible again after re-review');

-- 6. RLS: riders read only their own permits ---------------------------------------------------
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000043d2');
select is((select count(*)::int from public.rider_ride_permits), 0, 'another rider cannot see someone else''s permits');
select is((select count(*)::int from public.rider_ride_profiles), 0, 'or their ride profiles');
select pg_temp.act_as('00000000-0000-4000-8000-0000000043d1');
select is((select count(*)::int from public.rider_ride_permits), 8, 'the rider sees their own permits');
reset role;
set local role anon;
select throws_ok($$select * from public.rider_ride_permits$$, '42501', null, 'anon cannot read ride permits');
reset role;

-- 7. Grants -----------------------------------------------------------------------------------
select ok(has_function_privilege('authenticated', 'public.rider_apply_ride_type(text, boolean, uuid, integer)', 'execute')
          and not has_function_privilege('anon', 'public.rider_apply_ride_type(text, boolean, uuid, integer)', 'execute'),
  'rider_apply_ride_type is for signed-in apps');
select ok(has_function_privilege('service_role', 'public.ride_permit_record_upload(uuid, text, text, text, text, text, date)', 'execute')
          and not has_function_privilege('authenticated', 'public.ride_permit_record_upload(uuid, text, text, text, text, text, date)', 'execute'),
  'ride_permit_record_upload is for the Edge Function only');
select ok(has_function_privilege('service_role', 'public.admin_review_ride_permit(uuid, uuid, boolean, date, text, timestamptz)', 'execute')
          and not has_function_privilege('authenticated', 'public.admin_review_ride_permit(uuid, uuid, boolean, date, text, timestamptz)', 'execute'),
  'admin_review_ride_permit is for the admin server only');
select ok(not has_function_privilege('authenticated', 'public.rider_ride_eligible(uuid, text, uuid)', 'execute')
          and not has_function_privilege('service_role', 'public.rider_ride_eligible(uuid, text, uuid)', 'execute'),
  'rider_ride_eligible is internal');

-- 8. ride_fare_for refuses a config for another ride type --------------------------------------
select throws_ok(
  $$select * from public.ride_fare_for(
      row(gen_random_uuid(), pg_temp.bogo(), 'motorcycle', 'flat', 5000, 0, 0, '[]'::jsonb, 100, 20000,
          false, null, 'LTFRB MC 2026-001', null, null, now())::public.zone_ride_fare_config,
      'tricycle', 1000, 1, 3, 'regular', 0, 200)$$,
  'P0001', null, 'ride_fare_for refuses a motorcycle config priced as a tricycle');
select is(
  (select fare_centavos from public.ride_fare_for(
      row(gen_random_uuid(), pg_temp.bogo(), 'motorcycle', 'flat', 5000, 0, 0, '[]'::jsonb, 100, 20000,
          false, null, 'LTFRB MC 2026-001', null, null, now())::public.zone_ride_fare_config,
      'motorcycle', 1000, 1, 1, 'regular', 0, 200)),
  5000::bigint, 'and still prices a matching config');

-- 9. Retention: permit images and rows go with the rider's KYC (F1.16) --------------------------
-- d2: suspended 13 months ago, with a ride permit on file and its image in their folder.
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000043d2');
select public.rider_apply_ride_type('motorcycle', true, null, 1);
reset role;
select pg_temp.up('00000000-0000-4000-8000-0000000043d2', 'motorcycle', 'passenger_helmet', null);
insert into storage.objects (bucket_id, name, owner_id, metadata)
select 'kyc-documents', storage_path, rider_id::text, '{"size": 1000, "mimetype": "image/jpeg"}'::jsonb
from public.rider_ride_permits where rider_id = '00000000-0000-4000-8000-0000000043d2';
update public.rider_profiles set kyc_status = 'suspended', updated_at = now() - interval '13 months'
where profile_id = '00000000-0000-4000-8000-0000000043d2';
delete from public.rider_kyc_events where rider_id = '00000000-0000-4000-8000-0000000043d2';
insert into public.rider_kyc_events (rider_id, event, created_at)
values ('00000000-0000-4000-8000-0000000043d2', 'suspended', now() - interval '13 months');

select ok(exists (select 1 from public.kyc_purge_candidates(200) where rider_id = '00000000-0000-4000-8000-0000000043d2'),
  'a deactivated rider with only ride permits on file is listed for the purge');
select ok(
  (select bool_and(p like '00000000-0000-4000-8000-0000000043d2/ride/%')
   from unnest(public.kyc_purge_begin('00000000-0000-4000-8000-0000000043d2')) as p),
  'begin returns their ride permit images');
select throws_ok(
  $$select pg_temp.up('00000000-0000-4000-8000-0000000043d2', 'motorcycle', 'vehicle_or')$$,
  '42501', null, 'a suspended rider''s upload is refused');
select throws_ok(
  $$update public.rider_ride_permits set expires_on = current_date + 10
    where rider_id = '00000000-0000-4000-8000-0000000043d2'$$,
  '55006', null, 'no permit row is saved during their purge');
set local storage.allow_delete_query = 'true';
delete from storage.objects where bucket_id = 'kyc-documents' and name like '00000000-0000-4000-8000-0000000043d2/%';
select is(public.kyc_purge_finish('00000000-0000-4000-8000-0000000043d2'), 'purged', 'the purge finishes');
select is((select count(*)::int from public.rider_ride_permits where rider_id = '00000000-0000-4000-8000-0000000043d2'),
  0, 'and removes their ride permit rows');
select ok(exists (select 1 from public.rider_ride_permits where rider_id = '00000000-0000-4000-8000-0000000043d1'),
  'other riders keep theirs');

-- 10. A deleted account (last: deletion can't be undone) -------------------------------------
select ok(pg_temp.eligible('00000000-0000-4000-8000-0000000043d1', 'tricycle'), 'eligible before the account is deleted');
update public.profiles set deleted_at = now() where id = '00000000-0000-4000-8000-0000000043d1';
select ok(not pg_temp.eligible('00000000-0000-4000-8000-0000000043d1', 'tricycle'), 'a deleted account is not eligible');
select throws_ok(
  $$select pg_temp.up('00000000-0000-4000-8000-0000000043d1', 'tricycle', 'mtop')$$,
  '42501', null, 'a deleted account cannot upload');

select * from finish();
rollback;
