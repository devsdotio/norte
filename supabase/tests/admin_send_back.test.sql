-- F1.10 — ops sends a pending application back for changes. Run with: pnpm test:db
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at) values
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000031', now()),
  ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000032', now());
update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-0000000000c1';

create function pg_temp.act_as(p_id text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.act_as(text) to public;
create function pg_temp.up(p_id uuid, p_kind text) returns text language sql as
  $$select public.kyc_record_upload(p_id, p_kind, p_id || '/' || p_kind || '/' || gen_random_uuid() || '.jpg', md5(random()::text))$$;
create function pg_temp.ops(p_status text, p_note text default null,
                            p_at timestamptz default null) returns void language sql as
  $$select public.admin_set_rider_status('00000000-0000-4000-8000-0000000000c1',
      '00000000-0000-4000-8000-0000000000c2', p_status, p_note,
      coalesce(p_at, (select kyc_submitted_at from public.rider_profiles
                      where profile_id = '00000000-0000-4000-8000-0000000000c2')))$$;
create function pg_temp.status() returns text language sql as
  $$select kyc_status from public.rider_profiles where profile_id = '00000000-0000-4000-8000-0000000000c2'$$;

-- 1. A tier-1 rider submits, then the unit photo "did not exist yet" ----------------------
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000000c2');
select public.rider_register(1::smallint);
select public.rider_accept_kyc_consent('test');
select public.rider_save_identity('Cora', 'Reyes', 'Santos', '1994-02-02', 'passport', 'TSTC-2031');
reset role;
select pg_temp.up('00000000-0000-4000-8000-0000000000c2', 'government_id');
select pg_temp.up('00000000-0000-4000-8000-0000000000c2', 'selfie');
select pg_temp.up('00000000-0000-4000-8000-0000000000c2', 'vehicle_photo');
set local role authenticated;
select public.rider_submit_kyc();
reset role;
-- Same state as an application sent before 20251203100000: pending, no unit photo.
delete from public.rider_kyc_documents
where rider_id = '00000000-0000-4000-8000-0000000000c2' and kind = 'vehicle_photo';
select is(pg_temp.status(), 'pending', 'stuck rider is pending');
-- Every photo they did send is approved, so only the missing one blocks approval.
update public.rider_kyc_documents set review_status = 'approved'
where rider_id = '00000000-0000-4000-8000-0000000000c2';
select throws_ok($$select pg_temp.ops('approved')$$, 'P0001', null, 'cannot approve without the unit photo');

create temp table pin_before as
  select kyc_submitted_at as at from public.rider_profiles
  where profile_id = '00000000-0000-4000-8000-0000000000c2';
create temp table claims_before as
  select kind, match_key from public.rider_unique_claims
  where rider_id = '00000000-0000-4000-8000-0000000000c2';

-- 2. Send back: needs a reason and the submission on screen -------------------------------
select throws_ok($$select pg_temp.ops('resubmit', 'add photo')$$, 'P0001', null, 'send back needs a real reason');
select throws_ok($$select pg_temp.ops('resubmit', 'Please add your unit photo', now() - interval '1 day')$$,
  'P0001', null, 'send back is pinned to the submission on screen');

set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000000c2');
select throws_ok($$select public.admin_set_rider_status('00000000-0000-4000-8000-0000000000c1',
    '00000000-0000-4000-8000-0000000000c2', 'resubmit', 'Please add your unit photo', null)$$,
  '42501', null, 'apps cannot call admin_set_rider_status');
reset role;

select lives_ok($$select pg_temp.ops('resubmit', 'Please add your unit photo')$$, 'ops sends a pending rider back');
select is(pg_temp.status(), 'resubmit', 'rider is asked to resubmit');
select is((select kyc_status_note from public.rider_profiles where profile_id = '00000000-0000-4000-8000-0000000000c2'),
  'Please add your unit photo', 'rider sees the reason');
select is((select string_agg(event || ': ' || note, '; ') from public.rider_kyc_events
           where rider_id = '00000000-0000-4000-8000-0000000000c2' and event = 'sent_back'),
  'sent_back: Please add your unit photo', 'history records the send back');
select results_eq(
  $$select kind, match_key from public.rider_unique_claims
    where rider_id = '00000000-0000-4000-8000-0000000000c2' order by 1, 2$$,
  $$select kind, match_key from claims_before order by 1, 2$$,
  'identity and plate claims stay');
select throws_ok($$select pg_temp.ops('resubmit', 'Please add your unit photo')$$, 'P0001', null,
  'cannot send back twice');

-- A screen opened before the send back can't override it.
select is((select kyc_submitted_at from public.rider_profiles where profile_id = '00000000-0000-4000-8000-0000000000c2'),
  null, 'send back clears the submission pin');
select throws_ok($$select pg_temp.ops('approved', null, (select at from pin_before))$$, 'P0001', null,
  'stale approve after a send back is refused');
select throws_ok($$select pg_temp.ops('rejected', 'Stale tab reject attempt', (select at from pin_before))$$, 'P0001', null,
  'stale reject after a send back is refused');
select throws_ok($$select public.admin_review_kyc_document('00000000-0000-4000-8000-0000000000c1',
    '00000000-0000-4000-8000-0000000000c2', 'selfie', false, 'Stale tab document reject', (select at from pin_before))$$,
  'P0001', null, 'stale document review after a send back is refused');

-- 3. Rider edits, adds the photo and submits again; ops can approve -------------------------
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000000c2');
select public.rider_save_identity('Cora', 'Ruiz', 'Santos', '1994-02-02', 'passport', 'TSTC-2031');
reset role;
select is(pg_temp.status(), 'draft', 'editing after a send back reopens the draft');
select pg_temp.up('00000000-0000-4000-8000-0000000000c2', 'vehicle_photo');
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000000c2');
select lives_ok($$select public.rider_submit_kyc()$$, 'rider resubmits with the unit photo');
reset role;
select is(pg_temp.status(), 'pending', 'back in the review queue');
select is((select kyc_status_note from public.rider_profiles where profile_id = '00000000-0000-4000-8000-0000000000c2'),
  null, 'old reason cleared on resubmit');

update public.rider_kyc_documents set review_status = 'approved'
where rider_id = '00000000-0000-4000-8000-0000000000c2';
select lives_ok($$select pg_temp.ops('approved')$$, 'ops approves the completed application');
select is(pg_temp.status(), 'approved', 'rider approved');

select * from finish();
rollback;
