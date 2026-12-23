-- F6.3 — Xendit rider top-ups (20260104090000 schema + manual verified amount; 20260104100000 RPCs).
-- Run with: pnpm test:db
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

-- 3401: rider · 3402: second rider · 3403: admin
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at) values
  ('00000000-0000-4000-8000-000000003401', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990003401', now()),
  ('00000000-0000-4000-8000-000000003402', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990003402', now()),
  ('00000000-0000-4000-8000-000000003403', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990003403', now());
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values
  ('00000000-0000-4000-8000-000000003401', 2, 'approved'),
  ('00000000-0000-4000-8000-000000003402', 2, 'approved');
update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-000000003403';
-- Known settings for this run (rolled back).
update public.payment_settings
set gcash_account_name = 'Norte Express', gcash_number = '09171234567', min_online_credit_centavos = 20000,
    topup_min_centavos = 10000, topup_max_centavos = 500000,
    xendit_topups_enabled = false, manual_topups_enabled = true, xendit_payment_expiry_minutes = 30;

create function pg_temp.act_as(p_id text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.act_as(text) to public;
create function pg_temp.topup(p_ref text) returns uuid language sql security definer as
  'select id from public.rider_credit_topups where gcash_reference = p_ref';
grant execute on function pg_temp.topup(text) to public;

-- 1. Schema: methods, statuses, shapes ------------------------------------------------------------
-- A row written the old way (no method) is a manual top-up and still valid.
insert into public.rider_credit_topups (rider_id, amount_centavos, gcash_reference)
values ('00000000-0000-4000-8000-000000003402', 20000, '3400000000001');
select is((select method from public.rider_credit_topups where gcash_reference = '3400000000001'), 'gcash_manual',
  'an existing-style top-up is gcash_manual');
select ok(not exists (select 1 from public.rider_credit_topups where method = 'gcash_manual' and gcash_reference is null),
  'every manual top-up keeps its GCash reference');

select throws_ok(
  $$insert into public.rider_credit_topups (rider_id, amount_centavos, method, gcash_reference, xendit_reference_id)
    values ('00000000-0000-4000-8000-000000003401', 30000, 'xendit', '3400000000002', 'norte-test-3402')$$,
  '23514', null, 'a Xendit top-up cannot carry a GCash reference');
select throws_ok(
  $$insert into public.rider_credit_topups (rider_id, amount_centavos, method)
    values ('00000000-0000-4000-8000-000000003401', 30000, 'gcash_manual')$$,
  '23514', null, 'a manual top-up needs its GCash reference');
select throws_ok(
  $$insert into public.rider_credit_topups (rider_id, amount_centavos, gcash_reference, status)
    values ('00000000-0000-4000-8000-000000003401', 30000, '3400000000003', 'expired')$$,
  '23514', null, 'a manual top-up cannot expire');
select throws_ok(
  $$insert into public.rider_credit_topups (rider_id, amount_centavos, method, xendit_reference_id, status)
    values ('00000000-0000-4000-8000-000000003401', 30000, 'xendit', 'norte-test-3403', 'approved')$$,
  '23514', null, 'an approved Xendit top-up needs paid_at');
select throws_ok(
  $$insert into public.rider_credit_topups (rider_id, amount_centavos, method, xendit_reference_id, status)
    values ('00000000-0000-4000-8000-000000003401', 30000, 'xendit', 'norte-test-3404', 'review')$$,
  '23514', null, 'a Xendit top-up in review needs a flag');
select throws_ok(
  $$insert into public.rider_credit_topups (rider_id, amount_centavos, method, xendit_reference_id, status)
    values ('00000000-0000-4000-8000-000000003401', 30000, 'xendit', 'norte-test-3405', 'paid')$$,
  '23514', null, 'statuses are limited to the seven');

insert into public.rider_credit_topups (rider_id, amount_centavos, method, xendit_reference_id)
values ('00000000-0000-4000-8000-000000003401', 40000, 'xendit', 'norte-test-3410');
select is((select status from public.rider_credit_topups where xendit_reference_id = 'norte-test-3410'), 'pending',
  'an unpaid Xendit top-up is pending');
select throws_ok(
  $$insert into public.rider_credit_topups (rider_id, amount_centavos, method, xendit_reference_id)
    values ('00000000-0000-4000-8000-000000003401', 50000, 'xendit', 'norte-test-3411')$$,
  '23505', null, 'a rider has at most one unpaid Xendit payment');
select throws_ok(
  $$insert into public.rider_credit_topups (rider_id, amount_centavos, method, xendit_reference_id)
    values ('00000000-0000-4000-8000-000000003402', 50000, 'xendit', 'norte-test-3410')$$,
  '23505', null, 'a Xendit reference id is used once');

-- 2. Who reads the new tables -------------------------------------------------------------------
select ok(not has_table_privilege('authenticated', 'public.payment_webhook_events', 'SELECT'),
  'apps cannot read the webhook inbox');
select ok(not has_table_privilege('anon', 'public.payment_webhook_events', 'SELECT')
          and not has_table_privilege('authenticated', 'public.xendit_reconciliation_runs', 'SELECT')
          and not has_table_privilege('authenticated', 'public.xendit_reconciliation_items', 'SELECT')
          and not has_table_privilege('authenticated', 'public.xendit_settings', 'SELECT'),
  'nor the reconciliation tables or xendit_settings');
select ok(has_table_privilege('service_role', 'public.payment_webhook_events', 'SELECT')
          and has_table_privilege('service_role', 'public.xendit_reconciliation_runs', 'SELECT')
          and has_table_privilege('service_role', 'public.xendit_reconciliation_items', 'SELECT'),
  'web-admin reads the inbox and reconciliation');
select ok(not has_table_privilege('service_role', 'public.payment_webhook_events', 'INSERT')
          and not has_table_privilege('service_role', 'public.payment_webhook_events', 'UPDATE')
          and not has_table_privilege('service_role', 'public.xendit_reconciliation_items', 'UPDATE')
          and not has_table_privilege('service_role', 'public.xendit_reconciliation_runs', 'INSERT'),
  'but writes them only through RPCs');
select ok(not has_table_privilege('service_role', 'public.xendit_settings', 'SELECT'),
  'xendit_settings is closed to everyone, like push_settings');
select ok((select bool_and(c.relrowsecurity) from pg_catalog.pg_class as c
           where c.oid in ('public.payment_webhook_events'::regclass, 'public.xendit_reconciliation_runs'::regclass,
                           'public.xendit_reconciliation_items'::regclass, 'public.xendit_settings'::regclass)),
  'RLS is on for all four');

-- 3. Settings switches ------------------------------------------------------------------------------
select is(
  (select row(xendit_topups_enabled, manual_topups_enabled, xendit_payment_expiry_minutes)::text
   from public.admin_set_payment_settings('00000000-0000-4000-8000-000000003403', 'Norte Express', '09171234567',
     20000, 10000, 500000, true, true, 45)),
  '(t,t,45)', 'ops turns Xendit on and sets the expiry');
select is(
  (select row(xendit_topups_enabled, manual_topups_enabled, xendit_payment_expiry_minutes)::text
   from public.admin_set_payment_settings('00000000-0000-4000-8000-000000003403', 'Norte Express', '09171234567',
     20000, 10000, 500000)),
  '(t,t,45)', 'a six-argument call keeps the switches and expiry');
select throws_ok(
  $$select public.admin_set_payment_settings('00000000-0000-4000-8000-000000003403', 'Norte Express', '09171234567',
     20000, 10000, 500000, null, null, 5)$$,
  '22023', 'Set the payment expiry between 10 and 1,440 minutes.', 'the expiry stays between 10 and 1,440 minutes');
select ok(to_regprocedure('public.admin_set_payment_settings(uuid, text, text, bigint, bigint, bigint)') is null,
  'the old six-parameter signature is gone (no ambiguous call)');

-- 4. Manual path ------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-000000003401');
select is((select gcash_reference from public.rider_request_topup(30000, '3400000000010')), '3400000000010',
  'a rider sends a manual top-up while an unpaid Xendit payment is open');
select public.rider_request_topup(10000, '3400000000011');
select lives_ok($$select public.rider_request_topup(10000, '3400000000012')$$,
  'the unpaid Xendit payment does not count toward the 3 waiting');
select is((select pending_topup_centavos from public.rider_credit_summary()), 50000::bigint,
  'waiting credit counts manual top-ups only, not the ₱400 Xendit payment');
select is((select row(xendit_enabled, manual_enabled)::text from public.rider_credit_summary()), '(t,t)',
  'the summary says which top-up paths are on');
reset role;

select ok(to_regprocedure('public.admin_review_topup(uuid, uuid, boolean, text)') is null,
  'the old four-argument admin_review_topup is gone');
select throws_ok(
  $$select public.admin_review_topup('00000000-0000-4000-8000-000000003403', pg_temp.topup('3400000000010'), true, null, 20000)$$,
  '22023', 'That doesn''t match the rider''s amount. Reject it with a reason, or ask the rider.',
  'approving with a different verified amount is refused');
select throws_ok(
  $$select public.admin_review_topup('00000000-0000-4000-8000-000000003403', pg_temp.topup('3400000000010'), true, null)$$,
  '22023', 'That doesn''t match the rider''s amount. Reject it with a reason, or ask the rider.',
  'approving without a verified amount is refused');
select is((select count(*)::int from public.rider_credit_ledger where topup_id = pg_temp.topup('3400000000010')), 0,
  'a refused approval adds no credit');
select is(
  (select status from public.admin_review_topup('00000000-0000-4000-8000-000000003403', pg_temp.topup('3400000000010'),
     true, null, 30000)),
  'approved', 'approving with the rider''s amount works');
select is(
  (select count(*)::int from public.rider_credit_ledger
   where topup_id = pg_temp.topup('3400000000010') and entry = 'topup' and amount_centavos = 30000),
  1, 'exactly one topup ledger row');
select is(
  (select status from public.admin_review_topup('00000000-0000-4000-8000-000000003403', pg_temp.topup('3400000000011'),
     false, 'No GCash transfer with this reference number')),
  'rejected', 'rejecting needs no verified amount');
select throws_ok(
  format($$select public.admin_review_topup('00000000-0000-4000-8000-000000003403', %L, true, null, 40000)$$,
    (select id from public.rider_credit_topups where xendit_reference_id = 'norte-test-3410')),
  '22023', 'Xendit top-ups are added automatically.', 'ops cannot approve a Xendit top-up by hand');
select throws_ok(
  format($$select public.admin_review_topup('00000000-0000-4000-8000-000000003403', %L, false, 'Trying to reject it by hand')$$,
    (select id from public.rider_credit_topups where xendit_reference_id = 'norte-test-3410')),
  '22023', 'Xendit top-ups are added automatically.', 'or reject one');

-- Manual top-ups switched off.
select public.admin_set_payment_settings('00000000-0000-4000-8000-000000003403', 'Norte Express', '09171234567',
  20000, 10000, 500000, null, false, null);
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-000000003402');
select throws_ok($$select public.rider_request_topup(30000, '3400000000020')$$,
  'P0001', 'GCash reference top-ups are off. Use Pay with GCash.', 'no manual top-ups while ops has them off');
select is((select manual_enabled from public.rider_credit_summary()), false, 'the rider''s summary shows manual is off');
reset role;
select is(
  (select status from public.admin_review_topup('00000000-0000-4000-8000-000000003403', pg_temp.topup('3400000000001'),
     true, null, 20000)),
  'approved', 'ops can still clear manual top-ups already waiting');

select * from finish();
rollback;
