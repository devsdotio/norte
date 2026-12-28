-- F6.3 — Online rider top-ups through PayMongo (20260111090000, ADR-066), on the schema and RPCs first built for Xendit
-- (20260104090000 schema + manual verified amount; 20260104100000 RPCs; 20260104110000 cron dispatch).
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
    online_topups_enabled = false, manual_topups_enabled = true, online_payment_expiry_minutes = 30;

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
  $$insert into public.rider_credit_topups (rider_id, amount_centavos, method, gcash_reference, provider_reference_id)
    values ('00000000-0000-4000-8000-000000003401', 30000, 'paymongo', '3400000000002', 'norte-test-3402')$$,
  '23514', null, 'a PayMongo top-up cannot carry a GCash reference');
select throws_ok(
  $$insert into public.rider_credit_topups (rider_id, amount_centavos, method)
    values ('00000000-0000-4000-8000-000000003401', 30000, 'gcash_manual')$$,
  '23514', null, 'a manual top-up needs its GCash reference');
select throws_ok(
  $$insert into public.rider_credit_topups (rider_id, amount_centavos, gcash_reference, status)
    values ('00000000-0000-4000-8000-000000003401', 30000, '3400000000003', 'expired')$$,
  '23514', null, 'a manual top-up cannot expire');
select throws_ok(
  $$insert into public.rider_credit_topups (rider_id, amount_centavos, method, provider_reference_id, status)
    values ('00000000-0000-4000-8000-000000003401', 30000, 'paymongo', 'norte-test-3403', 'approved')$$,
  '23514', null, 'an approved PayMongo top-up needs paid_at');
select throws_ok(
  $$insert into public.rider_credit_topups (rider_id, amount_centavos, method, provider_reference_id, status)
    values ('00000000-0000-4000-8000-000000003401', 30000, 'paymongo', 'norte-test-3404', 'review')$$,
  '23514', null, 'a PayMongo top-up in review needs a flag');
select throws_ok(
  $$insert into public.rider_credit_topups (rider_id, amount_centavos, method, provider_reference_id, status)
    values ('00000000-0000-4000-8000-000000003401', 30000, 'paymongo', 'norte-test-3405', 'paid')$$,
  '23514', null, 'statuses are limited to the seven');

insert into public.rider_credit_topups (rider_id, amount_centavos, method, provider_reference_id)
values ('00000000-0000-4000-8000-000000003401', 40000, 'paymongo', 'norte-test-3410');
select is((select status from public.rider_credit_topups where provider_reference_id = 'norte-test-3410'), 'pending',
  'an unpaid PayMongo top-up is pending');
select throws_ok(
  $$insert into public.rider_credit_topups (rider_id, amount_centavos, method, provider_reference_id)
    values ('00000000-0000-4000-8000-000000003401', 50000, 'paymongo', 'norte-test-3411')$$,
  '23505', null, 'a rider has at most one unpaid PayMongo payment');
select throws_ok(
  $$insert into public.rider_credit_topups (rider_id, amount_centavos, method, provider_reference_id)
    values ('00000000-0000-4000-8000-000000003402', 50000, 'paymongo', 'norte-test-3410')$$,
  '23505', null, 'a PayMongo reference id is used once');

-- 2. Who reads the new tables -------------------------------------------------------------------
select ok(not has_table_privilege('authenticated', 'public.payment_webhook_events', 'SELECT'),
  'apps cannot read the webhook inbox');
select ok(not has_table_privilege('anon', 'public.payment_webhook_events', 'SELECT')
          and not has_table_privilege('authenticated', 'public.payment_reconciliation_runs', 'SELECT')
          and not has_table_privilege('authenticated', 'public.payment_reconciliation_items', 'SELECT')
          and not has_table_privilege('authenticated', 'public.payment_reconcile_settings', 'SELECT'),
  'nor the reconciliation tables or payment_reconcile_settings');
select ok(has_table_privilege('service_role', 'public.payment_webhook_events', 'SELECT')
          and has_table_privilege('service_role', 'public.payment_reconciliation_runs', 'SELECT')
          and has_table_privilege('service_role', 'public.payment_reconciliation_items', 'SELECT'),
  'web-admin reads the inbox and reconciliation');
select ok(not has_table_privilege('service_role', 'public.payment_webhook_events', 'INSERT')
          and not has_table_privilege('service_role', 'public.payment_webhook_events', 'UPDATE')
          and not has_table_privilege('service_role', 'public.payment_reconciliation_items', 'UPDATE')
          and not has_table_privilege('service_role', 'public.payment_reconciliation_runs', 'INSERT'),
  'but writes them only through RPCs');
select ok(not has_table_privilege('service_role', 'public.payment_reconcile_settings', 'SELECT'),
  'payment_reconcile_settings is closed to everyone, like push_settings');
select ok((select bool_and(c.relrowsecurity) from pg_catalog.pg_class as c
           where c.oid in ('public.payment_webhook_events'::regclass, 'public.payment_reconciliation_runs'::regclass,
                           'public.payment_reconciliation_items'::regclass, 'public.payment_reconcile_settings'::regclass)),
  'RLS is on for all four');

-- 3. Settings switches ------------------------------------------------------------------------------
select is(
  (select row(online_topups_enabled, manual_topups_enabled, online_payment_expiry_minutes)::text
   from public.admin_set_payment_settings('00000000-0000-4000-8000-000000003403', 'Norte Express', '09171234567',
     20000, 10000, 500000, true, true, 45)),
  '(t,t,45)', 'ops turns PayMongo on and sets the expiry');
select is(
  (select row(online_topups_enabled, manual_topups_enabled, online_payment_expiry_minutes)::text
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
  'a rider sends a manual top-up while an unpaid PayMongo payment is open');
select public.rider_request_topup(10000, '3400000000011');
select lives_ok($$select public.rider_request_topup(10000, '3400000000012')$$,
  'the unpaid PayMongo payment does not count toward the 3 waiting');
select is((select pending_topup_centavos from public.rider_credit_summary()), 50000::bigint,
  'waiting credit counts manual top-ups only, not the ₱400 PayMongo payment');
select is((select row(online_enabled, manual_enabled)::text from public.rider_credit_summary()), '(t,t)',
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
    (select id from public.rider_credit_topups where provider_reference_id = 'norte-test-3410')),
  '22023', 'Online top-ups are added automatically.', 'ops cannot approve a PayMongo top-up by hand');
