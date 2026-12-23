-- F6.3 / F6.4 / F7.6 — rider commission credit (ADR-028; 20251204160000, 20251204170000).
-- Run with: pnpm test:db
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

-- Ops cancels for the rider (20251222090000: riders can't cancel a job). A dedicated admin, party to no errand.
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at)
values ('00000000-0000-4000-8000-00000000ad01', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  '639990009901', now());
update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-00000000ad01';
create function pg_temp.ops_cancel(p_errand uuid) returns public.errands language sql security definer as
  $o$select * from public.admin_cancel_errand('00000000-0000-4000-8000-00000000ad01', p_errand, 'Ops cancelled the job in this test')$o$;
grant execute on function pg_temp.ops_cancel(uuid) to public;
-- match_riders_nearby is internal since 20251219090000; its matching rules are still checked here, as the database runs it.
create function pg_temp.match_riders_nearby(p_zone_slug text, p_lng double precision, p_lat double precision, p_kind text,
  p_settlement_mode text default 'rider_fronts_cod', p_estimated_goods_centavos bigint default 0,
  p_radius_meters double precision default 8000, p_limit integer default 20, p_delivery_fee_centavos bigint default null)
returns table (rider_id uuid, vehicle_tier smallint, distance_meters double precision, available_float_centavos bigint,
  pabili_enabled boolean, padeliver_enabled boolean)
language sql security definer as $mr$
  select * from public.match_riders_nearby(p_zone_slug, p_lng, p_lat, p_kind, p_settlement_mode, p_estimated_goods_centavos,
    p_radius_meters, p_limit, p_delivery_fee_centavos)
$mr$;
grant execute on function pg_temp.match_riders_nearby(text, double precision, double precision, text, text, bigint, double precision, integer, bigint) to public;

-- Stands in for the rider's Storage upload of the receipt photo (rider_submit_receipt checks it, 20251219090000).
create function pg_temp.receipt_photo(p_errand uuid) returns text language plpgsql security definer as $rp$
begin
  insert into storage.objects (bucket_id, name, owner_id, metadata)
  select 'errand-receipts', p_errand || '/r.jpg', (select e.rider_id from public.errands as e where e.id = p_errand)::text,
         '{"mimetype":"image/jpeg"}'
  where not exists (select 1 from storage.objects as o where o.bucket_id = 'errand-receipts' and o.name = p_errand || '/r.jpg');
  return p_errand || '/r.jpg';
end $rp$;
grant execute on function pg_temp.receipt_photo(uuid) to public;

-- create_errand is service_role only since 20251204180000 (ADR-031). Tests still use it as a
-- shortcut: this wrapper runs it as service_role; auth.uid() is still the acting customer.
create function pg_temp.create_errand(
  p_zone_slug text, p_kind text, p_settlement_mode text, p_estimated_goods_centavos bigint,
  p_dropoff_landmark text, p_description text default null, p_category text default null,
  p_pickup_hint text default null, p_cargo_size text default null, p_requires_advance_payment boolean default false
) returns public.errands language sql security definer as $w$
  select public.create_errand(p_zone_slug, p_kind, p_settlement_mode, p_estimated_goods_centavos,
    p_dropoff_landmark, p_description, p_category, p_pickup_hint, p_cargo_size, p_requires_advance_payment);
$w$;
alter function pg_temp.create_errand(text, text, text, bigint, text, text, text, text, text, boolean) owner to service_role;
grant execute on function pg_temp.create_errand(text, text, text, bigint, text, text, text, text, text, boolean) to public;

insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at) values
  ('00000000-0000-4000-8000-0000000007a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000071', now()),
  ('00000000-0000-4000-8000-0000000007a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000072', now()),
  ('00000000-0000-4000-8000-0000000007a3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000073', now()),
  ('00000000-0000-4000-8000-0000000007a4', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000074', now()),
  ('00000000-0000-4000-8000-0000000007a5', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000075', now());
-- a1: customer · a2: rider · a3: second rider · a4: admin · a5: rider still in review
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values
  ('00000000-0000-4000-8000-0000000007a2', 2, 'approved'),
  ('00000000-0000-4000-8000-0000000007a3', 2, 'approved'),
  ('00000000-0000-4000-8000-0000000007a5', 2, 'pending');
update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-0000000007a4';
-- Known settings for this run (rolled back).
update public.payment_settings
set gcash_account_name = null, gcash_number = null, min_online_credit_centavos = 20000,
    topup_min_centavos = 10000, topup_max_centavos = 500000;
-- Only this test's riders are online (rolled back).
update public.rider_presence set online = false;

-- ADR-031 (20251204190000): settling needs a drop-off photo; this stands in for the upload + RPC.
create function pg_temp.dropoff_photo(p_errand uuid) returns void language sql security definer as
  $$insert into public.job_proofs (job_kind, job_id, kind, rider_id, storage_path, mime_type)
    select 'errand', e.id, 'dropoff', e.rider_id, e.id || '/d.jpg', 'image/jpeg' from public.errands as e where e.id = p_errand$$;
grant execute on function pg_temp.dropoff_photo(uuid) to public;
create function pg_temp.act_as(p_id text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.act_as(text) to public;
create function pg_temp.eid(p_desc text) returns uuid language sql security definer as
  'select id from public.errands where description = p_desc';
grant execute on function pg_temp.eid(text) to public;
create function pg_temp.credit(p_rider text) returns bigint language sql security definer as
  'select coalesce(sum(amount_centavos), 0)::bigint from public.rider_credit_ledger where rider_id = p_rider::uuid';
grant execute on function pg_temp.credit(text) to public;
create function pg_temp.fee_hold(p_desc text) returns bigint language sql security definer as
  'select public.commission_for_delivery_fee(delivery_fee_centavos) from public.errands where description = p_desc';
grant execute on function pg_temp.fee_hold(text) to public;
create function pg_temp.entries(p_desc text) returns text[] language sql security definer as
  $$select array_agg(entry order by entry) from public.rider_credit_ledger
    where job_kind = 'errand' and job_id = pg_temp.eid(p_desc)$$;
grant execute on function pg_temp.entries(text) to public;

-- 1. Who can write what ---------------------------------------------------------------------
select ok(not has_table_privilege('authenticated', 'public.rider_credit_ledger', 'insert')
          and not has_table_privilege('authenticated', 'public.rider_credit_ledger', 'update')
          and not has_table_privilege('service_role', 'public.rider_credit_ledger', 'insert')
          and not has_table_privilege('service_role', 'public.rider_credit_ledger', 'delete'),
  'nobody writes the ledger directly, not even web-admin');
select ok(not has_table_privilege('authenticated', 'public.rider_credit_topups', 'insert')
          and not has_table_privilege('service_role', 'public.rider_credit_topups', 'update'),
  'top-ups change only through RPCs');
select ok(not has_table_privilege('authenticated', 'public.payment_settings', 'update')
          and not has_table_privilege('service_role', 'public.payment_settings', 'update'),
  'payment settings change only through admin_set_payment_settings');
select ok(not has_table_privilege('anon', 'public.rider_credit_ledger', 'select')
          and not has_table_privilege('anon', 'public.payment_settings', 'select'),
  'signed-out clients read nothing');
select ok(not has_function_privilege('authenticated', 'public.admin_review_topup(uuid, uuid, boolean, text, bigint)', 'execute')
          and not has_function_privilege('authenticated', 'public.admin_adjust_rider_credit(uuid, uuid, bigint, text)', 'execute')
          and not has_function_privilege('authenticated', 'public.admin_set_payment_settings(uuid, text, text, bigint, bigint, bigint, boolean, boolean, integer)', 'execute'),
  'apps cannot call the admin credit RPCs');
select ok(has_function_privilege('service_role', 'public.admin_review_topup(uuid, uuid, boolean, text, bigint)', 'execute')
          and has_function_privilege('service_role', 'public.admin_adjust_rider_credit(uuid, uuid, bigint, text)', 'execute'),
  'web-admin can');
select ok(not has_function_privilege('authenticated', 'public.rider_credit_available_centavos(uuid)', 'execute')
          and not has_function_privilege('service_role', 'public.credit_release_job_hold(text, uuid, uuid)', 'execute')
          and not has_function_privilege('authenticated', 'public.rider_credit_lock(uuid)', 'execute'),
  'internal helpers stay internal');
select ok(has_function_privilege('service_role', 'public.admin_rider_credit_balances(uuid[])', 'execute')
          and not has_function_privilege('authenticated', 'public.admin_rider_credit_balances(uuid[])', 'execute'),
  'only web-admin reads every rider''s balance');

-- 2. Settings -----------------------------------------------------------------------------------
select throws_ok(
  $$select public.admin_set_payment_settings('00000000-0000-4000-8000-0000000007a1', 'Norte Express', '09171234567', 20000, 10000, 500000)$$,
  '42501', 'admin required', 'a non-admin cannot change payment settings');
select throws_ok(
  $$select public.admin_set_payment_settings('00000000-0000-4000-8000-0000000007a4', 'Norte Express', '12345', 20000, 10000, 500000)$$,
  '22023', null, 'a GCash number must be 11 digits starting with 09');
select throws_ok(
  $$select public.admin_set_payment_settings('00000000-0000-4000-8000-0000000007a4', 'Norte Express', null, 20000, 10000, 500000)$$,
  '22023', null, 'name and number go together');
select throws_ok(
  $$select public.admin_set_payment_settings('00000000-0000-4000-8000-0000000007a4', null, null, 20000, 50000, 10000)$$,
  '22023', null, 'the smallest top-up cannot exceed the largest');

-- 3. Top-up requests ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000007a2');
select throws_like($$select public.rider_request_topup(30000, '1234567890123')$$, '%aren''t open yet%',
  'top-ups are closed until ops sets Norte''s GCash details');
reset role;
select is(
  (select gcash_number from public.admin_set_payment_settings('00000000-0000-4000-8000-0000000007a4',
     ' Norte Express ', '0917-123-4567', 20000, 10000, 500000)),
  '09171234567', 'ops sets the GCash details (number cleaned up)');
set local role authenticated;
select is((select gcash_account_name from public.payment_settings), 'Norte Express', 'riders can read the GCash details');
select throws_like($$select public.rider_request_topup(5000, '1234567890123')$$, '%at least ₱100%', 'below the smallest top-up');
select throws_like($$select public.rider_request_topup(600000, '1234567890123')$$, '%at most ₱5,000%', 'above the largest top-up');
select throws_like($$select public.rider_request_topup(30000, '12AB')$$, '%reference number%', 'a reference must be digits');
select is((select gcash_reference from public.rider_request_topup(30000, '1234 567 890123')), '1234567890123',
  'a rider asks for ₱300 (reference cleaned up)');
select throws_like($$select public.rider_request_topup(30000, '1234567890123')$$, '%already sent%',
  'the same GCash reference cannot be claimed twice');
select public.rider_request_topup(10000, '2000000000001');
select public.rider_request_topup(10000, '2000000000002');
select throws_like($$select public.rider_request_topup(10000, '2000000000003')$$, '%3 top-ups waiting%',
  'at most 3 top-ups wait at once');
select pg_temp.act_as('00000000-0000-4000-8000-0000000007a3');
select throws_like($$select public.rider_request_topup(10000, '1234567890123')$$, '%already sent%',
  'another rider cannot claim the same GCash transfer');
select is((select count(*)::int from public.rider_credit_topups), 0, 'a rider sees only their own top-ups');
select pg_temp.act_as('00000000-0000-4000-8000-0000000007a5');
select throws_ok($$select public.rider_request_topup(30000, '3000000000001')$$, '42501', null,
  'a rider still in review cannot top up');
select pg_temp.act_as('00000000-0000-4000-8000-0000000007a2');
select is((select pending_topup_centavos from public.rider_credit_summary()), 50000::bigint,
  'the rider sees ₱500 waiting');
reset role;

-- 4. Ops reviews -------------------------------------------------------------------------------
create function pg_temp.topup(p_ref text) returns uuid language sql security definer as
  'select id from public.rider_credit_topups where gcash_reference = p_ref';
grant execute on function pg_temp.topup(text) to public;
select throws_ok(
  $$select public.admin_review_topup('00000000-0000-4000-8000-0000000007a1', pg_temp.topup('1234567890123'), true, null)$$,
  '42501', 'admin required', 'a non-admin cannot approve');
select throws_ok(
  $$select public.admin_review_topup('00000000-0000-4000-8000-0000000007a4', pg_temp.topup('2000000000001'), false, 'no')$$,
  '22023', null, 'a rejection needs a reason the rider can act on');
select is(
  (select status from public.admin_review_topup('00000000-0000-4000-8000-0000000007a4', pg_temp.topup('1234567890123'), true, null, 30000)),
  'approved', 'ops approves the ₱300 top-up');
select is(pg_temp.credit('00000000-0000-4000-8000-0000000007a2'), 30000::bigint, 'the rider now has ₱300 of credit');
select throws_like(
  $$select public.admin_review_topup('00000000-0000-4000-8000-0000000007a4', pg_temp.topup('1234567890123'), true, null)$$,
  '%already reviewed%', 'a top-up cannot be approved twice');
select is(
  (select status from public.admin_review_topup('00000000-0000-4000-8000-0000000007a4', pg_temp.topup('2000000000001'),
     false, 'No GCash transfer with this reference number')),
  'rejected', 'ops rejects one with a reason');
select is(pg_temp.credit('00000000-0000-4000-8000-0000000007a2'), 30000::bigint, 'a rejection adds nothing');
select throws_like($$update public.rider_credit_ledger set amount_centavos = 999999$$, '%append-only%',
  'the ledger cannot be edited, even by the owner');
select throws_like($$delete from public.rider_credit_ledger$$, '%append-only%', 'or deleted');

-- 5. Adjustments --------------------------------------------------------------------------------
select throws_ok(
  $$select public.admin_adjust_rider_credit('00000000-0000-4000-8000-0000000007a4', '00000000-0000-4000-8000-0000000007a2', -40000, 'Correcting a double approval')$$,
  '22023', null, 'credit cannot go below zero');
select throws_ok(
  $$select public.admin_adjust_rider_credit('00000000-0000-4000-8000-0000000007a4', '00000000-0000-4000-8000-0000000007a2', 5000, 'short')$$,
  '22023', null, 'an adjustment needs a reason');
select throws_ok(
  $$select public.admin_adjust_rider_credit('00000000-0000-4000-8000-0000000007a4', '00000000-0000-4000-8000-0000000007a1', 5000, 'Not a rider at all here')$$,
  'P0001', 'rider not found', 'only riders have credit');
select is(
  (select amount_centavos from public.admin_adjust_rider_credit('00000000-0000-4000-8000-0000000007a4',
     '00000000-0000-4000-8000-0000000007a3', 15000, 'Pilot starter credit for testing')),
  15000::bigint, 'ops gives the second rider ₱150');

-- 6. Going online needs the minimum -------------------------------------------------------------
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000007a3');
select throws_like(
  $$select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05)$$,
  '%at least ₱200 of credit%', 'under ₱200 of credit a rider cannot go online');
select lives_ok($$select public.rider_set_online(false)$$, 'going offline is always allowed');
select pg_temp.act_as('00000000-0000-4000-8000-0000000007a2');
select ok((select online from public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05)),
  'with ₱300 the rider goes online');
select public.rider_update_declared_cash(150000);
reset role;
select public.admin_adjust_rider_credit('00000000-0000-4000-8000-0000000007a4', '00000000-0000-4000-8000-0000000007a3',
  10000, 'Topping up to the minimum');
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000007a3');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select public.rider_update_declared_cash(150000);

-- 7. The rider list and the pick ----------------------------------------------------------------
select pg_temp.act_as('00000000-0000-4000-8000-0000000007a1');
select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 10000, 'Plaza', 'cr first');
select ok(
  (select count(*) = 2 from pg_temp.match_riders_nearby('bogo-city', 124.0, 11.05, 'pabili', 'rider_fronts_cod', 10000,
     8000, 20, (select delivery_fee_centavos from public.errands where description = 'cr first'))
   where rider_id in ('00000000-0000-4000-8000-0000000007a2', '00000000-0000-4000-8000-0000000007a3')),
  'both riders can cover this commission');
