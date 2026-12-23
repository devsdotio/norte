-- New-customer goods cap and the suspension gate (20251206100000, F1.2). Run with: pnpm test:db
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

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

-- Fixtures: a1 admin · c1 new customer · c2 customer suspended mid-errand · c3 customer (v2) · d1 rider
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at) values
  ('00000000-0000-4000-8000-0000000012a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000121', now()),
  ('00000000-0000-4000-8000-0000000012c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000122', now()),
  ('00000000-0000-4000-8000-0000000012c2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000123', now()),
  ('00000000-0000-4000-8000-0000000012c3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000124', now()),
  ('00000000-0000-4000-8000-0000000012d1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000125', now());
update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-0000000012a1';
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values
  ('00000000-0000-4000-8000-0000000012d1', 2, 'approved');
-- Fixture (ADR-028, 20251204170000): the test rider gets ₱1,000 of commission credit to go online and accept.
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason)
values ('00000000-0000-4000-8000-0000000012d1', 'adjustment', 100000, '00000000-0000-4000-8000-0000000012d1', 'test fixture credit');
-- Bogo charges a known flat ₱55: ops may have changed the live fare on a hosted project (rolled back).
-- F7.5: a change needs a reason, the current version and the zone name; a fare equal to the one
-- in force is refused, and on a fresh database this setup fare already is it, so that refusal is skipped.
do $fare$ begin
  perform public.admin_set_zone_fare('00000000-0000-4000-8000-0000000012a1', z.id,
    '{"pricing_model":"flat","base_fee_centavos":5500,"no_store_fee_centavos":5500}', 'test fare setup',
    (select c.id from public.zone_fare_config as c where c.zone_id = z.id order by c.created_at desc, c.id desc limit 1),
    z.name)
  from public.service_zones as z where z.slug = 'bogo-city';
exception when sqlstate 'P0001' then
  if sqlerrm <> 'This is the same as the current fare.' then raise; end if;
end $fare$;

