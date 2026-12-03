-- F3.3 fare zones — run with: pnpm test:db (or npx supabase test db)
-- Locks in the fare arithmetic (mirror of computeDeliveryFare in
-- @norte/shared), the drop-off barangay lookup, and who may change rates.
-- Rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

-- 1. Arithmetic: ₱55 covers 3 km road, then ₱7/km, round up to ₱5 ------------------
-- Straight metres are road ÷ 1.3, floored (same helper as fares.test.ts).
select is((select total_centavos from public.delivery_fare_centavos(5500, 3000, 700, null)), 5500::bigint, 'no pin: base only');
select is((select total_centavos from public.delivery_fare_centavos(5500, 3000, 700, 769)), 5500::bigint, '1 km: base');
select is((select total_centavos from public.delivery_fare_centavos(5500, 3000, 700, 2307)), 5500::bigint, '3 km: base');
select is((select total_centavos from public.delivery_fare_centavos(5500, 3000, 700, 3846)), 7000::bigint, '5 km: 69 -> 70');
select is((select total_centavos from public.delivery_fare_centavos(5500, 3000, 700, 6153)), 9000::bigint, '8 km: 90');
select is((select total_centavos from public.delivery_fare_centavos(5500, 3000, 700, 9230)), 12000::bigint, '12 km: 118 -> 120');
select is((select road_meters from public.delivery_fare_centavos(5500, 3000, 700, 1000)), 1300, 'road factor 1.3');
select is((select total_centavos from public.delivery_fare_centavos(5500, 3000, 700, 2461)), 6000::bigint, '3.2 km: 56.40 -> 60');

-- 2. Seed: Bogo is one fare zone holding all 29 barangays ------------------------------
select is(
  (select count(*)::int from public.fare_zone_barangays b
   join public.service_zones z on z.id = b.service_zone_id where z.slug = 'bogo-city'),
  29, 'all Bogo barangays mapped');
select isnt((select fare_hub from public.service_zones where slug = 'bogo-city'), null, 'Bogo has a fare hub');

-- Fixtures: an admin and a customer --------------------------------------------------
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at) values
  ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000021', now()),
  ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000022', now());
update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-0000000000f1';

create function pg_temp.act_as(p_id text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.act_as(text) to public;

-- 3. Admin splits off an "Upland" zone and moves Marangog into it ------------------------
select lives_ok($$
  select public.admin_save_fare_zone(
    '00000000-0000-4000-8000-0000000000f1', 'bogo-city', null, 'Upland', 6500, 3000, 800, null::smallint)
$$, 'admin creates a fare zone');
select is(
  public.admin_assign_barangays_to_fare_zone(
    '00000000-0000-4000-8000-0000000000f1',
    (select id from public.fare_zones where name = 'Upland'),
    array['marangog ']),
  1, 'barangay moved (case/space-insensitive)');
select throws_ok($$
  select public.admin_save_fare_zone(
    '00000000-0000-4000-8000-0000000000f2', 'bogo-city', null, 'Sneaky', 0, 0, 0, null::smallint)
$$, '42501', 'admin required', 'non-admin cannot create fare zones');
select throws_ok($$
  select public.admin_save_fare_zone(
    '00000000-0000-4000-8000-0000000000f1', 'bogo-city', null, 'Too much', 100001, 0, 0, null::smallint)
$$, 'P0001', 'Rates are out of range', 'rates are bounded');
select throws_ok($$
  select public.admin_delete_fare_zone(
    '00000000-0000-4000-8000-0000000000f1', (select id from public.fare_zones where name = 'Upland'))
$$, 'P0001', null, 'a zone with barangays cannot be deleted');

-- 4. Customer quotes follow the drop-off barangay -------------------------------------------
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000000f2');

select is((select total_centavos from public.quote_delivery_fee('bogo-city')), 5500::bigint, 'no saved place: default zone base');

select public.save_customer_address('Marangog', 'Near the chapel', 'home', null, null);
select throws_ok(
  $$select public.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 50000, 'Chapel', 'no pin')$$,
  'P0001', 'Pin your drop-off on the map before requesting', 'an errand needs a pinned drop-off');