select ok(
  (select count(*) = 1 from pg_temp.match_riders_nearby('bogo-city', 124.0, 11.05, 'pabili', 'rider_fronts_cod', 10000,
     8000, 20, 220000)
   where rider_id in ('00000000-0000-4000-8000-0000000007a2', '00000000-0000-4000-8000-0000000007a3')),
  'a fee whose commission is above ₱250 hides the rider with ₱250 of credit');
select ok(
  (select count(*) = 2 from pg_temp.match_riders_nearby('bogo-city', 124.0, 11.05, 'pabili', 'rider_fronts_cod', 10000)
   where rider_id in ('00000000-0000-4000-8000-0000000007a2', '00000000-0000-4000-8000-0000000007a3')),
  'old callers without a fee still get the list');
select is((select status from public.customer_select_rider(pg_temp.eid('cr first'), '00000000-0000-4000-8000-0000000007a2')),
  'awaiting_confirm', 'the customer picks rider a2');

-- 8. Accept holds, delivery charges ------------------------------------------------------------
select pg_temp.act_as('00000000-0000-4000-8000-0000000007a2');
select public.rider_accept_errand(pg_temp.eid('cr first'));
select is(pg_temp.credit('00000000-0000-4000-8000-0000000007a2'), 30000 - pg_temp.fee_hold('cr first'),
  'accepting holds the job''s commission');
