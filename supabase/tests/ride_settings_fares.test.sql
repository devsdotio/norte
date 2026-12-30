-- F4.1 / F4.5 Pasakay part 1 — zone ride settings, append-only ride fares, the ride discount
-- (20260120090000_pasakay_ride_settings_fares.sql). Run with: pnpm test:db
-- Fare math parity with @norte/shared is in ride_fares_generated.test.sql (generated).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at) values
  ('00000000-0000-4000-8000-0000000041a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990004101', now()),
  ('00000000-0000-4000-8000-0000000041c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990004102', now()),
  ('00000000-0000-4000-8000-0000000041d1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990004103', now());
update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-0000000041a1';
-- A rider is a profile with a rider_profiles row (ADR-043: one app, both sides).
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values ('00000000-0000-4000-8000-0000000041d1', 2, 'approved');

create function pg_temp.bogo() returns uuid language sql as
  $$select id from public.service_zones where slug = 'bogo-city'$$;
grant execute on function pg_temp.bogo() to public;
create function pg_temp.zname() returns text language sql as
  $$select name from public.service_zones where slug = 'bogo-city'$$;
grant execute on function pg_temp.zname() to public;
create function pg_temp.cur(p_type text) returns uuid language sql as
  $$select id from public.zone_ride_fare_config where zone_id = pg_temp.bogo() and ride_type = p_type
    order by created_at desc, id desc limit 1$$;
create function pg_temp.n(p_type text) returns integer language sql as
  $$select count(*)::int from public.zone_ride_fare_config where zone_id = pg_temp.bogo() and ride_type = p_type$$;