create function pg_temp.act_as(p_id text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.act_as(text) to public;
create function pg_temp.eid(p_desc text) returns uuid language sql security definer as
  'select id from public.errands where description = p_desc';
grant execute on function pg_temp.eid(text) to public;
create function pg_temp.errand(p_desc text) returns public.errands language sql security definer as
  'select * from public.errands where description = p_desc';
grant execute on function pg_temp.errand(text) to public;
-- ADR-031 (20251204190000): settling needs a drop-off photo; this stands in for the upload + RPC.
create function pg_temp.dropoff_photo(p_errand uuid) returns void language sql security definer as
  $$insert into public.job_proofs (job_kind, job_id, kind, rider_id, storage_path, mime_type)
    select 'errand', e.id, 'dropoff', e.rider_id, e.id || '/d.jpg', 'image/jpeg' from public.errands as e where e.id = p_errand$$;
grant execute on function pg_temp.dropoff_photo(uuid) to public;

-- Hand a customer's COD Pabili to rider d1 and take it to 'confirmed'.
create function pg_temp.confirm(p_customer text, p_desc text, p_goods bigint) returns void
language plpgsql as $$
begin
  perform pg_temp.act_as(p_customer);
  perform pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', p_goods, 'Plaza', p_desc);
  perform public.customer_select_rider(pg_temp.eid(p_desc), '00000000-0000-4000-8000-0000000012d1');
  perform pg_temp.act_as('00000000-0000-4000-8000-0000000012d1');
  perform public.rider_accept_errand(pg_temp.eid(p_desc));
end $$;
grant execute on function pg_temp.confirm(text, text, bigint) to public;
-- Rider d1 shops, delivers and settles a confirmed errand.
create function pg_temp.finish_errand(p_desc text) returns public.errands
language plpgsql as $$
begin
  perform pg_temp.act_as('00000000-0000-4000-8000-0000000012d1');
  perform public.rider_advance_errand(pg_temp.eid(p_desc), 'purchasing');
  perform public.rider_submit_receipt(pg_temp.eid(p_desc), pg_temp.receipt_photo(pg_temp.eid(p_desc)), 'image/jpeg', 8000);
  perform pg_temp.dropoff_photo(pg_temp.eid(p_desc));
  return public.rider_settle_errand(pg_temp.eid(p_desc), 100000);
end $$;
grant execute on function pg_temp.finish_errand(text) to public;

-- Known settings: ops may have changed them on a hosted project (rolled back).
select public.admin_set_customer_trust_settings('00000000-0000-4000-8000-0000000012a1', 30000, 2, 2);

-- 1. trust_settings_admin_only -------------------------------------------------------------
select ok(not has_function_privilege('authenticated', 'public.admin_set_customer_trust_settings(uuid, bigint, integer, integer)', 'execute')
          and not has_function_privilege('anon', 'public.admin_set_customer_trust_settings(uuid, bigint, integer, integer)', 'execute'),
  'trust_settings_admin_only: apps cannot change the trust settings');
select ok(has_function_privilege('service_role', 'public.admin_set_customer_trust_settings(uuid, bigint, integer, integer)', 'execute'),
  'trust_settings_admin_only: web-admin (service role) can');
select throws_ok($$select public.admin_set_customer_trust_settings('00000000-0000-4000-8000-0000000012c1', 50000, 2, 2)$$,
  '42501', 'admin required', 'trust_settings_admin_only: a non-admin id is refused');
select ok(not has_function_privilege('authenticated', 'public.customer_order_gate(uuid, text, text, bigint)', 'execute')
          and not has_function_privilege('anon', 'public.customer_order_gate(uuid, text, text, bigint)', 'execute')
          and not has_function_privilege('service_role', 'public.customer_order_gate(uuid, text, text, bigint)', 'execute'),
  'the order gate is internal');
select throws_ok($$select public.admin_set_customer_trust_settings('00000000-0000-4000-8000-0000000012a1', -1, 2, 2)$$,
  '22023', 'The new-customer limit cannot be below zero.', 'a negative cap is refused');
select throws_ok($$select public.admin_set_customer_trust_settings('00000000-0000-4000-8000-0000000012a1', 30000, 51, 2)$$,
  '22023', 'The number of delivered errands must be between 0 and 50.', 'more than 50 delivered errands is refused');
select throws_ok($$select public.admin_set_customer_trust_settings('00000000-0000-4000-8000-0000000012a1', 30000, 2, 0)$$,
  '22023', 'The wrong-pin report count must be between 1 and 50.', 'a wrong-pin count of 0 is refused');
select is((select new_customer_goods_cap_centavos from public.payment_settings), 30000::bigint,
  'a refused change leaves the cap alone');
select is((select updated_by from public.payment_settings), '00000000-0000-4000-8000-0000000012a1'::uuid,
  'the settings record who changed them');

set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000012c1');
select is((select (new_customer_goods_cap_centavos, new_customer_until_delivered, wrong_pin_flag_reports)::text
           from public.payment_settings), '(30000,2,2)', 'the customer app can read the trust settings');

-- 2. The cap on a new customer's COD Pabili ------------------------------------------------
select throws_ok($$select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 30001, 'Plaza', 'cap over')$$,
  'New customers can order up to ₱300 of items with cash on delivery until 2 errands are delivered. Choose ''I''ll pay the store myself'' to order more.',
  'cap_refuses_over_cap_cod_pabili: one centavo over is refused with the limit and count');
select throws_like($$select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 30100, 'Plaza', 'cap over 301')$$,
  '%up to ₱300 %', 'cap_refuses_over_cap_cod_pabili: a ₱301 budget is refused');
select is((select count(*)::int from public.errands where description like 'cap over%'), 0, 'a refused order creates no errand');
select lives_ok($$select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 30000, 'Plaza', 'cap exact')$$,
  'cap_allows_exact_cap');
