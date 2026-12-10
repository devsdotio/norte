-- F1.4 / F1.8 review paths — run with: pnpm test:db
-- Also pins the SQL copies of @norte/shared rules to the same examples.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at) values
  ('00000000-0000-4000-8000-0000000000a9', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000021', now()),
  ('00000000-0000-4000-8000-0000000000b8', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000022', now()),
  ('00000000-0000-4000-8000-0000000000b9', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000023', now());
update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-0000000000a9';

create function pg_temp.act_as(p_id text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.act_as(text) to public;
create function pg_temp.up(p_id uuid, p_kind text) returns text language sql as
  $$select public.kyc_record_upload(p_id, p_kind, p_id || '/' || p_kind || '/' || gen_random_uuid() || '.jpg', md5(random()::text))$$;
create function pg_temp.doc(p_id uuid, p_kind text, p_ok boolean, p_note text default null) returns void language sql as
  $$select public.admin_review_kyc_document('00000000-0000-4000-8000-0000000000a9', p_id, p_kind, p_ok, p_note,
      (select kyc_submitted_at from public.rider_profiles where profile_id = p_id))$$;
create function pg_temp.ops(p_id uuid, p_status text, p_note text default null) returns void language sql as
  $$select public.admin_set_rider_status('00000000-0000-4000-8000-0000000000a9', p_id, p_status, p_note,
      (select kyc_submitted_at from public.rider_profiles where profile_id = p_id))$$;

-- 1. SQL mirrors of @norte/shared (same cases as the Vitest files) -----------------
select is(public.kyc_match_key('gab 1234'), 'GAB1234', 'match key: case and spaces');
select is(public.kyc_match_key(' N01-23-456789 '), 'N0123456789', 'match key: punctuation');
select is(public.kyc_match_key('NOI-23'), public.kyc_match_key('N01-23'), 'match key: O/0 and I/1');
select is(public.kyc_match_key(U&'\042277-23-456789'), null, 'match key: look-alike letters');
select is(public.kyc_match_key('12'), null, 'match key: too short');
select is(public.kyc_match_key(null), null, 'match key: null');
select is(
  (select array_agg(s order by s) from unnest(array['draft','pending','approved','rejected','resubmit','suspended']) s
   where public.rider_kyc_is_editable(s)),
  array['draft','rejected','resubmit'], 'editable statuses');
select is(public.rider_required_kyc_kinds(1::smallint), array['government_id','selfie','vehicle_photo'], 'tier 1 documents');
select is(cardinality(public.rider_required_kyc_kinds(2::smallint)), 7, 'motorised documents');
select is(
  (select array_agg(public.tier_cap_centavos(t::smallint) order by t) from generate_series(1, 4) t),
  array[50000, 150000, 250000, 500000]::bigint[], 'tier caps');
select is(public.float_reserve_centavos(100000), 110000::bigint, 'float reserve');

-- 2. Tier 1 needs no vehicle -----------------------------------------------------------
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000000b8');
select public.rider_register(1::smallint);
select public.rider_accept_kyc_consent('test');
select public.rider_save_identity('Bea', 'Reyes', 'Lim', '1995-01-01', 'passport', 'TSTB-8888');
reset role;
select pg_temp.up('00000000-0000-4000-8000-0000000000b8', 'government_id');
select pg_temp.up('00000000-0000-4000-8000-0000000000b8', 'selfie');
set local role authenticated;
select throws_ok($$select public.rider_submit_kyc()$$, 'P0001', null, 'tier 1 needs a unit photo');
reset role;
select pg_temp.up('00000000-0000-4000-8000-0000000000b8', 'vehicle_photo');
set local role authenticated;
select lives_ok($$select public.rider_submit_kyc()$$, 'tier 1 submits without a vehicle');
select throws_ok($$select public.rider_submit_kyc()$$, '42501', null, 'cannot submit twice');
select throws_ok($$select public.rider_accept_kyc_consent('later')$$, '42501', null, 'consent is fixed once submitted');
select throws_ok($$select public.rider_register(4::smallint)$$, '42501', null, 'tier is fixed once submitted');
reset role;

-- 3. One bad document: reject → remark → retake → resubmit → approve ----------------------
select throws_ok($$select pg_temp.doc('00000000-0000-4000-8000-0000000000b8', 'selfie', false, 'blurry')$$, 'P0001', null, 'document reject needs a real reason');
select pg_temp.doc('00000000-0000-4000-8000-0000000000b8', 'government_id', true);
select pg_temp.doc('00000000-0000-4000-8000-0000000000b8', 'selfie', false, 'Face is covered, please retake');
select is((select kyc_status from public.rider_profiles where profile_id = '00000000-0000-4000-8000-0000000000b8'), 'resubmit', 'a rejected document asks for a resubmit');
set local role authenticated;
select is(
  (select review_note from public.rider_kyc_documents where kind = 'selfie'),
  'Face is covered, please retake', 'rider reads the remark on that document');
select throws_ok($$select public.rider_submit_kyc()$$, 'P0001', null, 'cannot resubmit without retaking it');
reset role;
select isnt(pg_temp.up('00000000-0000-4000-8000-0000000000b8', 'selfie'), null, 'retake returns the old file for cleanup');
set local role authenticated;
select is(
  (select review_status from public.rider_kyc_documents where kind = 'government_id'),
  'approved', 'a retake keeps the other approvals');
select is(
  (select note from public.rider_kyc_events where event = 'document_rejected'),
  'Face is covered, please retake', 'the remark stays in history after the retake');
select lives_ok($$select public.rider_submit_kyc()$$, 'rider resubmits');
reset role;
select pg_temp.doc('00000000-0000-4000-8000-0000000000b8', 'selfie', true);
select pg_temp.doc('00000000-0000-4000-8000-0000000000b8', 'vehicle_photo', true);
select lives_ok($$select pg_temp.ops('00000000-0000-4000-8000-0000000000b8', 'approved')$$, 'rider is approved');
select throws_ok($$select pg_temp.doc('00000000-0000-4000-8000-0000000000b8', 'selfie', false, 'Changed my mind today')$$, 'P0001', null, 'an approved document cannot be reopened silently');
select throws_ok($$select pg_temp.ops('00000000-0000-4000-8000-0000000000b8', 'rejected', 'Changed my mind today')$$, 'P0001', null, 'an approved rider is suspended, not rejected');
select throws_ok($$select pg_temp.ops('00000000-0000-4000-8000-0000000000b8', 'suspended')$$, 'P0001', null, 'suspending needs a reason');
select throws_ok(
  $$select pg_temp.up('00000000-0000-4000-8000-0000000000b8', 'selfie')$$,
  '42501', null, 'approved documents cannot be replaced');

-- 4. Reject → undo ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000000b9');
select public.rider_register(2::smallint);
select public.rider_accept_kyc_consent('test');
select public.rider_save_identity('Ana', null, 'Uy', '1995-01-01', 'umid', 'TSTA-9999');
select public.rider_save_vehicle('QQY 4321', 'OR', 'CR', 'Honda', 'Beat', 'Red', null, null, null, 'T55-55-555555', current_date + 365);
-- Since 20251203090000 bad values are refused on save; the submit gate below is
-- still tested by writing them as superuser, as stale rows from before would be.
select throws_ok(
  $$select public.rider_save_vehicle('QQY 4321', 'OR', 'CR', 'Honda', 'Beat', 'Red', null, null, null, 'T55-55-555555', (current_date - 1))$$,
  'P0001', null, 'expired license refused on save');
reset role;
select pg_temp.up('00000000-0000-4000-8000-0000000000b9', k)
from unnest(array['government_id','drivers_license_front','drivers_license_back','vehicle_or','vehicle_cr','selfie','vehicle_photo']) k;
update public.rider_vehicle_details set license_expiry = current_date - 1
where rider_id = '00000000-0000-4000-8000-0000000000b9';
set local role authenticated;
select throws_ok($$select public.rider_submit_kyc()$$, 'P0001', null, 'expired license refused');
reset role;
update public.rider_vehicle_details set license_expiry = 'infinity'
where rider_id = '00000000-0000-4000-8000-0000000000b9';
set local role authenticated;
select throws_ok($$select public.rider_submit_kyc()$$, 'P0001', null, 'absurd license expiry refused');
reset role;
update public.rider_vehicle_details set license_expiry = current_date + 365, plate_number = 'QQ'
where rider_id = '00000000-0000-4000-8000-0000000000b9';
set local role authenticated;
select throws_ok($$select public.rider_submit_kyc()$$, 'P0001', null, 'unusable plate refused');
select public.rider_save_vehicle('QQY 4321', 'OR', 'CR', 'Honda', 'Beat', 'Red', null, null, null, 'T55-55-555555', current_date + 365);
select lives_ok($$select public.rider_submit_kyc()$$, 'corrected details submit');
select is((select count(*)::int from public.rider_kyc_documents where rider_id <> '00000000-0000-4000-8000-0000000000b9'), 0, 'riders cannot see each other''s documents');
select is((select count(*)::int from public.rider_vehicle_details where rider_id <> '00000000-0000-4000-8000-0000000000b9'), 0, 'riders cannot see each other''s vehicle');
select is((select count(*)::int from public.rider_kyc_events where rider_id <> '00000000-0000-4000-8000-0000000000b9'), 0, 'riders cannot see each other''s remarks');
reset role;
select pg_temp.ops('00000000-0000-4000-8000-0000000000b9', 'rejected', 'Plate photo is unreadable');
select lives_ok($$select pg_temp.ops('00000000-0000-4000-8000-0000000000b9', 'pending')$$, 'a mistaken reject can be undone');
select is(
  (select kyc_status_note from public.rider_profiles where profile_id = '00000000-0000-4000-8000-0000000000b9'),
  null, 'undo clears the reason');
select is(
  (select count(*)::int from public.rider_unique_claims where rider_id = '00000000-0000-4000-8000-0000000000b9' and kind = 'plate'),
  1, 'undo takes the plate back');

select * from finish();
rollback;
