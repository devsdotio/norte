-- Customer name, privacy consent and status (20251206090000, F1.2). Run with: pnpm test:db
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at) values
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000071', now()),
  ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000072', now()),
  ('00000000-0000-4000-8000-0000000000c3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000073', now());
-- c1: customer · c2: admin · c3: rider with a verified name
update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-0000000000c2';
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values
  ('00000000-0000-4000-8000-0000000000c3', 1, 'draft');
insert into public.rider_identities (rider_id, first_name, last_name, birthdate, government_id_type, government_id_number)
values ('00000000-0000-4000-8000-0000000000c3', 'Rita', 'Rider', '1990-01-01', 'philsys', 'PSN-1234-5678');
update public.profiles set display_name = 'Rita Rider' where id = '00000000-0000-4000-8000-0000000000c3';

create function pg_temp.act_as(p_id text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.act_as(text) to public;
create function pg_temp.profile(p_id text) returns public.profiles language sql security definer as
  'select * from public.profiles where id = p_id::uuid';
grant execute on function pg_temp.profile(text) to public;

-- 1. Who can do what ----------------------------------------------------------------------
select ok(has_function_privilege('authenticated', 'public.customer_complete_profile(text, text)', 'execute'),
  'complete_profile_callable_by_authenticated');
select ok(not has_function_privilege('anon', 'public.customer_complete_profile(text, text)', 'execute'),
  'complete_profile_not_callable_signed_out');
select ok(not has_function_privilege('authenticated', 'public.admin_set_customer_status(uuid, uuid, text, text)', 'execute')
          and not has_function_privilege('anon', 'public.admin_set_customer_status(uuid, uuid, text, text)', 'execute'),
  'admin_set_status_not_callable_by_authenticated');
select ok(has_function_privilege('service_role', 'public.admin_set_customer_status(uuid, uuid, text, text)', 'execute'),
  'admin_set_status_callable_by_service_role');
select ok(not has_table_privilege('authenticated', 'public.customer_status_events', 'select')
          and not has_table_privilege('authenticated', 'public.customer_status_events', 'insert')
          and not has_table_privilege('anon', 'public.customer_status_events', 'select'),
  'apps cannot read or write customer_status_events');
select ok(has_table_privilege('service_role', 'public.customer_status_events', 'select')
          and not has_table_privilege('service_role', 'public.customer_status_events', 'insert')
          and not has_table_privilege('service_role', 'public.customer_status_events', 'update')
          and not has_table_privilege('service_role', 'public.customer_status_events', 'delete'),
  'web-admin reads events and writes them only through admin_set_customer_status');
select ok((select relrowsecurity from pg_class where oid = 'public.customer_status_events'::regclass),
  'customer_status_events has RLS on');
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'customer_status_events'), 0,
  'customer_status_events has no client policies');
select is((pg_temp.profile('00000000-0000-4000-8000-0000000000c1')).customer_status, 'active',
  'new profiles start active');

-- 2. customer_complete_profile -------------------------------------------------------------
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000000c1');

select throws_ok($$select public.customer_complete_profile(' A ', '2026-12-05')$$,
  'Enter your name (at least 2 characters).', 'complete_profile_rejects_short_name');
select throws_ok($$select public.customer_complete_profile(repeat('x', 61), '2026-12-05')$$,
  'Name is too long (max 60 characters).', 'complete_profile_rejects_long_name');
select throws_ok($$select public.customer_complete_profile('Ana Cruz', '2025-01-01')$$,
  'Please accept the latest privacy notice.', 'complete_profile_rejects_old_version');
select throws_ok($$select public.customer_complete_profile('Ana Cruz', null)$$,
  'Please accept the latest privacy notice.', 'complete_profile_rejects_missing_version');
select is((pg_temp.profile('00000000-0000-4000-8000-0000000000c1')).customer_privacy_version, null::text,
  'a refused call records no consent');

select lives_ok($$select public.customer_complete_profile('  Ana Cruz ', '2026-12-05')$$, 'complete_profile accepts a valid name');
select is((pg_temp.profile('00000000-0000-4000-8000-0000000000c1')).display_name, 'Ana Cruz',
  'complete_profile_sets_name_and_consent: name trimmed and saved');
select is((pg_temp.profile('00000000-0000-4000-8000-0000000000c1')).customer_privacy_version, '2026-12-05',
  'complete_profile_sets_name_and_consent: version recorded');
select ok((pg_temp.profile('00000000-0000-4000-8000-0000000000c1')).customer_privacy_accepted_at is not null,
  'complete_profile_sets_name_and_consent: accepted-at recorded');

select lives_ok($$select public.customer_complete_profile(null, '2026-12-05')$$, 'complete_profile accepts a null name');
select is((pg_temp.profile('00000000-0000-4000-8000-0000000000c1')).display_name, 'Ana Cruz',
  'complete_profile_keeps_name_when_null');

select is((public.customer_complete_profile('Ana Dela Cruz', '2026-12-05')).display_name, 'Ana Dela Cruz',
  'complete_profile edits the name and returns the profile');