select is((pg_temp.errand('cap exact')).goods_cap_centavos, 30000::bigint, 'cap_records_goods_cap_on_errand');
select lives_ok($$select pg_temp.create_errand('bogo-city', 'pabili', 'customer_paid_seller', 500000, 'Plaza', 'cap paid seller')$$,
  'cap_skips_customer_paid_seller: a ₱5,000 order paid to the store is allowed');
select is((pg_temp.errand('cap paid seller')).goods_cap_centavos, null::bigint,
  'cap_skips_customer_paid_seller: no cap recorded');
select lives_ok($$select pg_temp.create_errand('bogo-city', 'padeliver', 'customer_paid_seller', 0, 'Plaza', 'cap padeliver')$$,
  'cap_skips_padeliver: a new customer can send a Padeliver');
select is((pg_temp.errand('cap padeliver')).goods_cap_centavos, null::bigint, 'cap_skips_padeliver: no cap recorded');
select throws_ok($$select pg_temp.create_errand('bogo-city', 'pabili', 'customer_prefund_rider', 10000, 'Plaza', 'prefund new')$$,
  'This payment option isn''t available yet.', 'prefund_refused_for_new_customer');
select is((select count(*)::int from public.errands where description = 'prefund new'), 0,
  'prefund_refused_for_new_customer: no errand created');

-- 3. Cancelled errands do not count --------------------------------------------------------
select public.customer_cancel_errand(pg_temp.eid('cap exact'));
select public.customer_cancel_errand(pg_temp.eid('cap paid seller'));
select is((pg_temp.errand('cap exact')).status, 'cancelled', 'the first errand is cancelled');
select throws_like($$select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 30100, 'Plaza', 'cap after cancel')$$,
  '%up to ₱300 %', 'cap_ignores_cancelled_errands');

-- 4. The cap follows the settings ----------------------------------------------------------
reset role;
select public.admin_set_customer_trust_settings('00000000-0000-4000-8000-0000000012a1', 50050, 3, 2);
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000012c1');
select lives_ok($$select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 50050, 'Plaza', 'cap raised')$$,
  'cap_follows_settings_change: a budget under the new cap is allowed');
select is((pg_temp.errand('cap raised')).goods_cap_centavos, 50050::bigint,
  'cap_follows_settings_change: the new cap is recorded');
select throws_ok($$select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 50051, 'Plaza', 'cap raised over')$$,
  'New customers can order up to ₱500.50 of items with cash on delivery until 3 errands are delivered. Choose ''I''ll pay the store myself'' to order more.',
  'cap_follows_settings_change: the message shows the new amount and count');
reset role;
select public.admin_set_customer_trust_settings('00000000-0000-4000-8000-0000000012a1', 150000, 1, 2);
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000012c1');
select throws_ok($$select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 150001, 'Plaza', 'cap one')$$,
  'New customers can order up to ₱1,500 of items with cash on delivery until 1 errand is delivered. Choose ''I''ll pay the store myself'' to order more.',
  'cap_follows_settings_change: thousands and a count of one read naturally');
select public.customer_cancel_errand(pg_temp.eid('cap raised'));
reset role;
select public.admin_set_customer_trust_settings('00000000-0000-4000-8000-0000000012a1', 30000, 2, 2);

-- 5. Two delivered errands lift the cap ---------------------------------------------------
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000012d1');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select public.rider_update_declared_cash(150000);
select pg_temp.confirm('00000000-0000-4000-8000-0000000012c1', 'cap delivered 1', 10000);
select is((pg_temp.finish_errand('cap delivered 1')).status, 'delivered', 'the first errand is delivered');
select pg_temp.act_as('00000000-0000-4000-8000-0000000012c1');
select throws_like($$select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 30100, 'Plaza', 'cap after one')$$,
  '%up to ₱300 %', 'one delivered errand does not lift the cap');