select is((select fare_zone_name from public.quote_delivery_fee('bogo-city')), 'Upland', 'Marangog prices as Upland');
select is((select total_centavos from public.quote_delivery_fee('bogo-city')), 6500::bigint, 'no pin: Upland base');

-- Pin about 5.5 km (straight) north of the hub -> ~7.15 km road -> 65 + 4.15 km x 8 = 98.20 -> 100
select public.save_customer_address('Marangog', 'Near the chapel', 'home', 124.0047, 11.1012);
select isnt((select location from public.customer_addresses where is_default), null, 'test pin is inside Bogo');
select is((select total_centavos from public.quote_delivery_fee('bogo-city')), 10000::bigint, 'pinned: per-km applies');

select is(
  (public.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 50000, 'Near the chapel', 'rice and eggs')).delivery_fee_centavos,
  10000::bigint, 'errand charges the quoted fee');
select is(
  (select fare_zone_id from public.errands where description = 'rice and eggs'),
  (select id from public.fare_zones where name = 'Upland'), 'errand records its fare zone');

select throws_ok(
  $$select public.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 50000, 'Chapel', 'stale quote', null, null, null, false, 5500)$$,
  'P0001', null, 'a stale quote is refused');
select throws_ok($$select public.save_customer_address('Atlantis', 'Under the sea', 'home', null, null)$$,
  'P0001', 'Choose a barangay from the list', 'unknown barangay refused');
select is((public.save_customer_address('  santo niño ', 'Near the church', 'home', null, null)).barangay,
  'Santo Niño', 'canonical barangay spelling stored');
select throws_ok($$select * from public.fare_quote_for_customer('00000000-0000-4000-8000-0000000000f1', gen_random_uuid())$$,
  '42501', null, 'internal quote helper is not callable by clients');

-- 5. Clients cannot write rates ------------------------------------------------------------------
select throws_ok($$update public.fare_zones set base_fee_centavos = 0$$, '42501', null, 'no client updates');
select throws_ok($$select public.admin_delete_fare_zone('00000000-0000-4000-8000-0000000000f1', gen_random_uuid())$$, '42501', null, 'admin RPCs are service-role only');

-- 6. Service role runs the admin RPCs; last-zone and in-use guards hold -------------------------
reset role;
set local role service_role;
select lives_ok($$
  select public.admin_save_fare_zone(
    '00000000-0000-4000-8000-0000000000f1', 'bogo-city', null, 'Empty', 5500, 3000, 700, null::smallint)
$$, 'service role can call admin RPCs');
select lives_ok($$
  select public.admin_delete_fare_zone('00000000-0000-4000-8000-0000000000f1', (select id from public.fare_zones where name = 'Empty'))
$$, 'an empty, unused zone can be deleted');
reset role;
select public.admin_assign_barangays_to_fare_zone(
  '00000000-0000-4000-8000-0000000000f1', (select id from public.fare_zones where name = 'Bogo City'), array['Marangog']);
select throws_ok($$
  select public.admin_delete_fare_zone('00000000-0000-4000-8000-0000000000f1', (select id from public.fare_zones where name = 'Upland'))
$$, 'P0001', null, 'a zone errands were priced with cannot be deleted');

-- 7. No fare zones at all: the service zone's flat fee -----------------------------------------
update public.errands set fare_zone_id = null where fare_zone_id is not null;
delete from public.fare_zone_barangays;
delete from public.fare_zones;
select is((select total_centavos from public.fare_quote_for_customer('00000000-0000-4000-8000-0000000000f2',
  (select id from public.service_zones where slug = 'bogo-city'))), 5500::bigint, 'no fare zones: flat service-zone fee');

select * from finish();
rollback;