select is((select held_centavos from public.rider_credit_summary()), pg_temp.fee_hold('cr first'),
  'the rider sees it as held');
select is(pg_temp.entries('cr first'), array['hold'], 'one hold for the job');
select public.rider_advance_errand(pg_temp.eid('cr first'), 'purchasing');
select public.rider_submit_receipt(pg_temp.eid('cr first'), pg_temp.receipt_photo(pg_temp.eid('cr first')), 'image/jpeg', 9000);
select pg_temp.dropoff_photo(pg_temp.eid('cr first'));
select public.rider_settle_errand(pg_temp.eid('cr first'), 100000);
select is(pg_temp.credit('00000000-0000-4000-8000-0000000007a2'), 30000 - pg_temp.fee_hold('cr first'),
  'delivery keeps the same balance: the hold became the charge');
select is((select held_centavos from public.rider_credit_summary()), 0::bigint, 'nothing is held any more');
select is(pg_temp.entries('cr first'), array['commission', 'hold', 'release'], 'hold, release and commission rows');
reset role;
select is(
  (select -amount_centavos from public.rider_credit_ledger where job_id = pg_temp.eid('cr first') and entry = 'commission'),
  (select commission_centavos from public.errand_settlements where errand_id = pg_temp.eid('cr first')),
  'the credit charged equals the settlement''s commission');