select pg_temp.confirm('00000000-0000-4000-8000-0000000012c1', 'cap delivered 2', 10000);
select is((pg_temp.finish_errand('cap delivered 2')).status, 'delivered', 'the second errand is delivered');
select pg_temp.act_as('00000000-0000-4000-8000-0000000012c1');
select lives_ok($$select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 100000, 'Plaza', 'cap lifted')$$,
  'cap_lifted_after_two_delivered: a ₱1,000 COD Pabili is allowed');
select is((pg_temp.errand('cap lifted')).goods_cap_centavos, null::bigint,
  'cap_lifted_after_two_delivered: no cap recorded');
select lives_ok($$select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 10000, 'Plaza', 'cap lifted 2')$$,
  'one_open_cod_while_new: an established customer can have two COD Pabili open');
select throws_ok($$select pg_temp.create_errand('bogo-city', 'pabili', 'customer_prefund_rider', 100000, 'Plaza', 'prefund established')$$,
  'This payment option isn''t available yet.', 'prefund_refused_for_established_customer: 2 delivered is not enough');
select public.customer_cancel_errand(pg_temp.eid('cap lifted'));
select public.customer_cancel_errand(pg_temp.eid('cap lifted 2'));
reset role;
select public.admin_set_customer_trust_settings('00000000-0000-4000-8000-0000000012a1', 30000, 3, 2);
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000012c1');
select throws_like($$select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 30100, 'Plaza', 'cap back')$$,
  '%until 3 errands are delivered%', 'cap_follows_settings_change: raising the count caps the customer again');
reset role;
select public.admin_set_customer_trust_settings('00000000-0000-4000-8000-0000000012a1', 30000, 2, 2);

-- 6. create_errand_v2 applies the same gate -------------------------------------------------
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000012c3');
create temp table q_over as select * from public.quote_delivery('bogo-city', 'pabili', 124.0, 11.059, 124.0, 11.05, 30100);
create temp table q_ok as select * from public.quote_delivery('bogo-city', 'pabili', 124.0, 11.059, 124.0, 11.05, 30000);
select throws_like($$select public.create_errand_v2((select id from q_over), 'rider_fronts_cod', 30100, 'Plaza', 'v2 over')$$,
  '%up to ₱300 %', 'cap_refuses_over_cap_cod_pabili: create_errand_v2 refuses it too');
select is((select used_at from public.delivery_quotes where id = (select id from q_over)), null::timestamptz,
  'a refused order leaves its quote unused');
select lives_ok($$select public.create_errand_v2((select id from q_ok), 'rider_fronts_cod', 30000, 'Plaza', 'v2 exact')$$,
  'cap_allows_exact_cap: create_errand_v2');
select is((pg_temp.errand('v2 exact')).goods_cap_centavos, 30000::bigint, 'cap_records_goods_cap_on_errand: create_errand_v2');
create temp table q_prefund as select * from public.quote_delivery('bogo-city', 'pabili', 124.0, 11.059, 124.0, 11.05, 20000);
select throws_ok($$select public.create_errand_v2((select id from q_prefund), 'customer_prefund_rider', 20000, 'Plaza', 'v2 prefund')$$,
  'This payment option isn''t available yet.', 'prefund_refused_v2: create_errand_v2 refuses customer_prefund_rider');
select is((select used_at from public.delivery_quotes where id = (select id from q_prefund)), null::timestamptz,
  'prefund_refused_v2: the quote stays unused');

-- 6b. One open COD Pabili while new (20251231090000) — c3 still has 'v2 exact' open --------------
create temp table q_second as select * from public.quote_delivery('bogo-city', 'pabili', 124.0, 11.059, 124.0, 11.05, 10000);
select throws_ok($$select public.create_errand_v2((select id from q_second), 'rider_fronts_cod', 10000, 'Plaza', 'v2 second cod')$$,
  'New customers can have one cash on delivery order at a time until 2 errands are delivered. Wait for your current order, or choose ''I''ll pay the store myself''.',
  'one_open_cod_while_new: a second COD Pabili is refused while the first is open');