select throws_ok(
  format($$select public.admin_review_topup('00000000-0000-4000-8000-000000003403', %L, false, 'Trying to reject it by hand')$$,
    (select id from public.rider_credit_topups where provider_reference_id = 'norte-test-3410')),
  '22023', 'Online top-ups are added automatically.', 'or reject one');

-- Manual top-ups switched off.
select public.admin_set_payment_settings('00000000-0000-4000-8000-000000003403', 'Norte Express', '09171234567',
  20000, 10000, 500000, null, false, null);
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-000000003402');
select throws_ok($$select public.rider_request_topup(30000, '3400000000020')$$,
  'P0001', 'GCash reference top-ups are off. Pay online instead.', 'no manual top-ups while ops has them off');
select is((select manual_enabled from public.rider_credit_summary()), false, 'the rider''s summary shows manual is off');
reset role;
select is(
  (select status from public.admin_review_topup('00000000-0000-4000-8000-000000003403', pg_temp.topup('3400000000001'),
     true, null, 20000)),
  'approved', 'ops can still clear manual top-ups already waiting');

-- 5. PayMongo RPCs (20260104100000) -------------------------------------------------------------------
-- Ids of the top-ups made below, by label.
create temp table xt (k text primary key, id uuid not null);
grant all on xt to public;
-- Service-side calls run with no rider in the JWT (push_enqueue skips the caller's own pushes).
create function pg_temp.act_as_service() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
end $$;
grant execute on function pg_temp.act_as_service() to public;

-- Start: PayMongo off, then on.
select public.admin_set_payment_settings('00000000-0000-4000-8000-000000003403', 'Norte Express', '09171234567',
  20000, 10000, 500000, false, null, null);
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-000000003402');
select throws_ok($$select public.rider_start_online_topup(30000)$$,
  'P0001', 'Paying online is off. Ask Norte, or send a GCash reference instead.', 'no PayMongo top-ups while ops has them off');
reset role;
select public.admin_set_payment_settings('00000000-0000-4000-8000-000000003403', 'Norte Express', '09171234567',
  20000, 10000, 500000, true, null, 30);
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-000000003402');
select throws_ok($$select public.rider_start_online_topup(9999)$$,
  'P0001', 'Top up at least ₱100.', 'a PayMongo top-up keeps the minimum');
select throws_ok($$select public.rider_start_online_topup(500001)$$,
  'P0001', 'Top up at most ₱5,000 at a time.', 'and the maximum');
insert into xt select 'A', id from public.rider_start_online_topup(30000);
select is(
  (select row(t.method, t.status, t.provider_reference_id = 'norte-topup-' || t.id,
              t.expires_at between now() + interval '29 minutes' and now() + interval '31 minutes')::text
   from public.rider_credit_topups as t where t.id = (select id from xt where k = 'A')),
  '(paymongo,pending,t,t)', 'start makes a pending PayMongo row with norte-topup-<id> and the expiry');
reset role;

-- paymongo-topup records PayMongo's checkout session once.
select pg_temp.act_as_service();
select lives_ok(
  format($$select public.payment_attach_checkout(%L, 'pr-3420', 'https://checkout.test/3420', now() + interval '30 minutes')$$,
    (select id from xt where k = 'A')),
  'the payment request is attached');
select throws_ok(
  format($$select public.payment_attach_checkout(%L, 'pr-3420b', 'https://checkout.test/3420b', null)$$,
    (select id from xt where k = 'A')),
  'P0001', 'already attached', 'a second attach is refused');

set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-000000003402');
select is((select id from public.rider_start_online_topup(30000)), (select id from xt where k = 'A'),
  'Pay again with the same amount reopens the same checkout');
insert into xt select 'B', id from public.rider_start_online_topup(50000);
select isnt((select id from xt where k = 'B'), (select id from xt where k = 'A'),
  'another amount makes a new payment');
reset role;
select is((select status from public.rider_credit_topups where id = (select id from xt where k = 'A')), 'cancelled',
  'and ends the old one cancelled');
select is(
  (select count(*)::int from public.rider_credit_topups
   where rider_id = '00000000-0000-4000-8000-000000003402' and method = 'paymongo' and status = 'pending'),
  1, 'there is never a second unpaid row');

-- Settle: paid and matching.
select pg_temp.act_as_service();
select public.payment_attach_checkout((select id from xt where k = 'B'), 'pr-3421', 'https://checkout.test/3421', null);
select is(
  public.payment_settle_topup('pr-3421', 'SUCCEEDED', 50000, 'PHP', 'norte-topup-' || (select id from xt where k = 'B')),
  'credited', 'a matching paid payment is credited');
select is(
  (select count(*)::int from public.rider_credit_ledger
   where topup_id = (select id from xt where k = 'B') and entry = 'topup' and amount_centavos = 50000),
  1, 'one topup ledger row for the requested amount');
select is(
  (select row(status, paid_at is not null, paid_amount_centavos, paid_currency, reviewed_by is null)::text
   from public.rider_credit_topups where id = (select id from xt where k = 'B')),
  '(approved,t,50000,PHP,t)', 'the row is approved with the paid facts and no reviewer');
select is(
  (select count(*)::int from public.push_outbox
   where recipient_id = '00000000-0000-4000-8000-000000003402' and kind = 'topup_approved'
     and data ->> 'topupId' = (select id from xt where k = 'B')::text and (data ->> 'amountCentavos')::bigint = 50000),
  1, 'the rider gets one topup_approved push');
select is(
  public.payment_settle_topup('pr-3421', 'SUCCEEDED', 50000, 'PHP', 'norte-topup-' || (select id from xt where k = 'B')),
  'unchanged', 'settling again changes nothing');
select is((select count(*)::int from public.rider_credit_ledger where topup_id = (select id from xt where k = 'B')), 1,
  'still one ledger row');

-- Review Focus 1: paid after Norte cancelled it.
select is(
  public.payment_settle_topup('pr-3420', 'SUCCEEDED', 30000, 'PHP', 'norte-topup-' || (select id from xt where k = 'A')),
  'credited', 'a payment PayMongo reports paid after Norte cancelled it is still credited');
select is(
  (select row(t.status, (select count(*) from public.rider_credit_ledger as l where l.topup_id = t.id))::text
   from public.rider_credit_topups as t where t.id = (select id from xt where k = 'A')),
  '(approved,1)', 'approved with one ledger row');
select is(
  (select count(*)::int from public.push_outbox
   where kind = 'topup_approved' and data ->> 'topupId' = (select id from xt where k = 'A')::text),
  1, 'and the rider is told');

-- Review Focus 3: a mismatch goes to review, no credit, the rider is not blocked.
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-000000003402');
insert into xt select 'C', id from public.rider_start_online_topup(30000);
reset role;
select pg_temp.act_as_service();
select public.payment_attach_checkout((select id from xt where k = 'C'), 'pr-3422', 'https://checkout.test/3422', null);
select is(
  public.payment_settle_topup('pr-3422', 'SUCCEEDED', 29999, 'PHP', 'norte-topup-' || (select id from xt where k = 'C')),
  'review', 'paid 1 centavo short goes to review');
select is(
  (select row(status, flag, paid_amount_centavos)::text from public.rider_credit_topups
   where id = (select id from xt where k = 'C')),
  '(review,"mismatch: amount",29999)', 'the flag names the amount and the paid amount is kept');
select is((select count(*)::int from public.rider_credit_ledger where topup_id = (select id from xt where k = 'C')), 0,
  'no credit for a mismatch');
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-000000003402');
insert into xt select 'D', id from public.rider_start_online_topup(30000);
select ok((select id from xt where k = 'D') <> (select id from xt where k = 'C'),
  'the rider can start a new top-up while one is in review');
reset role;
select pg_temp.act_as_service();
select public.payment_attach_checkout((select id from xt where k = 'D'), 'pr-3423', 'https://checkout.test/3423', null);
select is(public.payment_settle_topup('pr-3423', 'SUCCEEDED', 30000, 'PHP', 'norte-topup-somebody-else'),
  'review', 'a wrong reference_id goes to review');
select is((select flag from public.rider_credit_topups where id = (select id from xt where k = 'D')),
  'mismatch: reference_id', 'flagged as the reference');
select is(public.payment_settle_topup('pr-3499-unknown', 'SUCCEEDED', 30000, 'PHP', 'norte-topup-x'),
  'unknown', 'an id Norte does not know changes nothing');
select is(public.payment_settle_topup('pr-3422', 'SUCCEEDED', 30000, 'PHP', 'norte-topup-' || (select id from xt where k = 'C')),
  'unchanged', 'a row in review is not settled again');

-- Failed / expired at PayMongo, and paid after it expired.
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-000000003402');
insert into xt select 'E', id from public.rider_start_online_topup(20000);
reset role;
select pg_temp.act_as_service();
select public.payment_attach_checkout((select id from xt where k = 'E'), 'pr-3424', 'https://checkout.test/3424', null);
select is(public.payment_settle_topup('pr-3424', 'EXPIRED', null, null, null), 'expired', 'PayMongo expired it: expired');
select is(public.payment_settle_topup('pr-3424', 'FAILED', null, null, null), 'unchanged',
  'a failure after it expired changes nothing');
select is(
  public.payment_settle_topup('pr-3424', 'SUCCEEDED', 20000, 'PHP', 'norte-topup-' || (select id from xt where k = 'E')),
  'credited', 'paid after Norte marked it expired: credited');

-- The start failed at PayMongo.
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-000000003402');
insert into xt select 'F', id from public.rider_start_online_topup(15000);
reset role;
select pg_temp.act_as_service();
select public.payment_mark_start_failed((select id from xt where k = 'F'), 'PayMongo answered 503');
select is((select status from public.rider_credit_topups where id = (select id from xt where k = 'F')), 'failed',
  'a start PayMongo refused ends failed');
-- A late start-failure report for a payment whose checkout is already attached leaves it to the webhook / sweep.
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-000000003402');
insert into xt select 'G0', id from public.rider_start_online_topup(17000);
reset role;
select pg_temp.act_as_service();
select public.payment_attach_checkout((select id from xt where k = 'G0'), 'pr-3428', 'https://checkout.test/3428', null);
select public.payment_mark_start_failed((select id from xt where k = 'G0'), 'timed out after PayMongo answered');
select is(
  (select row(status, flag is null)::text from public.rider_credit_topups where id = (select id from xt where k = 'G0')),
  '(pending,t)', 'a pending payment with a payment request attached is not marked failed');

-- A double tap: the first tap's payment request isn't attached yet; the second gets the same row back.
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-000000003402');
insert into xt select 'H', id from public.rider_start_online_topup(12000);
select is((select id from public.rider_start_online_topup(12000)), (select id from xt where k = 'H'),
  'a second tap while the first payment is still being created returns the same row');
reset role;
select is((select status from public.rider_credit_topups where id = (select id from xt where k = 'H')), 'pending',
  'and does not cancel it');

-- The rider cancels.
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-000000003402');
insert into xt select 'G', id from public.rider_start_online_topup(15000);
select is((select status from public.rider_cancel_online_topup((select id from xt where k = 'G'))), 'cancelled',
  'the rider cancels an unpaid payment');
select is((select status from public.rider_cancel_online_topup((select id from xt where k = 'B'))), 'approved',
  'cancelling a paid one returns it unchanged');
select pg_temp.act_as('00000000-0000-4000-8000-000000003401');
select throws_ok(
  format($$select public.rider_cancel_online_topup(%L)$$, (select id from xt where k = 'F')),
  'P0001', 'top-up not found', 'a rider cannot cancel another rider''s top-up');
reset role;

-- PayMongo cancelled it; a currency mismatch; currency case.
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-000000003402');
insert into xt select 'I', id from public.rider_start_online_topup(13000);
reset role;
select pg_temp.act_as_service();
select public.payment_attach_checkout((select id from xt where k = 'I'), 'pr-3425', 'https://checkout.test/3425', null);
select is(public.payment_settle_topup('pr-3425', 'CANCELED', null, null, null), 'cancelled',
  'PayMongo CANCELED on an unpaid row: cancelled');
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-000000003402');
insert into xt select 'J', id from public.rider_start_online_topup(14000);
reset role;
select pg_temp.act_as_service();
select public.payment_attach_checkout((select id from xt where k = 'J'), 'pr-3426', 'https://checkout.test/3426', null);
select is(
  public.payment_settle_topup('pr-3426', 'SUCCEEDED', 14000, 'USD', 'norte-topup-' || (select id from xt where k = 'J')),
  'review', 'paid in another currency goes to review');
select is(
  (select row(flag, paid_currency)::text from public.rider_credit_topups where id = (select id from xt where k = 'J')),
  '("mismatch: currency",USD)', 'flagged as the currency');
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-000000003402');
insert into xt select 'K', id from public.rider_start_online_topup(16000);
reset role;
select pg_temp.act_as_service();
select public.payment_attach_checkout((select id from xt where k = 'K'), 'pr-3427', 'https://checkout.test/3427', null);
select is(
  public.payment_settle_topup('pr-3427', 'SUCCEEDED', 16000, 'php', 'norte-topup-' || (select id from xt where k = 'K')),
  'credited', 'the currency is compared without case');
select is((select paid_currency from public.rider_credit_topups where id = (select id from xt where k = 'K')), 'PHP',
  'and stored uppercase');

-- Webhook inbox.
select pg_temp.act_as_service();
select is(public.payment_record_webhook('evt-3401', 'payment.capture', '{"id":"evt-3401"}'::jsonb), true,
  'a new notification is recorded');
select is(public.payment_record_webhook('evt-3401', 'payment.capture', '{"id":"evt-3401"}'::jsonb), true,
  'the same notification again, before the first finished, is processed again (PayMongo''s retry)');
select is((select count(*)::int from public.payment_webhook_events where provider = 'paymongo' and dedupe_key = 'evt-3401'),
  1, 'and is stored once');
select public.payment_finish_webhook('evt-3401', 'error', 'PayMongo answered 503');
select is(
  (select row(outcome, error, processed_at is null)::text from public.payment_webhook_events
   where provider = 'paymongo' and dedupe_key = 'evt-3401'),
  '(error,"PayMongo answered 503",t)', 'a failed attempt records its error but stays unprocessed');
select is(public.payment_record_webhook('evt-3401', 'payment.capture', '{"id":"evt-3401"}'::jsonb), true,
  'so PayMongo''s retry after a failed attempt is processed again');
select public.payment_finish_webhook('evt-3401', 'credited', null);
select is(public.payment_record_webhook('evt-3401', 'payment.capture', '{"id":"evt-3401"}'::jsonb), false,
  'once processed, the same notification is a duplicate');
select is(
  (select row(outcome, processed_at is not null)::text from public.payment_webhook_events
   where provider = 'paymongo' and dedupe_key = 'evt-3401'),
  '(credited,t)', 'the outcome is recorded');

-- Ops resolves a review. Reconciliation already listed D as open_review (and an amount finding, which stays open).
insert into xt select 'run0', public.payment_open_reconciliation_run('daily', now() - interval '2 days', now() - interval '1 day');
select public.payment_add_reconciliation_item((select id from xt where k = 'run0'), 'open_review', 'pr-3423',
  (select id from xt where k = 'D'), 30000, 30000);
select public.payment_add_reconciliation_item((select id from xt where k = 'run0'), 'amount_mismatch', 'pr-3423',
  (select id from xt where k = 'D'), 30000, 30000);
select public.payment_close_reconciliation_run((select id from xt where k = 'run0'), 1, 2, null);
select throws_ok(
  format($$select public.admin_resolve_topup_review('00000000-0000-4000-8000-000000003403', %L, true, 'short')$$,
    (select id from xt where k = 'C')),
  '22023', 'Write a note of at least 10 characters.', 'resolving needs a note of 10 characters');
select throws_ok(
  format($$select public.admin_resolve_topup_review('00000000-0000-4000-8000-000000003401', %L, true, 'Paid 29999 in GCash history')$$,
    (select id from xt where k = 'C')),
  '42501', 'admin required', 'a non-admin cannot resolve');
select is(
  (select status from public.admin_resolve_topup_review('00000000-0000-4000-8000-000000003403',
     (select id from xt where k = 'C'), true, 'GCash history shows 299.99 received')),
  'approved', 'ops credits a payment in review');
select is(
  (select count(*)::int from public.rider_credit_ledger
   where topup_id = (select id from xt where k = 'C') and entry = 'topup' and amount_centavos = 29999
     and actor_id = '00000000-0000-4000-8000-000000003403'),
  1, 'with one ledger row of the amount actually paid');
select throws_ok(
  format($$select public.admin_resolve_topup_review('00000000-0000-4000-8000-000000003403', %L, true, 'Paid with another reference')$$,
    (select id from xt where k = 'D')),
  '22023', 'This payment can''t be credited as it is. Close it with a note and adjust the rider''s credit by hand.', 'a payment with another reference_id cannot be credited from review');
select throws_ok(
  format($$select public.admin_resolve_topup_review('00000000-0000-4000-8000-000000003403', %L, true, 'Paid 140 in another currency')$$,
    (select id from xt where k = 'J')),
  '22023', 'This payment can''t be credited as it is. Close it with a note and adjust the rider''s credit by hand.', 'nor one paid in another currency');
select is((select count(*)::int from public.rider_credit_ledger where topup_id = (select id from xt where k = 'J')), 0,
  'a refused credit adds nothing');
select is(
  (select status from public.admin_resolve_topup_review('00000000-0000-4000-8000-000000003403',
     (select id from xt where k = 'J'), false, 'Refunded the USD payment in PayMongo')),
  'rejected', 'the currency mismatch is closed with a note');
select is(
  (select status from public.admin_resolve_topup_review('00000000-0000-4000-8000-000000003403',
     (select id from xt where k = 'D'), false, 'Refunded in the PayMongo dashboard')),
  'rejected', 'or closes it without credit');
select is(
  (select row(resolved_at is not null, resolved_by, note)::text from public.payment_reconciliation_items
   where topup_id = (select id from xt where k = 'D') and kind = 'open_review'),
  '(t,00000000-0000-4000-8000-000000003403,"Refunded in the PayMongo dashboard")',
  'resolving the review also resolves its open_review finding, with the same admin and note');
select ok(
  (select resolved_at is null from public.payment_reconciliation_items
   where topup_id = (select id from xt where k = 'D') and kind = 'amount_mismatch'),
  'other findings for that top-up stay open');
select is(
  (select count(*)::int from public.push_outbox
   where recipient_id = '00000000-0000-4000-8000-000000003402' and kind = 'topup_rejected'
     and data ->> 'topupId' = (select id from xt where k = 'D')::text),
  1, 'closing a review without credit tells the rider once');
-- An admin cannot resolve their own payment (a review row written straight in for the admin's profile).
insert into public.rider_credit_topups
  (rider_id, amount_centavos, method, provider_reference_id, status, flag, paid_at, paid_amount_centavos, paid_currency)
values ('00000000-0000-4000-8000-000000003403', 30000, 'paymongo', 'norte-test-3430', 'review', 'mismatch: amount',
  now(), 29000, 'PHP');
select throws_ok(
  format($$select public.admin_resolve_topup_review('00000000-0000-4000-8000-000000003403', %L, true, 'Crediting my own payment')$$,
    (select id from public.rider_credit_topups where provider_reference_id = 'norte-test-3430')),
  '42501', 'You cannot review your own top-up.', 'an admin cannot resolve their own top-up');
select is((select count(*)::int from public.rider_credit_ledger where topup_id = (select id from xt where k = 'D')), 0,
  'closing adds no credit');
select throws_ok(
  format($$select public.admin_resolve_topup_review('00000000-0000-4000-8000-000000003403', %L, true, 'Trying a second time')$$,
    (select id from xt where k = 'D')),
  'P0001', 'This top-up isn''t waiting for review. Refresh the page to see the latest.', 'a closed review stays closed');

-- Reconciliation.
select public.payment_record_fee('pr-3421', 1150);
select is((select fee_centavos from public.rider_credit_topups where id = (select id from xt where k = 'B')), 1150::bigint,
  'the fee is recorded');
select is((select count(*)::int from public.rider_credit_ledger where topup_id = (select id from xt where k = 'B')), 1,
  'and never deducted from the rider''s credit');
insert into xt select 'run', public.payment_open_reconciliation_run('daily', now() - interval '1 day', now());
select public.payment_add_reconciliation_item((select id from xt where k = 'run'), 'amount_mismatch', 'pr-3422',
  (select id from xt where k = 'C'), 29999, 30000);
select public.payment_add_reconciliation_item((select id from xt where k = 'run'), 'amount_mismatch', 'pr-3422',
  (select id from xt where k = 'C'), 29999, 30000);
select is((select count(*)::int from public.payment_reconciliation_items where provider_payment_id = 'pr-3422'), 1,
  'an open finding is not repeated');
select public.payment_close_reconciliation_run((select id from xt where k = 'run'), 4, 1, null);
select is(
  (select row(checked, mismatches, finished_at is not null)::text from public.payment_reconciliation_runs
   where id = (select id from xt where k = 'run')),
  '(4,1,t)', 'the run is closed with its counts');
select throws_ok(
  format($$select public.admin_resolve_reconciliation_item('00000000-0000-4000-8000-000000003403', %L, 'ok')$$,
    (select id from public.payment_reconciliation_items where provider_payment_id = 'pr-3422')),
  '22023', 'Write a note of at least 10 characters.', 'resolving a finding needs a note');
select lives_ok(
  format($$select public.admin_resolve_reconciliation_item('00000000-0000-4000-8000-000000003403', %L, 'Credited 299.99 after checking')$$,
    (select id from public.payment_reconciliation_items where provider_payment_id = 'pr-3422')),
  'ops resolves a finding');

-- The sweep list: unpaid payments with a payment request.
select public.payment_attach_checkout(
  (select id from public.rider_credit_topups where provider_reference_id = 'norte-test-3410'),
  'pr-3410', 'https://checkout.test/3410', null);
select ok(exists (select 1 from public.payment_pending_for_sweep(interval '0') where provider_payment_id = 'pr-3410'),
  'the sweep lists an unpaid payment');
select ok(not exists (select 1 from public.payment_pending_for_sweep(interval '0') where provider_payment_id = 'pr-3421'),
  'but not a paid one');
select ok(not exists (select 1 from public.payment_pending_for_sweep(interval '1 hour') where provider_payment_id = 'pr-3410'),
  'nor one younger than the age asked for');
-- Cancelled / expired / failed payments from the last day too (the rider may have paid anyway), newest first.
update public.rider_credit_topups set created_at = now() - interval '3 hours' where provider_reference_id = 'norte-test-3410';
update public.rider_credit_topups set created_at = now() - interval '1 hour' where provider_payment_id = 'pr-3425';
select ok(exists (select 1 from public.payment_pending_for_sweep(interval '0') where provider_payment_id = 'pr-3425'),
  'the sweep lists a payment cancelled within the last day');
select is(
  (select array_agg(t.created_at order by s.n) from public.payment_pending_for_sweep(interval '0') with ordinality as s(topup_id, provider_payment_id, status, expires_at, n)
   join public.rider_credit_topups as t on t.id = s.topup_id),
  (select array_agg(t.created_at order by t.created_at desc) from public.payment_pending_for_sweep(interval '0') as s
   join public.rider_credit_topups as t on t.id = s.topup_id),
  'newest first');
select ok(
  (select array_position(array_agg(provider_payment_id), 'pr-3425') < array_position(array_agg(provider_payment_id), 'pr-3410')
   from public.payment_pending_for_sweep(interval '0')),
  'so the cancelled payment of an hour ago comes before the unpaid one of three hours ago');
update public.rider_credit_topups set created_at = now() - interval '2 days' where provider_payment_id = 'pr-3425';
select ok(exists (select 1 from public.payment_pending_for_sweep(interval '0') where provider_payment_id = 'pr-3425'),
  'a cancelled checkout is listed whatever its age while PayMongo hasn''t closed it');
update public.rider_credit_topups set provider_closed_at = now() where provider_payment_id = 'pr-3425';
select ok(not exists (select 1 from public.payment_pending_for_sweep(interval '0') where provider_payment_id = 'pr-3425'),
  'but not once PayMongo confirmed it closed');
update public.rider_credit_topups set created_at = now() - interval '2 days' where provider_reference_id = 'norte-test-3410';
select ok(exists (select 1 from public.payment_pending_for_sweep(interval '0') where provider_payment_id = 'pr-3410'),
  'an unpaid payment is listed whatever its age');

-- Apps cannot call the service-side functions.
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-000000003402');
select throws_ok($$select public.payment_attach_checkout(gen_random_uuid(), 'x', 'https://x.test', null)$$,
  '42501', null, 'apps cannot call payment_attach_checkout');
select throws_ok($$select public.payment_mark_start_failed(gen_random_uuid(), 'x')$$,
  '42501', null, 'apps cannot call payment_mark_start_failed');
select throws_ok($$select public.payment_record_webhook('x', 'x', '{}'::jsonb)$$,
  '42501', null, 'apps cannot call payment_record_webhook');
select throws_ok($$select public.payment_finish_webhook('x', 'x', null)$$,
  '42501', null, 'apps cannot call payment_finish_webhook');
select throws_ok($$select public.payment_settle_topup('pr-3420', 'SUCCEEDED', 30000, 'PHP', 'x')$$,
  '42501', null, 'apps cannot call payment_settle_topup');
select throws_ok($$select public.admin_resolve_topup_review(gen_random_uuid(), gen_random_uuid(), true, 'xxxxxxxxxxxx')$$,
  '42501', null, 'apps cannot call admin_resolve_topup_review');
select throws_ok($$select public.payment_record_fee('x', 1)$$,
  '42501', null, 'apps cannot call payment_record_fee');
select throws_ok($$select public.payment_open_reconciliation_run('sweep', null, null)$$,
  '42501', null, 'apps cannot call payment_open_reconciliation_run');
select throws_ok($$select public.payment_add_reconciliation_item(gen_random_uuid(), 'reversed', 'x', null, 1, 1)$$,
  '42501', null, 'apps cannot call payment_add_reconciliation_item');
select throws_ok($$select public.payment_close_reconciliation_run(gen_random_uuid(), 0, 0, null)$$,
  '42501', null, 'apps cannot call payment_close_reconciliation_run');
select throws_ok($$select * from public.payment_pending_for_sweep(interval '0')$$,
  '42501', null, 'apps cannot call payment_pending_for_sweep');
select throws_ok($$select public.admin_resolve_reconciliation_item(gen_random_uuid(), gen_random_uuid(), 'xxxxxxxxxxxx')$$,
  '42501', null, 'apps cannot call admin_resolve_reconciliation_item');
select throws_ok($$select public.payment_reconcile_dispatch('sweep')$$,
  '42501', null, 'apps cannot call payment_reconcile_dispatch');
reset role;

-- 20260104110000: payment_reconcile_dispatch and the cron jobs -----------------------------------------
select ok(not has_function_privilege('authenticated', 'public.payment_reconcile_dispatch(text)', 'execute'),
  'authenticated cannot execute payment_reconcile_dispatch');
select ok(not has_function_privilege('service_role', 'public.payment_reconcile_dispatch(text)', 'execute'),
  'nor can the service key (cron only)');

-- Other tests in this file may have queued push calls: compare against the count before.
delete from public.payment_reconcile_settings;
create temp table payment_queued as select count(*)::int as n from net.http_request_queue;
select lives_ok($$select public.payment_reconcile_dispatch('sweep')$$, 'dispatch runs with no payment_reconcile_settings');
select is((select count(*)::int from net.http_request_queue), (select n from payment_queued),
  'with no payment_reconcile_settings, no HTTP call is queued');

insert into public.payment_reconcile_settings (function_url, auth_secret) values (null, null);
select public.payment_reconcile_dispatch('sweep');
select is((select count(*)::int from net.http_request_queue), (select n from payment_queued),
  'with an empty payment_reconcile_settings row, no HTTP call is queued');

update public.payment_reconcile_settings
set function_url = 'https://example.invalid/functions/v1/paymongo-reconcile', auth_secret = 'test-secret-0123456789';
select public.payment_reconcile_dispatch('daily');
select is((select count(*)::int from net.http_request_queue where url = 'https://example.invalid/functions/v1/paymongo-reconcile'), 1,
  'with settings, one call is queued');
select is((select convert_from(body, 'utf8')::jsonb ->> 'kind' from net.http_request_queue
           where url = 'https://example.invalid/functions/v1/paymongo-reconcile'), 'daily',
  'it posts the kind');
select is((select headers ->> 'Authorization' from net.http_request_queue
           where url = 'https://example.invalid/functions/v1/paymongo-reconcile'), 'Bearer test-secret-0123456789',
  'with the payment_reconcile_settings secret as a bearer');
select public.payment_reconcile_dispatch('weekly');
select is((select count(*)::int from net.http_request_queue where url = 'https://example.invalid/functions/v1/paymongo-reconcile'), 1,
  'an unknown kind queues nothing');

select ok(exists (select 1 from cron.job where jobname = 'payment-sweep' and schedule = '*/10 * * * *'),
  'payment-sweep runs every 10 minutes');
select ok(exists (select 1 from cron.job where jobname = 'payment-daily' and schedule = '0 19 * * *'),
  'payment-daily runs at 19:00 UTC (03:00 Manila)');


-- 9. PayMongo (20260111090000): charge, channel and fee; closed sessions; the daily list; Xendit history -----------
select pg_temp.act_as_service();
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-000000003401');
insert into xt select 'P1', id from public.rider_start_online_topup(25000);
reset role;
select pg_temp.act_as_service();
select public.payment_attach_checkout((select id from xt where k = 'P1'), 'cs_3491', 'https://checkout.paymongo.com/cs_3491', null);
select is((select row(provider_closed_at is null, expires_at > now())::text from public.rider_credit_topups
           where id = (select id from xt where k = 'P1')), '(t,t)',
  'a new checkout is open at PayMongo and keeps Norte''s expiry when PayMongo gives none');
select is(public.payment_settle_topup('cs_3491', 'PENDING', null, null, null), 'unchanged',
  'an open session (a failed attempt included) changes nothing');
select is((select provider_closed_at is null from public.rider_credit_topups where id = (select id from xt where k = 'P1')), true,
  'and leaves the session open');
select is(
  public.payment_settle_topup('cs_3491', 'SUCCEEDED', 25000, 'PHP', 'norte-topup-' || (select id from xt where k = 'P1'),
    'pay_3491', 'gcash', 625),
  'credited', 'a paid PayMongo session is credited');
select is(
  (select row(status, provider_charge_id, paid_via, fee_centavos, provider_closed_at is not null)::text
   from public.rider_credit_topups where id = (select id from xt where k = 'P1')),
  '(approved,pay_3491,gcash,625,t)', 'with the charge id, the channel, PayMongo''s fee, and the session closed');
select is((select count(*)::int from public.rider_credit_ledger where topup_id = (select id from xt where k = 'P1')), 1,
  'one ledger row');
select is(
  public.payment_settle_topup('cs_3491', 'SUCCEEDED', 25000, 'PHP', 'norte-topup-' || (select id from xt where k = 'P1'),
    'pay_3491', 'gcash', 625),
  'unchanged', 'the same paid session settled again (webhook and sweep) credits nothing more');
select is((select count(*)::int from public.rider_credit_ledger where topup_id = (select id from xt where k = 'P1')), 1,
  'still one ledger row');
select is((select amount_centavos from public.rider_credit_ledger where topup_id = (select id from xt where k = 'P1')), 25000::bigint,
  'Norte absorbs the fee: the rider gets the full amount');

-- A fee missing at credit time is filled on a later settle; an existing fee is never overwritten.
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-000000003401');
insert into xt select 'P2', id from public.rider_start_online_topup(15000);
reset role;
select pg_temp.act_as_service();
select public.payment_attach_checkout((select id from xt where k = 'P2'), 'cs_3492', 'https://checkout.paymongo.com/cs_3492', null);
select public.payment_settle_topup('cs_3492', 'SUCCEEDED', 15000, 'PHP', 'norte-topup-' || (select id from xt where k = 'P2'),
  'pay_3492', 'qrph', null);
select is((select fee_centavos from public.rider_credit_topups where id = (select id from xt where k = 'P2')), null::bigint,
  'no fee yet when PayMongo gave none');
select public.payment_settle_topup('cs_3492', 'SUCCEEDED', 15000, 'PHP', 'norte-topup-' || (select id from xt where k = 'P2'),
  'pay_3492', 'qrph', 300);
select is((select fee_centavos from public.rider_credit_topups where id = (select id from xt where k = 'P2')), 300::bigint,
  'a later settle records the fee');
select public.payment_settle_topup('cs_3492', 'SUCCEEDED', 15000, 'PHP', 'norte-topup-' || (select id from xt where k = 'P2'),
  'pay_3492', 'qrph', 999);
select is((select fee_centavos from public.rider_credit_topups where id = (select id from xt where k = 'P2')), 300::bigint,
  'and is never overwritten');
select is(public.payment_settle_topup('cs_3492', 'SUCCEEDED', 15000, 'PHP', 'norte-topup-x', 'pay_bad', 'Not A Channel!', -5),
  'unchanged', 'an approved row ignores a later odd answer');

-- EXPIRED closes the session whatever Norte's status; a cancelled row stays cancelled.
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-000000003401');
insert into xt select 'P3', id from public.rider_start_online_topup(12000);
select is((select status from public.rider_cancel_online_topup((select id from xt where k = 'P3'))), 'cancelled',
  'the rider cancels a PayMongo top-up');
reset role;
select pg_temp.act_as_service();
select public.payment_attach_checkout((select id from xt where k = 'P3'), 'cs_3493', 'https://checkout.paymongo.com/cs_3493', null);
select ok(exists (select 1 from public.payment_pending_for_sweep(interval '1 hour') where provider_payment_id = 'cs_3493'),
  'the sweep lists a cancelled session at once, so it is expired at PayMongo');
select is(public.payment_settle_topup('cs_3493', 'EXPIRED', null, null, null), 'unchanged',
  'expired at PayMongo: a cancelled row stays cancelled');
select is((select row(status, provider_closed_at is not null)::text from public.rider_credit_topups
           where id = (select id from xt where k = 'P3')), '(cancelled,t)', 'and its session is closed');
select ok(not exists (select 1 from public.payment_pending_for_sweep(interval '0') where provider_payment_id = 'cs_3493'),
  'so the sweep stops asking');

-- A pending row past its expiry is listed; younger pending rows are left to the webhook.
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-000000003401');
insert into xt select 'P4', id from public.rider_start_online_topup(11000);
reset role;
select pg_temp.act_as_service();
select public.payment_attach_checkout((select id from xt where k = 'P4'), 'cs_3494', 'https://checkout.paymongo.com/cs_3494', null);
select ok(not exists (select 1 from public.payment_pending_for_sweep(interval '5 minutes') where provider_payment_id = 'cs_3494'),
  'a pending checkout younger than 5 minutes is left to the webhook');
update public.rider_credit_topups set created_at = now() - interval '40 minutes', expires_at = now() - interval '10 minutes'
where id = (select id from xt where k = 'P4');
select is((select status from public.payment_pending_for_sweep(interval '5 minutes') where provider_payment_id = 'cs_3494'), 'pending',
  'an older one is listed with its status');
select ok((select expires_at < now() from public.payment_pending_for_sweep(interval '5 minutes') where provider_payment_id = 'cs_3494'),
  'and its expiry, so the sweep knows to expire it');
select is(public.payment_settle_topup('cs_3494', 'EXPIRED', null, null, null), 'expired', 'expired at PayMongo: expired');

-- Refunded at PayMongo before Norte credited it: review, never credit, and ops cannot credit it from review.
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-000000003401');
insert into xt select 'P5', id from public.rider_start_online_topup(12000);
reset role;
select pg_temp.act_as_service();
select public.payment_attach_checkout((select id from xt where k = 'P5'), 'cs_3495', 'https://checkout.paymongo.com/cs_3495', null);
select is(
  public.payment_settle_topup('cs_3495', 'REFUNDED', 12000, 'PHP', 'norte-topup-' || (select id from xt where k = 'P5'),
    'pay_3495', 'gcash', 300),
  'review', 'a payment refunded before it was credited goes to review');
select is(
  (select row(status, flag, fee_centavos, provider_closed_at is not null)::text
   from public.rider_credit_topups where id = (select id from xt where k = 'P5')),
  '(review,refunded,300,t)', 'flagged refunded, with the fee, and the session closed');
select is((select count(*)::int from public.rider_credit_ledger where topup_id = (select id from xt where k = 'P5')), 0,
  'no credit for a refunded payment');
select throws_ok(
  format($$select public.admin_resolve_topup_review('00000000-0000-4000-8000-000000003403', %L, true, 'Crediting a refunded payment')$$,
    (select id from xt where k = 'P5')),
  '22023', 'This payment can''t be credited as it is. Close it with a note and adjust the rider''s credit by hand.',
  'ops cannot credit a refunded payment from review');

-- PayMongo doesn't know the session (another account or mode): pending → expired and closed, so the sweep and
-- account deletion stop waiting on it.
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-000000003402');
insert into xt select 'P6', id from public.rider_start_online_topup(10000);
reset role;
select pg_temp.act_as_service();
select public.payment_attach_checkout((select id from xt where k = 'P6'), 'cs_3496', 'https://checkout.paymongo.com/cs_3496', null);
select is(public.payment_settle_topup('cs_3496', 'GONE', null, null, null), 'expired', 'a session PayMongo doesn''t know expires the row');
select is((select row(status, provider_closed_at is not null)::text from public.rider_credit_topups
           where id = (select id from xt where k = 'P6')), '(expired,t)', 'and closes it');
select ok(not exists (select 1 from public.payment_pending_for_sweep(interval '0') where provider_payment_id = 'cs_3496'),
  'so the sweep stops asking');
select is((select count(*)::int from public.rider_credit_ledger where topup_id = (select id from xt where k = 'P6')), 0,
  'and nothing is credited');

-- payment_record_fee only fills a missing fee.
select public.payment_record_fee('cs_3491', 1);
select is((select fee_centavos from public.rider_credit_topups where id = (select id from xt where k = 'P1')), 625::bigint,
  'payment_record_fee never overwrites a recorded fee');

-- Settle only finds PayMongo rows.
select is(public.payment_settle_topup('pr-xendit-history', 'SUCCEEDED', 10000, 'PHP', 'norte-topup-x'), 'unknown',
  'an id Norte has no PayMongo row for is unknown');
select throws_ok(
  $$insert into public.rider_credit_topups (rider_id, amount_centavos, method) values ('00000000-0000-4000-8000-000000003401', 10000, 'stripe')$$,
  '23514', null, 'an unknown method is refused');

-- The daily list: credited in the window, plus every review.
select is(
  (select array_agg(provider_payment_id order by provider_payment_id)
   from public.payment_topups_for_daily(now() - interval '1 hour', now() + interval '1 hour')
   where provider_payment_id in ('cs_3491', 'cs_3492', 'cs_3493', 'cs_3494')),
  array['cs_3491', 'cs_3492'], 'the daily list has the credited PayMongo payments, not the closed unpaid ones');
select is(
  (select row(status, credited_centavos, fee_centavos)::text from public.payment_topups_for_daily(now() - interval '1 hour', now() + interval '1 hour')
   where provider_payment_id = 'cs_3491'), '(approved,25000,625)', 'with what was credited and the fee');
select ok(not exists (select 1 from public.payment_topups_for_daily(now() + interval '1 hour', now() + interval '2 hours')
                      where provider_payment_id = 'cs_3491'),
  'outside the window it is not listed');
select ok(
  (select coalesce(bool_and(status = 'review'), true) from public.payment_topups_for_daily(now() + interval '1 day', now() + interval '2 days')),
  'outside any window only reviews are listed');

-- Grants on the new list.
select ok(not has_function_privilege('authenticated', 'public.payment_topups_for_daily(timestamptz, timestamptz)', 'EXECUTE'),
  'riders cannot read the daily list');
select ok(has_function_privilege('service_role', 'public.payment_topups_for_daily(timestamptz, timestamptz)', 'EXECUTE'),
  'paymongo-reconcile can');

-- The old Xendit names are gone.
select ok(to_regprocedure('public.xendit_settle_topup(text, text, bigint, text, text)') is null, 'xendit_settle_topup is dropped');
select ok(to_regprocedure('public.rider_start_xendit_topup(bigint)') is null, 'rider_start_xendit_topup is dropped');
select ok(to_regclass('public.xendit_settings') is null and to_regclass('public.xendit_reconciliation_items') is null,
  'the xendit tables are renamed');
select ok(not exists (select 1 from cron.job where jobname in ('xendit-sweep', 'xendit-daily')), 'the xendit cron jobs are gone');

select * from finish();
rollback;