-- 9. Cancel after accept releases the hold ----------------------------------------------------
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000007a1');
select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 10000, 'Plaza', 'cr dropped');
select public.customer_select_rider(pg_temp.eid('cr dropped'), '00000000-0000-4000-8000-0000000007a2');
select pg_temp.act_as('00000000-0000-4000-8000-0000000007a2');
select public.rider_accept_errand(pg_temp.eid('cr dropped'));
select pg_temp.ops_cancel(pg_temp.eid('cr dropped'));
select is(pg_temp.entries('cr dropped'), array['hold', 'release'], 'an ops cancel releases the hold');
select is(pg_temp.credit('00000000-0000-4000-8000-0000000007a2'), 30000 - pg_temp.fee_hold('cr first'),
  'and the credit is back');

select pg_temp.act_as('00000000-0000-4000-8000-0000000007a1');
select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 10000, 'Plaza', 'cr ops');
select public.customer_select_rider(pg_temp.eid('cr ops'), '00000000-0000-4000-8000-0000000007a3');
select pg_temp.act_as('00000000-0000-4000-8000-0000000007a3');
select public.rider_accept_errand(pg_temp.eid('cr ops'));
reset role;
select public.admin_cancel_errand('00000000-0000-4000-8000-0000000007a4', pg_temp.eid('cr ops'), 'Rider unreachable after accepting');
select is(pg_temp.entries('cr ops'), array['hold', 'release'], 'an ops cancel releases the hold too');
select is(pg_temp.credit('00000000-0000-4000-8000-0000000007a3'), 25000::bigint, 'rider a3 is back to ₱250');

-- 10. Credit that drops after the pick blocks the accept ------------------------------------------
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000007a1');
select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 10000, 'Plaza', 'cr low');
select public.customer_select_rider(pg_temp.eid('cr low'), '00000000-0000-4000-8000-0000000007a3');
reset role;
select public.admin_adjust_rider_credit('00000000-0000-4000-8000-0000000007a4', '00000000-0000-4000-8000-0000000007a3',
  -25000, 'Refunded unused credit to rider');
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000007a3');
select throws_like($$select public.rider_accept_errand(pg_temp.eid('cr low'))$$, '%Not enough credit%',
  'a rider without enough credit cannot accept');
select pg_temp.act_as('00000000-0000-4000-8000-0000000007a1');
select public.customer_cancel_errand(pg_temp.eid('cr low'));
select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 10000, 'Plaza', 'cr broke');
select throws_like($$select public.customer_select_rider(pg_temp.eid('cr broke'), '00000000-0000-4000-8000-0000000007a3')$$,
  '%insufficient credit%', 'and a customer cannot pick them');

-- 11. Who sees what --------------------------------------------------------------------------------
select is((select count(*)::int from public.rider_credit_ledger), 0, 'a customer sees no credit rows');
select pg_temp.act_as('00000000-0000-4000-8000-0000000007a3');
select ok((select bool_and(rider_id = '00000000-0000-4000-8000-0000000007a3') from public.rider_credit_ledger),
  'a rider sees only their own credit rows');
select is((select available_centavos from public.rider_credit_summary()), 0::bigint, 'the summary matches the ledger');
select is((select min_online_centavos from public.rider_credit_summary()), 20000::bigint, 'and shows the minimum');
reset role;
select is((select available_centavos from public.admin_rider_credit_balances(array['00000000-0000-4000-8000-0000000007a3'::uuid])),
  0::bigint, 'the admin balance matches the ledger');
select is((select count(*)::int from public.admin_rider_credit_balances(array[gen_random_uuid()])), 1,
  'a rider with no credit rows still gets a row');

select * from finish();
rollback;