-- A rider's name is their verified legal name (profiles_lock_rider_name).
select pg_temp.act_as('00000000-0000-4000-8000-0000000000c3');
select throws_ok($$select public.customer_complete_profile('Someone Else', '2026-12-05')$$,
  'Your name is locked to your verified rider account.', 'complete_profile cannot rename a verified rider');
select lives_ok($$select public.customer_complete_profile(null, '2026-12-05')$$,
  'a verified rider can still accept the privacy notice');
select is((pg_temp.profile('00000000-0000-4000-8000-0000000000c3')).display_name, 'Rita Rider',
  'and keeps the verified name');

-- 3. Clients cannot write trust columns directly -------------------------------------------
select pg_temp.act_as('00000000-0000-4000-8000-0000000000c1');
select throws_ok($$update public.profiles set customer_status = 'active' where id = '00000000-0000-4000-8000-0000000000c1'$$,
  '42501', null, 'client_cannot_update_customer_status');
select throws_ok($$update public.profiles set customer_privacy_version = 'x', customer_privacy_accepted_at = now()
                   where id = '00000000-0000-4000-8000-0000000000c1'$$,
  '42501', null, 'client cannot fake privacy consent');
select lives_ok($$update public.profiles set locale = 'en' where id = '00000000-0000-4000-8000-0000000000c1'$$,
  'client can still update locale');

-- 4. admin_set_customer_status -------------------------------------------------------------
select throws_ok($$select public.admin_set_customer_status('00000000-0000-4000-8000-0000000000c2',
                   '00000000-0000-4000-8000-0000000000c1', 'suspended', 'No-show twice and fake orders')$$,
  '42501', null, 'admin_set_status_not_callable_by_authenticated: a signed-in call is refused');

reset role;
-- service_role is the only caller in production (web-admin createServiceClient()).
set local role service_role;
select throws_ok($$select public.admin_set_customer_status('00000000-0000-4000-8000-0000000000c1',
                   '00000000-0000-4000-8000-0000000000c3', 'suspended', 'No-show twice and fake orders')$$,
  'admin required', 'a non-admin p_admin_id is refused');
select throws_ok($$select public.admin_set_customer_status('00000000-0000-4000-8000-0000000000c2',
                   '00000000-0000-4000-8000-0000000000c1', 'suspended', ' too short ')$$,
  'Give a reason of at least 10 characters.', 'admin_set_status_requires_reason');
select throws_ok($$select public.admin_set_customer_status('00000000-0000-4000-8000-0000000000c2',
                   '00000000-0000-4000-8000-0000000000c1', 'suspended', null)$$,
  'Give a reason of at least 10 characters.', 'admin_set_status_requires_reason: null reason');
select throws_ok($$select public.admin_set_customer_status('00000000-0000-4000-8000-0000000000c2',
                   '00000000-0000-4000-8000-0000000000c1', 'banned', 'No-show twice and fake orders')$$,
  'Unknown customer status: banned', 'an unknown status is refused');
select throws_ok($$select public.admin_set_customer_status('00000000-0000-4000-8000-0000000000c2',
                   '00000000-0000-4000-8000-0000000000c1', 'active', null)$$,
  'This customer is already active. Reload the page.', 'a no-op change is refused');
select throws_ok($$select public.admin_set_customer_status('00000000-0000-4000-8000-0000000000c2',
                   '00000000-0000-4000-8000-0000000000c2', 'suspended', 'Testing my own account')$$,
  'You cannot change your own customer account.', 'an admin cannot suspend themselves');
select throws_ok($$select public.admin_set_customer_status('00000000-0000-4000-8000-0000000000c2',
                   '00000000-0000-4000-8000-00000000ffff', 'suspended', 'No-show twice and fake orders')$$,
  'Customer not found', 'an unknown customer is refused');
select is((select count(*)::int from public.customer_status_events), 0, 'refused calls log nothing');
select throws_ok($$update public.profiles set customer_status = 'suspended' where id = '00000000-0000-4000-8000-0000000000c1'$$,
  '42501', null, 'even the service role changes status only through admin_set_customer_status');

select is((public.admin_set_customer_status('00000000-0000-4000-8000-0000000000c2',
          '00000000-0000-4000-8000-0000000000c1', 'suspended', '  No-show twice and fake orders ')).customer_status,
  'suspended', 'admin can suspend a customer');
select is((select row(customer_id, from_status, to_status, reason, admin_id)::text
           from public.customer_status_events order by created_at desc limit 1),
  row('00000000-0000-4000-8000-0000000000c1'::uuid, 'active', 'suspended', 'No-show twice and fake orders',
      '00000000-0000-4000-8000-0000000000c2'::uuid)::text,
  'admin_set_status_logs_event: suspend');

select is((public.admin_set_customer_status('00000000-0000-4000-8000-0000000000c2',
          '00000000-0000-4000-8000-0000000000c1', 'active', null)).customer_status,
  'active', 'admin can reinstate without a reason');
select is((select count(*)::int from public.customer_status_events
           where customer_id = '00000000-0000-4000-8000-0000000000c1'
             and from_status = 'suspended' and to_status = 'active' and reason is null), 1,
  'admin_set_status_logs_event: reinstate');

select * from finish();
rollback;
