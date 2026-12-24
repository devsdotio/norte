-- F1.16 — KYC retention (20260108090000). Run with: pnpm test:db
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

-- k1: deleted 13 months ago · k2: suspended 13 months ago · k3: rejected 2 months ago · k4: approved, old
-- k5: deleted 6 months ago · k6: rejected, no events, last update 13 months ago
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at) values
  ('00000000-0000-4000-8000-0000000116a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990011601', now()),
  ('00000000-0000-4000-8000-0000000116a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990011602', now()),
  ('00000000-0000-4000-8000-0000000116a3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990011603', now()),
  ('00000000-0000-4000-8000-0000000116a4', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990011604', now()),
  ('00000000-0000-4000-8000-0000000116a5', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990011605', now()),
  ('00000000-0000-4000-8000-0000000116a6', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990011606', now());

insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status, updated_at)
select ('00000000-0000-4000-8000-0000000116a' || n)::uuid, 2, 'pending', now() - interval '13 months'
from generate_series(1, 6) as n;

-- KYC on file for every rider: typed details, document rows and files.
insert into public.rider_identities (rider_id, first_name, last_name, birthdate, government_id_type, government_id_number)
select ('00000000-0000-4000-8000-0000000116a' || n)::uuid, 'Juan', 'Cruz', date '1990-01-01', 'philsys', 'F116TEST000' || n
from generate_series(1, 6) as n;
insert into public.rider_vehicle_details (rider_id, plate_number, license_number, license_expiry)
select ('00000000-0000-4000-8000-0000000116a' || n)::uuid, 'F116 00' || n, 'F116-LIC-' || n, current_date + 365
from generate_series(1, 6) as n;
insert into public.rider_kyc_documents (rider_id, kind, storage_path, mime_type)
select ('00000000-0000-4000-8000-0000000116a' || n)::uuid, 'government_id',
  '00000000-0000-4000-8000-0000000116a' || n || '/government_id/current.jpg', 'image/jpeg'
from generate_series(1, 6) as n;
insert into storage.objects (bucket_id, name, owner_id, metadata)
select 'kyc-documents', '00000000-0000-4000-8000-0000000116a' || n || '/' || f, '00000000-0000-4000-8000-0000000116a' || n,
  '{"size": 1000, "mimetype": "image/jpeg"}'::jsonb
from generate_series(1, 6) as n, (values ('government_id/current.jpg'), ('government_id/replaced-earlier.jpg')) as v (f);

-- Their status and history.
update public.rider_profiles set kyc_status = 'suspended'
where profile_id in ('00000000-0000-4000-8000-0000000116a1', '00000000-0000-4000-8000-0000000116a2',
                     '00000000-0000-4000-8000-0000000116a5');
update public.rider_profiles set kyc_status = 'rejected'
where profile_id in ('00000000-0000-4000-8000-0000000116a3', '00000000-0000-4000-8000-0000000116a6');
update public.rider_profiles set kyc_status = 'approved' where profile_id = '00000000-0000-4000-8000-0000000116a4';
delete from public.rider_kyc_events where rider_id::text like '00000000-0000-4000-8000-0000000116a%';
insert into public.rider_kyc_events (rider_id, event, created_at) values
  ('00000000-0000-4000-8000-0000000116a1', 'suspended', now() - interval '13 months'),
  ('00000000-0000-4000-8000-0000000116a2', 'suspended', now() - interval '13 months'),
  ('00000000-0000-4000-8000-0000000116a3', 'rejected', now() - interval '2 months'),
  ('00000000-0000-4000-8000-0000000116a4', 'approved', now() - interval '3 years'),
  ('00000000-0000-4000-8000-0000000116a5', 'suspended', now() - interval '13 months');
update public.rider_profiles set updated_at = now() - interval '13 months'
where profile_id = '00000000-0000-4000-8000-0000000116a6';
update public.profiles set deleted_at = now() - interval '13 months' where id = '00000000-0000-4000-8000-0000000116a1';
update public.profiles set deleted_at = now() - interval '6 months' where id = '00000000-0000-4000-8000-0000000116a5';

insert into public.rider_unique_claims (kind, match_key, rider_id)
values ('identity', 'F116CLAIM0002', '00000000-0000-4000-8000-0000000116a2');

create temp table f116_listed as
select rider_id from public.kyc_purge_candidates(200) where rider_id::text like '00000000-0000-4000-8000-0000000116a%';

-- 1. Who may call it ----------------------------------------------------------------------------------------
select ok(not has_function_privilege('authenticated', 'public.kyc_purge_candidates(integer)', 'execute')
          and not has_function_privilege('anon', 'public.kyc_purge_candidates(integer)', 'execute')
          and has_function_privilege('service_role', 'public.kyc_purge_candidates(integer)', 'execute'),
  'only the purge function (service role) lists riders whose KYC is due');
select ok(not has_function_privilege('authenticated', 'public.kyc_purge_finish(uuid)', 'execute')
          and has_function_privilege('service_role', 'public.kyc_purge_finish(uuid)', 'execute'),
  'only the purge function finishes a purge');
select ok(not has_function_privilege('authenticated', 'public.kyc_purge_begin(uuid)', 'execute')
          and has_function_privilege('service_role', 'public.kyc_purge_begin(uuid)', 'execute'),
  'only the purge function starts a purge');
select ok(not has_function_privilege('service_role', 'public.kyc_purge_dispatch()', 'execute')
          and not has_function_privilege('service_role', 'public.kyc_purge_due(uuid)', 'execute')
          and not has_function_privilege('service_role', 'public.kyc_purge_in_progress(uuid)', 'execute'),
  'the dispatch and the checks are internal');

-- 2. Who is due ---------------------------------------------------------------------------------------------
select set_eq($$select rider_id::text from f116_listed$$,
  array['00000000-0000-4000-8000-0000000116a1', '00000000-0000-4000-8000-0000000116a2',
        '00000000-0000-4000-8000-0000000116a6'],
  'due: deleted 13 months ago, suspended 13 months ago, rejected with no change for 13 months');
select is(public.kyc_purge_begin('00000000-0000-4000-8000-0000000116a3'), null::text[],
  'begin refuses a rider who is not due, and returns no files');
select ok((select kyc_purge_started_at is null from public.rider_profiles where profile_id = '00000000-0000-4000-8000-0000000116a3'),
  'and does not freeze them');
select is(array_length(public.kyc_purge_begin('00000000-0000-4000-8000-0000000116a2'), 1), 2,
  'begin returns every file in the rider''s folder, an earlier upload too');
select ok(not exists (select 1 from unnest(public.kyc_purge_begin('00000000-0000-4000-8000-0000000116a2')) as p
                      where p not like '00000000-0000-4000-8000-0000000116a2/%'),
  'and only their own folder');

-- While frozen, nobody changes the rider's status or saves KYC rows.
select throws_ok($$update public.rider_profiles set kyc_status = 'approved'
                   where profile_id = '00000000-0000-4000-8000-0000000116a2'$$,
  '55006', null, 'ops can''t reinstate a rider during their purge');
select throws_ok($$update public.rider_identities set first_name = 'Pedro'
                   where rider_id = '00000000-0000-4000-8000-0000000116a2'$$,
  '55006', null, 'the rider can''t save ID details during their purge');
select throws_ok($$insert into public.rider_kyc_documents (rider_id, kind, storage_path, mime_type)
                   values ('00000000-0000-4000-8000-0000000116a2', 'selfie',
                           '00000000-0000-4000-8000-0000000116a2/selfie/new.jpg', 'image/jpeg')$$,
  '55006', null, 'a new upload''s row is refused during the purge');
select ok(not exists (select 1 from public.kyc_purge_candidates(200) where rider_id = '00000000-0000-4000-8000-0000000116a2'),
  'a rider being purged is not listed again');
select lives_ok($$update public.rider_profiles set kyc_status = 'pending'
                  where profile_id = '00000000-0000-4000-8000-0000000116a3'$$,
  'other riders are not frozen');

-- 3. Finishing ----------------------------------------------------------------------------------------------
select is(public.kyc_purge_finish('00000000-0000-4000-8000-0000000116a2'), 'files_left',
  'refused while a file is still in the folder');
select is(public.kyc_purge_finish('00000000-0000-4000-8000-0000000116a3'), 'not_due', 'a rider rejected 2 months ago is not due');
select is(public.kyc_purge_finish('00000000-0000-4000-8000-0000000116a4'), 'not_due', 'an approved rider is never due');
select is(public.kyc_purge_finish(null), 'not_due', 'no id is not due');

-- What the Storage API delete does (purge-photos), allowed here only inside this rolled-back test.
set local storage.allow_delete_query = 'true';
delete from storage.objects
where bucket_id = 'kyc-documents' and name like '00000000-0000-4000-8000-0000000116a2/%';

select is(public.kyc_purge_finish('00000000-0000-4000-8000-0000000116a2'), 'purged', 'once the files are gone, it purges');
select ok(not exists (select 1 from public.rider_identities where rider_id = '00000000-0000-4000-8000-0000000116a2')
          and not exists (select 1 from public.rider_vehicle_details where rider_id = '00000000-0000-4000-8000-0000000116a2')
          and not exists (select 1 from public.rider_kyc_documents where rider_id = '00000000-0000-4000-8000-0000000116a2'),
  'name, birthdate, ID, plate, licence and document rows are removed');
select ok((select kyc_purged_at is not null and kyc_purge_started_at is null
            from public.rider_profiles where profile_id = '00000000-0000-4000-8000-0000000116a2'),
  'kyc_purged_at says why the KYC is empty, and the rider is no longer frozen');
select is((select display_name from public.profiles where id = '00000000-0000-4000-8000-0000000116a2'), 'Rider',
  'the legal name copied into the display name is cleared');
select lives_ok($$update public.rider_profiles set kyc_status = 'approved', updated_at = now()
                  where profile_id = '00000000-0000-4000-8000-0000000116a6'$$,
  'riders never begun are not frozen');
select is((select count(*)::int from public.rider_kyc_events
           where rider_id = '00000000-0000-4000-8000-0000000116a2' and event = 'kyc_purged'), 1, 'the purge is in the audit trail');
select ok(exists (select 1 from public.rider_unique_claims
              where rider_id = '00000000-0000-4000-8000-0000000116a2' and match_key = 'F116CLAIM0002'),
  'the uniqueness claim stays, so the same ID still can''t open a new rider account (ADR-018)');
select is(public.kyc_purge_finish('00000000-0000-4000-8000-0000000116a2'), 'not_due', 'a second call does nothing');
select ok(not exists (select 1 from public.kyc_purge_candidates(200) where rider_id = '00000000-0000-4000-8000-0000000116a2'),
  'a purged rider is no longer listed');
select is((select count(*)::int from public.rider_identities where rider_id = '00000000-0000-4000-8000-0000000116a3'), 1,
  'riders not due keep their details');

-- 4. A purged rider can't be approved without resubmitting -------------------------------------------------
select throws_ok($$select public.rider_assert_kyc_complete('00000000-0000-4000-8000-0000000116a2', true)$$,
  null, null, 'approval needs KYC again after a purge');

-- 5. Scheduled ---------------------------------------------------------------------------------------------
select ok(not exists (select 1 from pg_extension where extname = 'pg_cron')
          or exists (select 1 from cron.job where jobname = 'kyc-purge'),
  'the daily KYC purge is scheduled');

select * from finish();
rollback;