select is((select used_at from public.delivery_quotes where id = (select id from q_second)), null::timestamptz,
  'one_open_cod_while_new: the refused order leaves its quote unused');
select throws_like($$select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 10000, 'Plaza', 'legacy second cod')$$,
  '%one cash on delivery order at a time%', 'one_open_cod_while_new: create_errand refuses it too');
create temp table q_seller as select * from public.quote_delivery('bogo-city', 'pabili', 124.0, 11.059, 124.0, 11.05, 10000);
select lives_ok($$select public.create_errand_v2((select id from q_seller), 'customer_paid_seller', 10000, 'Plaza', 'v2 seller while open')$$,
  'one_open_cod_while_new: a pay-the-store Pabili is not limited');
select lives_ok($$select pg_temp.create_errand('bogo-city', 'padeliver', 'customer_paid_seller', 0, 'Plaza', 'v2 padeliver while open')$$,
  'one_open_cod_while_new: a Padeliver is not limited');
select public.customer_cancel_errand(pg_temp.eid('v2 exact'));
create temp table q_after as select * from public.quote_delivery('bogo-city', 'pabili', 124.0, 11.059, 124.0, 11.05, 10000);
select lives_ok($$select public.create_errand_v2((select id from q_after), 'rider_fronts_cod', 10000, 'Plaza', 'v2 cod after cancel')$$,
  'one_open_cod_while_new: allowed again once the open one is cancelled');
select public.customer_cancel_errand(pg_temp.eid('v2 seller while open'));
select public.customer_cancel_errand(pg_temp.eid('v2 padeliver while open'));
select public.customer_cancel_errand(pg_temp.eid('v2 cod after cancel'));

-- 7. Suspension ---------------------------------------------------------------------------------
select pg_temp.confirm('00000000-0000-4000-8000-0000000012c2', 'suspended mid-errand', 10000);
reset role;
select public.admin_set_customer_status('00000000-0000-4000-8000-0000000012a1', '00000000-0000-4000-8000-0000000012c2',
  'suspended', 'Fake orders reported by riders');
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000012c2');
select throws_ok($$select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 10000, 'Plaza', 'suspended cod')$$,
  'Your account is on hold. Contact Norte support.', 'suspended_customer_cannot_create: COD Pabili');
select throws_ok($$select pg_temp.create_errand('bogo-city', 'pabili', 'customer_paid_seller', 10000, 'Plaza', 'suspended paid')$$,
  'Your account is on hold. Contact Norte support.', 'suspended_customer_cannot_create: Pabili paid to the store');
select throws_ok($$select pg_temp.create_errand('bogo-city', 'padeliver', 'customer_paid_seller', 0, 'Plaza', 'suspended padeliver')$$,
  'Your account is on hold. Contact Norte support.', 'suspended_customer_cannot_create: Padeliver');
create temp table q_susp as select * from public.quote_delivery('bogo-city', 'padeliver', 124.0, 11.059, 124.0, 11.05, null);
select throws_ok($$select public.create_errand_v2((select id from q_susp), 'customer_paid_seller', 0, 'Plaza', 'suspended v2')$$,
  'Your account is on hold. Contact Norte support.', 'suspended_customer_cannot_create: create_errand_v2');
select is((pg_temp.finish_errand('suspended mid-errand')).status, 'delivered',
  'suspended_customer_errand_still_settles: the confirmed errand is delivered');
reset role;
select is((select count(*)::int from public.errand_settlements where errand_id = pg_temp.eid('suspended mid-errand')), 1,
  'suspended_customer_errand_still_settles: and settled');
select public.admin_set_customer_status('00000000-0000-4000-8000-0000000012a1', '00000000-0000-4000-8000-0000000012c2',
  'active', null);
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000012c2');
select lives_ok($$select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 10000, 'Plaza', 'reinstated')$$,
  'a reinstated customer can order again');
reset role;

select * from finish();
rollback;
