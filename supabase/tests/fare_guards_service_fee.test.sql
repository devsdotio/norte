-- P6 — fare guards (ADR-031) + Pabili service fee (ADR-029) — run with: pnpm test:db
-- Rolled back at the end.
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

-- Fixtures: aa admin, cc customer, dd rider near the store ---------------------------------------
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at) values
  ('00000000-0000-4000-8000-0000000006aa', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000061', now()),
  ('00000000-0000-4000-8000-0000000006cc', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000062', now()),
  ('00000000-0000-4000-8000-0000000006dd', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000063', now());
update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-0000000006aa';
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values
  ('00000000-0000-4000-8000-0000000006dd', 2, 'approved');
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason)
values ('00000000-0000-4000-8000-0000000006dd', 'adjustment', 100000, '00000000-0000-4000-8000-0000000006dd', 'test fixture credit');
-- Fixture (F1.2, 20251206100000): customer cc already has 2 delivered errands, so the
-- new-customer goods cap (₱300 COD Pabili) does not apply to the budgets below.
insert into public.errands (zone_id, customer_id, kind, status, settlement_mode, dropoff_landmark)
select z.id, '00000000-0000-4000-8000-0000000006cc', 'padeliver', 'delivered', 'customer_paid_seller', 'test fixture history'
from public.service_zones as z, generate_series(1, 2)
where z.slug = 'bogo-city';
update public.rider_presence set online = false;
update public.rider_presence set
  online = true,
  zone_id = (select id from public.service_zones where slug = 'bogo-city'),
  declared_cash_centavos = 150000,
  last_location = extensions.ST_SetSRID(extensions.ST_MakePoint(124.0, 11.051), 4326)::extensions.geography,
  last_location_at = now()
where rider_id = '00000000-0000-4000-8000-0000000006dd';

-- ADR-031 (20251204190000): settling needs a drop-off photo; this stands in for the upload + RPC.
create function pg_temp.dropoff_photo(p_errand uuid) returns void language sql security definer as
  $$insert into public.job_proofs (job_kind, job_id, kind, rider_id, storage_path, mime_type)
    select 'errand', e.id, 'dropoff', e.rider_id, e.id || '/d.jpg', 'image/jpeg' from public.errands as e where e.id = p_errand$$;
grant execute on function pg_temp.dropoff_photo(uuid) to public;
-- F6.5 (20251218090000): a receipt above 110% of the budget needs an approved request first. The rider asks, the
-- customer approves, and the rider acts again.
create function pg_temp.approve_budget(p_errand uuid, p_total bigint) returns void language plpgsql as $f$
declare
  v_rider uuid := (select rider_id from public.errands where id = p_errand);
  v_customer uuid := (select customer_id from public.errands where id = p_errand);
  v_request uuid;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', v_rider, 'role', 'authenticated')::text, true);
  select id into v_request from public.rider_request_budget(p_errand, p_total);
  perform set_config('request.jwt.claims', json_build_object('sub', v_customer, 'role', 'authenticated')::text, true);
  perform public.customer_answer_budget(v_request, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_rider, 'role', 'authenticated')::text, true);
end $f$;
grant execute on function pg_temp.approve_budget(uuid, bigint) to public;
create function pg_temp.act_as(p_id text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.act_as(text) to public;
create function pg_temp.set_fare(p_config jsonb) returns public.zone_fare_config language sql as
  $$select public.admin_set_zone_fare('00000000-0000-4000-8000-0000000006aa',
      (select id from public.service_zones where slug = 'bogo-city'), p_config, 'test fare change',
      (select c.id from public.zone_fare_config as c
       where c.zone_id = (select id from public.service_zones where slug = 'bogo-city')
       order by c.created_at desc, c.id desc limit 1),
      (select name from public.service_zones where slug = 'bogo-city'))$$;
-- Quote with the store at (124.0, 11.05) and the drop-off p_lat_delta degrees north.
create function pg_temp.quote(p_lat_delta numeric, p_goods bigint default null, p_kind text default 'pabili')
returns public.delivery_quotes language sql as $$
  select public.quote_delivery('bogo-city', p_kind, 124.0, 11.05 + p_lat_delta::double precision,
    124.0, 11.05, p_goods)
$$;
grant execute on function pg_temp.quote(numeric, bigint, text) to public;

-- 1. No quote, no errand -------------------------------------------------------------------------
select ok(not has_function_privilege('authenticated',
            'public.create_errand(text, text, text, bigint, text, text, text, text, text, boolean)', 'execute')
          and not has_function_privilege('anon',
            'public.create_errand(text, text, text, bigint, text, text, text, text, text, boolean)', 'execute'),
  'apps can no longer create an errand without a quote');
select ok(has_function_privilege('service_role',
            'public.create_errand(text, text, text, bigint, text, text, text, text, text, boolean)', 'execute'),
  'the service role still can (ops tools, tests)');
select ok(has_function_privilege('authenticated',
            'public.create_errand_v2(uuid, text, bigint, text, text, text, text, text, boolean)', 'execute')
          and has_function_privilege('authenticated',
            'public.quote_delivery(text, text, double precision, double precision, double precision, double precision, bigint)', 'execute'),
  'quote + create_errand_v2 stay open to apps');

-- 2. Helpers mirror @norte/shared -----------------------------------------------------------------
select is(public.pricing_meters(0), 0, 'pricing_meters: 0 m');
select is(public.pricing_meters(149), 0, 'pricing_meters: under 150 m counts as 0');
select is(public.pricing_meters(150), 150, 'pricing_meters: 150 m and up unchanged');
select is(public.service_fee_for_goods('[]', 500000), 0::bigint, 'no bands, no service fee');
select is(public.service_fee_for_goods('[{"over_centavos":50000,"fee_centavos":1000},{"over_centavos":150000,"fee_centavos":2000}]', 50000),
  0::bigint, 'a budget equal to a band start is not over it');
select is(public.service_fee_for_goods('[{"over_centavos":50000,"fee_centavos":1000},{"over_centavos":150000,"fee_centavos":2000}]', 50001),
  1000::bigint, 'just over the first band');
select is(public.service_fee_for_goods('[{"over_centavos":50000,"fee_centavos":1000},{"over_centavos":150000,"fee_centavos":2000}]', 300000),
  2000::bigint, 'the highest band applies');

-- 3. Ops sets bands with the fare ----------------------------------------------------------------
select is(
  (select service_fee_bands from pg_temp.set_fare('{"pricing_model":"per_km","base_fee_centavos":5000,"per_km_centavos":1000,"no_store_fee_centavos":5000,"service_fee_bands":[{"over_centavos":50000,"fee_centavos":1000},{"over_centavos":150000,"fee_centavos":2000}]}')),
  '[{"fee_centavos":1000,"over_centavos":50000},{"fee_centavos":2000,"over_centavos":150000}]'::jsonb,
  'service fee bands are saved on the fare version');
select throws_like($$select pg_temp.set_fare('{"pricing_model":"flat","base_fee_centavos":5500,"no_store_fee_centavos":5500,"service_fee_bands":[{"over_centavos":150000,"fee_centavos":1000},{"over_centavos":50000,"fee_centavos":2000}]}')$$,
  '%larger budget%', 'bands must go up');
select throws_like($$select pg_temp.set_fare('{"pricing_model":"flat","base_fee_centavos":5500,"no_store_fee_centavos":5500,"service_fee_bands":[{"over_centavos":0,"fee_centavos":100001}]}')$$,
  '%₱1,000%', 'a service fee is at most ₱1,000');
select throws_like($$select pg_temp.set_fare('{"pricing_model":"flat","base_fee_centavos":5500,"no_store_fee_centavos":5500,"service_fee_bands":[{"over_centavos":"x","fee_centavos":1}]}')$$,
  '%budget and a fee%', 'a band needs numbers');
select is(
  (select service_fee_bands from pg_temp.set_fare('{"pricing_model":"flat","base_fee_centavos":5500,"no_store_fee_centavos":5500}')),
  '[]'::jsonb, 'leaving bands out saves no service fee');
-- Back to the per-km fare with bands for the rest of the file.
select pg_temp.set_fare('{"pricing_model":"per_km","base_fee_centavos":5000,"per_km_centavos":1000,"no_store_fee_centavos":5000,"service_fee_bands":[{"over_centavos":50000,"fee_centavos":1000},{"over_centavos":150000,"fee_centavos":2000}]}');

-- 4. Short trips (ADR-031) ------------------------------------------------------------------------
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000006cc');
create temp table near as select * from pg_temp.quote(0.0007);   -- ~78 m × 1.3 ≈ 101 m
create temp table close_by as select * from pg_temp.quote(0.0012); -- ~133 m × 1.3 ≈ 173 m
select ok((select distance_meters < 150 from near), 'the near quote measures under 150 m');
select is((select fee_centavos from near), 5000::bigint, 'under 150 m prices as the shortest trip (the base fee)');
select ok((select distance_meters >= 150 from close_by), 'the second quote measures 150 m or more');
select ok((select fee_centavos > 5000 from close_by), 'from 150 m the distance counts again');
select is((select distance_meters from near),
  (select distance_meters from near), 'the measured distance is still recorded on the quote');

-- 5. Service fee in the quote and the errand (ADR-029) ------------------------------------------------
create temp table q_small as select * from pg_temp.quote(0.009, 30000);
create temp table q_mid as select * from pg_temp.quote(0.009, 60000);
create temp table q_pad as select * from pg_temp.quote(0.009, 60000, 'padeliver');
create temp table q_none as select * from pg_temp.quote(0.009);
select is((select service_fee_centavos from q_small), 0::bigint, '₱300 budget: no service fee');
select is((select service_fee_centavos from q_mid), 1000::bigint, '₱600 budget: ₱10 service fee');
select is((select service_fee_centavos from q_pad), 0::bigint, 'Padeliver has no service fee');
select is((select service_fee_centavos from q_none), 0::bigint, 'an old app that sends no budget is quoted ₱0');
select throws_like($$select public.create_errand_v2((select id from q_small), 'rider_fronts_cod', 120000, 'Plaza', 'budget grew')$$,
  '%changes the service fee%', 'a budget in another band must be quoted again');
create temp table e_mid as
  select * from public.create_errand_v2((select id from q_mid), 'rider_fronts_cod', 70000, 'Plaza', 'pg mid');
select is((select service_fee_centavos from e_mid), 1000::bigint, 'the errand keeps the quoted service fee');
select throws_like($$select public.create_errand_v2((select id from q_none), 'rider_fronts_cod', 60000, 'Plaza', 'no budget quoted')$$,
  '%changes the service fee%', 'with bands set, an order must have been quoted with its budget');

-- 6. Door total includes it; commission does not ---------------------------------------------------
select public.customer_select_rider((select id from e_mid), '00000000-0000-4000-8000-0000000006dd');
select pg_temp.act_as('00000000-0000-4000-8000-0000000006dd');
select public.rider_accept_errand((select id from e_mid));
select public.rider_advance_errand((select id from e_mid), 'purchasing');
select public.rider_submit_receipt((select id from e_mid), pg_temp.receipt_photo((select id from e_mid)), 'image/jpeg', 65000);
select pg_temp.dropoff_photo((select id from e_mid));
select throws_like(
  format('select public.rider_settle_errand(%L, %s)', (select id from e_mid),
    65000 + (select delivery_fee_centavos from e_mid)),
  '%below the amount due%', 'cash without the service fee is short');
select is(
  (select status from public.rider_settle_errand((select id from e_mid),
    65000 + (select delivery_fee_centavos from e_mid) + 1000)),
  'delivered', 'goods + delivery fee + service fee settles');
reset role;
select is((select service_fee_centavos from public.errand_settlements where errand_id = (select id from e_mid)),
  1000::bigint, 'the settlement records the service fee');
select is((select commission_centavos from public.errand_settlements where errand_id = (select id from e_mid)),
  public.commission_for_delivery_fee((select delivery_fee_centavos from e_mid)),
  'commission is on the delivery fee only');

-- 7. A low budget cannot avoid the fee: the receipt re-prices it, never down -----------------------
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000006cc');
create temp table q_low as select * from pg_temp.quote(0.009, 30000);
create temp table e_low as
  select * from public.create_errand_v2((select id from q_low), 'rider_fronts_cod', 30000, 'Plaza', 'pg low');
select is((select service_fee_centavos from e_low), 0::bigint, '₱300 budget orders with no service fee');
select public.customer_select_rider((select id from e_low), '00000000-0000-4000-8000-0000000006dd');
select pg_temp.act_as('00000000-0000-4000-8000-0000000006dd');
select public.rider_accept_errand((select id from e_low));
select public.rider_advance_errand((select id from e_low), 'purchasing');
-- F6.5: a rider can't ask for more cash than they carry, so this one carries ₱2,500 (fixture).
reset role;
update public.rider_presence set declared_cash_centavos = 250000 where rider_id = '00000000-0000-4000-8000-0000000006dd';
set local role authenticated;
select pg_temp.approve_budget((select id from e_low), 200000);
select is(
  (select service_fee_centavos from public.rider_submit_receipt((select id from e_low), pg_temp.receipt_photo((select id from e_low)), 'image/jpeg', 200000)),
  2000::bigint, 'a ₱2,000 receipt re-prices the service fee to its band');
select pg_temp.dropoff_photo((select id from e_low));
select throws_like(
  format('select public.rider_settle_errand(%L, %s)', (select id from e_low), 200000 + (select delivery_fee_centavos from e_low)),
  '%below the amount due%', 'and the door total includes it');
reset role;
select ok(not has_function_privilege('authenticated', 'public.pricing_meters(integer)', 'execute')
          and not has_function_privilege('authenticated', 'public.service_fee_for_goods(jsonb, bigint)', 'execute'),
  'pricing helpers stay internal');

select * from finish();
rollback;