create function pg_temp.act_as(p_id text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.act_as(text) to public;

-- A tricycle fare and a motorcycle fare that validateRideFareConfig accepts.
create function pg_temp.trike(p_base integer default 1500) returns jsonb language sql as
  $$select jsonb_build_object('pricing_model', 'per_km', 'base_fee_centavos', p_base, 'included_meters', 2000,
      'per_km_centavos', 500, 'rounding_step_centavos', 100, 'max_distance_meters', 10000,
      'per_passenger', true, 'special_trip_fee_centavos', 5000, 'source_reference', 'City Ordinance 2026-01, 2026-01-15')$$;
create function pg_temp.moto() returns jsonb language sql as
  $$select jsonb_build_object('pricing_model', 'per_km', 'base_fee_centavos', 5000, 'included_meters', 2000,
      'per_km_centavos', 1000, 'rounding_step_centavos', 100, 'max_distance_meters', 10000,
      'per_passenger', false, 'special_trip_fee_centavos', null, 'source_reference', 'LTFRB MC 2026-001')$$;
create function pg_temp.set_fare(p_type text, p_config jsonb, p_expected uuid,
  p_name text default null, p_note text default 'Fare from the city ordinance')
returns public.zone_ride_fare_config language sql as
  $$select public.admin_set_zone_ride_fare('00000000-0000-4000-8000-0000000041a1', pg_temp.bogo(), p_type, p_config,
      p_note, p_expected, coalesce(p_name, pg_temp.zname()))$$;
create function pg_temp.set_switch(p_type text, p_enabled boolean, p_authorized boolean default false,
  p_permille integer default 120, p_name text default null)
returns public.zone_ride_settings language sql as
  $$select public.admin_set_zone_ride_settings('00000000-0000-4000-8000-0000000041a1', pg_temp.bogo(), p_type,
      p_enabled, p_authorized, p_permille, coalesce(p_name, pg_temp.zname()))$$;

-- 1. Defaults: everything off -------------------------------------------------------------
select is(
  (select array_agg(ride_type || '=' || enabled || '/' || platform_authorized || '/' || commission_permille order by ride_type)
   from public.zone_ride_settings where zone_id = pg_temp.bogo()),
  array['motorcycle=false/false/120', 'tricycle=false/false/120'],
  'every zone starts with both ride types off, not authorised, at 12% commission');
-- A row inserted with only its key takes the defaults (a new zone, a new type).
create temp table probe_zone as
  select gen_random_uuid() as id;
insert into public.service_zones (id, slug, name, municipality_code, boundary)
  select p.id, 'pasakay-probe-' || left(p.id::text, 8), 'Pasakay probe', 'PROBE', z.boundary
  from probe_zone as p, public.service_zones as z where z.slug = 'bogo-city';
select is(
  (select array_agg(ride_type || '=' || enabled || '/' || platform_authorized || '/' || commission_permille order by ride_type)
   from public.zone_ride_settings where zone_id = (select id from probe_zone)),
  null::text[], 'a new zone has no ride rows until ops sets them');
insert into public.zone_ride_settings (zone_id, ride_type) select id, 'tricycle' from probe_zone;
select is(
  (select enabled from public.zone_ride_settings where zone_id = (select id from probe_zone)),
  false, 'a new ride settings row defaults to off');
select is(
  (select ride_discount_permille from public.payment_settings where id),
  200, 'the ride discount defaults to 20%');
select is(
  (select count(*)::int from public.zone_ride_types(pg_temp.bogo())),
  0, 'zone_ride_types lists nothing while every type is off');

-- 2. Switching on needs a fare, and a motorcycle needs authorisation ----------------------
select throws_ok(
  $$select pg_temp.set_switch('tricycle', true)$$,
  'P0001', 'Set the tricycle fare for this zone before switching it on.',
  'a tricycle with no fare row cannot be switched on');
select throws_ok(
  $$select pg_temp.set_switch('motorcycle', true, false)$$,
  'P0001', 'Motorcycle rides need platform authorisation for this zone before they can be switched on.',
  'a motorcycle cannot be switched on without platform authorisation');
select throws_ok(
  $$select pg_temp.set_switch('motorcycle', true, true)$$,
  'P0001', 'Set the motorcycle fare for this zone before switching it on.',
  'an authorised motorcycle still needs a fare row');
select throws_ok(
  $$insert into public.zone_ride_settings (zone_id, ride_type, enabled) select id, 'motorcycle', true from probe_zone$$,
  '23514', null, 'the table itself refuses an enabled, unauthorised motorcycle');
select throws_ok(
  $$select pg_temp.set_switch('tricycle', false, false, 301)$$,
  'P0001', 'Set a commission from 0% to 30%.', 'commission 301 permille is refused');
select throws_ok(
  $$select pg_temp.set_switch('tricycle', false, false, -1)$$,
  'P0001', 'Set a commission from 0% to 30%.', 'a negative commission is refused');
select throws_ok(
  $$update public.zone_ride_settings set commission_permille = 301 where zone_id = pg_temp.bogo() and ride_type = 'tricycle'$$,
  '23514', null, 'the table itself refuses commission 301');
select throws_ok(
  $$select pg_temp.set_switch('tricycle', false, false, 120, 'bogo')$$,
  'P0001', 'Type the zone''s name exactly to confirm.', 'a wrong zone name is refused (settings)');
select throws_ok(
  $$select pg_temp.set_switch('jeepney', false)$$,
  'P0001', 'Choose tricycle or motorcycle.', 'an unknown ride type is refused');
select throws_ok(
  $$select public.admin_set_zone_ride_settings('00000000-0000-4000-8000-0000000041c1', pg_temp.bogo(), 'tricycle',
      false, false, 120, pg_temp.zname())$$,
  '42501', 'admin required', 'a non-admin cannot change ride settings');

-- 3. Ride fares: confirmation, conflicts, shape ------------------------------------------
select throws_ok(
  $$select pg_temp.set_fare('tricycle', pg_temp.trike(), null, lower(pg_temp.zname()))$$,
  'P0001', 'Type the zone''s name exactly to confirm.', 'a wrong zone name is refused (fare)');
select throws_ok(
  $$select pg_temp.set_fare('tricycle', pg_temp.trike(), null, null, 'short')$$,
  'P0001', 'Write why you''re changing the fare (at least 10 characters).', 'a fare needs a reason');
select lives_ok(
  $$select pg_temp.set_fare('tricycle', pg_temp.trike(), null)$$,
  'the first tricycle fare is saved with no expected version');
select is(pg_temp.n('tricycle'), 1, 'the first save adds one version');
select is(
  (select array[source_reference, note, created_by::text, per_passenger::text, special_trip_fee_centavos::text]
   from public.zone_ride_fare_config where id = pg_temp.cur('tricycle')),
  array['City Ordinance 2026-01, 2026-01-15', 'Fare from the city ordinance', '00000000-0000-4000-8000-0000000041a1', 'true', '5000'],
  'the version keeps its source, reason, author and tricycle fields');
create temp table v1 as select pg_temp.cur('tricycle') as id;
-- Review Focus 5: two admins opened the same (empty, then first) version.
select throws_ok(
  $$select pg_temp.set_fare('tricycle', pg_temp.trike(1600), null)$$,
  'P0001', 'The fare changed since you opened it. Reload and review again.',
  'a second "first" save is refused as stale');
select lives_ok(
  $$select pg_temp.set_fare('tricycle', pg_temp.trike(1600), (select id from v1))$$,
  'admin A saves over the version they reviewed');
select is(pg_temp.n('tricycle'), 2, 'admin A adds a version');
create temp table v2 as select pg_temp.cur('tricycle') as id, pg_temp.n('tricycle') as n;
select throws_ok(
  $$select pg_temp.set_fare('tricycle', pg_temp.trike(1700), (select id from v1))$$,
  'P0001', 'The fare changed since you opened it. Reload and review again.',
  'admin B, still on the older version, gets a conflict');
select is(pg_temp.n('tricycle'), (select n from v2), 'the conflict adds no version');
select is(pg_temp.cur('tricycle'), (select id from v2), 'the conflict leaves admin A''s fare in force');
select throws_ok(
  $$select pg_temp.set_fare('tricycle', pg_temp.trike(1600), (select id from v2))$$,
  'P0001', 'This is the same as the current fare.', 'a save that changes nothing is refused');
select throws_ok(
  $$select pg_temp.set_fare('motorcycle', pg_temp.moto() || '{"per_passenger": true}', null)$$,
  'P0001', 'A motorcycle fare is per ride, not per passenger.', 'a per-passenger motorcycle fare is refused');
select throws_ok(
  $$select pg_temp.set_fare('motorcycle', pg_temp.moto() || '{"special_trip_fee_centavos": 5000}', null)$$,
  'P0001', 'A motorcycle has no special trip.', 'a motorcycle special trip is refused');
select throws_ok(
  $$select pg_temp.set_fare('tricycle', pg_temp.trike() || '{"per_passenger": false}', (select id from v2))$$,
  'P0001', 'A tricycle fare is per passenger.', 'a tricycle fare per ride is refused');
select throws_ok(
  $$select pg_temp.set_fare('tricycle', pg_temp.trike() || '{"special_trip_fee_centavos": 1000001}', (select id from v2))$$,
  'P0001', 'Enter a special-trip fee from ₱0 to ₱10,000, or leave it empty.', 'a special-trip fee over ₱10,000 is refused');
select throws_ok(
  $$select pg_temp.set_fare('tricycle', pg_temp.trike() || '{"source_reference": "   "}', (select id from v2))$$,
  'P0001', 'Name the ordinance or circular, in 200 characters or fewer.', 'a fare needs its source');
select throws_like(
  $$select pg_temp.set_fare('tricycle', pg_temp.trike() || '{"pricing_model": "surge"}', (select id from v2))$$,
  '%Choose a pricing model%', 'the distance price is validated like the delivery fare');
select throws_ok(
  $$insert into public.zone_ride_fare_config (zone_id, ride_type, pricing_model, base_fee_centavos, per_passenger, source_reference)
    values (pg_temp.bogo(), 'motorcycle', 'flat', 5000, true, 'LTFRB MC 2026-001')$$,
  '23514', null, 'the table itself refuses a per-passenger motorcycle fare');
select throws_ok(
  $$insert into public.zone_ride_fare_config (zone_id, ride_type, pricing_model, base_fee_centavos, per_passenger,
      special_trip_fee_centavos, source_reference)
    values (pg_temp.bogo(), 'tricycle', 'flat', 1500, true, 1000001, 'City Ordinance')$$,
  '23514', null, 'the table itself caps the special-trip fee at ₱10,000');
select throws_ok(
  $$update public.zone_ride_fare_config set base_fee_centavos = 1 where id = (select id from v1)$$,
  '42501', null, 'ride fare versions cannot be changed');
select throws_ok(
  $$delete from public.zone_ride_fare_config where id = (select id from v1)$$,
  '42501', null, 'ride fare versions cannot be deleted');
select throws_ok(
  $$select public.admin_set_zone_ride_fare('00000000-0000-4000-8000-0000000041c1', pg_temp.bogo(), 'tricycle',
      pg_temp.trike(1800), 'Fare from the city ordinance', (select id from v2), pg_temp.zname())$$,
  '42501', 'admin required', 'a non-admin cannot set a ride fare');

-- 4. Switching on once the rules hold; zone_ride_types lists enabled types -------------------
select is(
  (select enabled from pg_temp.set_switch('tricycle', true, false, 150)),
  true, 'a tricycle with a fare is switched on');
select is(
  (select array[commission_permille::text, updated_by::text] from public.zone_ride_settings
   where zone_id = pg_temp.bogo() and ride_type = 'tricycle'),
  array['150', '00000000-0000-4000-8000-0000000041a1'], 'the switch keeps the commission and who set it');
select lives_ok(
  $$select pg_temp.set_fare('motorcycle', pg_temp.moto(), null)$$, 'a motorcycle fare is saved');
select is(
  (select platform_authorized from pg_temp.set_switch('motorcycle', false, true)),
  true, 'a motorcycle can be authorised while off');
select throws_ok(
  $$select pg_temp.set_switch('motorcycle', true, false)$$,
  'P0001', 'Motorcycle rides need platform authorisation for this zone before they can be switched on.',
  'even with a fare, an unauthorised motorcycle stays off');
select is(
  (select array_agg(ride_type::text || '=' || enabled::text order by ride_type) from public.zone_ride_types(pg_temp.bogo())),
  array['tricycle=true'], 'zone_ride_types returns only the enabled tricycle');
select is(
  (select enabled from pg_temp.set_switch('motorcycle', true, true)),
  true, 'an authorised motorcycle with a fare is switched on');
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000041c1');
select is(
  (select array_agg(ride_type::text order by ride_type) from public.zone_ride_types(pg_temp.bogo())),
  array['motorcycle', 'tricycle'], 'a signed-in customer reads the enabled types');
reset role;
select is(
  (select enabled from pg_temp.set_switch('tricycle', false, false, 150)),
  false, 'a type can be switched off again');
select is(
  (select array_agg(ride_type::text order by ride_type) from public.zone_ride_types(pg_temp.bogo())),
  array['motorcycle'], 'a switched-off type leaves the list');

-- 5. The ride discount -----------------------------------------------------------------------
select lives_ok(
  $$select public.admin_set_ride_discount('00000000-0000-4000-8000-0000000041a1', 0)$$, 'the discount can be 0%');
select lives_ok(
  $$select public.admin_set_ride_discount('00000000-0000-4000-8000-0000000041a1', 1000)$$, 'the discount can be 100%');
select is((select ride_discount_permille from public.payment_settings where id), 1000, 'the discount is stored');
select throws_ok(
  $$select public.admin_set_ride_discount('00000000-0000-4000-8000-0000000041a1', 1001)$$,
  'P0001', 'Set a discount from 0% to 100%.', 'a discount over 100% is refused');
select throws_ok(
  $$select public.admin_set_ride_discount('00000000-0000-4000-8000-0000000041a1', -1)$$,
  'P0001', 'Set a discount from 0% to 100%.', 'a negative discount is refused');
select throws_ok(
  $$update public.payment_settings set ride_discount_permille = 1001 where id$$,
  '23514', null, 'the table itself refuses a discount over 100%');
select throws_ok(
  $$select public.admin_set_ride_discount('00000000-0000-4000-8000-0000000041c1', 200)$$,
  '42501', 'admin required', 'a non-admin cannot set the discount');

-- 6. Customers and riders: no admin RPCs, no table reads ---------------------------------------
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000041c1');
select throws_ok(
  $$select public.admin_set_zone_ride_fare('00000000-0000-4000-8000-0000000041c1', pg_temp.bogo(), 'tricycle',
      '{}'::jsonb, 'Fare from the city ordinance', null, 'x')$$,
  '42501', null, 'a customer cannot call admin_set_zone_ride_fare');
select throws_ok(
  $$select public.admin_set_zone_ride_settings('00000000-0000-4000-8000-0000000041c1', pg_temp.bogo(), 'tricycle',
      true, true, 0, 'x')$$,
  '42501', null, 'a customer cannot call admin_set_zone_ride_settings');
select throws_ok(
  $$select public.admin_set_ride_discount('00000000-0000-4000-8000-0000000041c1', 0)$$,
  '42501', null, 'a customer cannot call admin_set_ride_discount');
select throws_ok($$select * from public.zone_ride_settings$$, '42501', null, 'a customer cannot read zone_ride_settings');
select throws_ok($$select * from public.zone_ride_fare_config$$, '42501', null, 'a customer cannot read zone_ride_fare_config');
select pg_temp.act_as('00000000-0000-4000-8000-0000000041d1');
select throws_ok(
  $$select public.admin_set_zone_ride_fare('00000000-0000-4000-8000-0000000041d1', pg_temp.bogo(), 'tricycle',
      '{}'::jsonb, 'Fare from the city ordinance', null, 'x')$$,
  '42501', null, 'a rider cannot call admin_set_zone_ride_fare');
select throws_ok(
  $$select public.admin_set_zone_ride_settings('00000000-0000-4000-8000-0000000041d1', pg_temp.bogo(), 'tricycle',
      true, true, 0, 'x')$$,
  '42501', null, 'a rider cannot call admin_set_zone_ride_settings');
select throws_ok(
  $$select public.admin_set_ride_discount('00000000-0000-4000-8000-0000000041d1', 0)$$,
  '42501', null, 'a rider cannot call admin_set_ride_discount');
select throws_ok($$select * from public.zone_ride_settings$$, '42501', null, 'a rider cannot read zone_ride_settings');
select throws_ok($$select * from public.zone_ride_fare_config$$, '42501', null, 'a rider cannot read zone_ride_fare_config');
select throws_ok(
  $$select public.ride_commission_for(1000, 120)$$, '42501', null, 'ride_commission_for is internal');
reset role;

-- 7. Commission and a stored fare priced through ride_fare_for --------------------------------
select is(public.ride_commission_for(3605, 120), 433::bigint, 'commission rounds half away from zero');
select is(
  (select array[f.gross_centavos, f.discount_centavos, f.fare_centavos]
   from public.zone_ride_fare_config as c,
        public.ride_fare_for(c, 'tricycle', 3000, 2, 3, 'regular', 1, 200) as f
   where c.id = (select id from v2)),
  array[4200, 420, 3780]::bigint[], 'a stored tricycle fare prices two passengers, one discounted');
select is(
  (select count(*)::int
   from public.zone_ride_fare_config as c,
        public.ride_fare_for(c, 'tricycle', 3000, 4, 3, 'regular', 0, 200) as f
   where c.id = (select id from v2)),
  0, 'over the passenger limit there is no fare row');

select * from finish();
rollback;
