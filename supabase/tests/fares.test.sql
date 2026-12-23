-- F7.5 / ADR-026 — fare rules — run with: pnpm test:db
-- The cases embedded below (between the "cases" dollar quotes) must equal packages/shared/src/domain/fare-cases.json
-- (fares.test.ts checks this), so Postgres and @norte/shared price identically.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at) values
  ('00000000-0000-4000-8000-0000000000e9', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000041', now()),
  ('00000000-0000-4000-8000-0000000000ea', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000042', now());
update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-0000000000e9';

create function pg_temp.act_as(p_id text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.act_as(text) to public;

create function pg_temp.bogo() returns uuid language sql as
  $$select id from public.service_zones where slug = 'bogo-city'$$;
-- Callable by the app role too, so permission tests reach the table, not this helper.
grant execute on function pg_temp.bogo() to public;

-- Ops sets a fare (as the web-admin server action does).
create function pg_temp.set_fare(p_config jsonb) returns public.zone_fare_config language sql as
  $$select public.admin_set_zone_fare('00000000-0000-4000-8000-0000000000e9', pg_temp.bogo(), p_config, 'test fare change',
      (select c.id from public.zone_fare_config as c where c.zone_id = pg_temp.bogo() order by c.created_at desc, c.id desc limit 1),
      (select z.name from public.service_zones as z where z.id = pg_temp.bogo()))$$;

-- 1. Parity with @norte/shared ----------------------------------------------
select is(
  public.fare_for_distance(
    c -> 'config' ->> 'pricingModel',
    (c -> 'config' ->> 'baseFeeCentavos')::bigint,
    (c -> 'config' ->> 'includedMeters')::integer,
    (c -> 'config' ->> 'perKmCentavos')::bigint,
    coalesce((
      select jsonb_agg(jsonb_build_object('up_to_meters', b -> 'upToMeters', 'fee_centavos', b -> 'feeCentavos'))
      from jsonb_array_elements(c -> 'config' -> 'bands') as b
    ), '[]'::jsonb),
    (c -> 'config' ->> 'minFeeCentavos')::bigint,
    (c -> 'config' ->> 'maxFeeCentavos')::bigint,
    (c -> 'config' ->> 'roundingStepCentavos')::bigint,
    (c -> 'config' ->> 'maxDistanceMeters')::integer,
    (c ->> 'meters')::integer
  ),
  (c ->> 'fee')::bigint,
  'parity: ' || (c ->> 'name'))
from jsonb_array_elements($cases$[
  {
    "name": "flat ignores distance",
    "config": { "pricingModel": "flat", "baseFeeCentavos": 5500, "includedMeters": 0, "perKmCentavos": 0, "bands": [], "minFeeCentavos": 0, "maxFeeCentavos": null, "roundingStepCentavos": 100, "maxDistanceMeters": 20000 },
    "meters": 7300,
    "fee": 5500
  },
  {
    "name": "flat at zero metres",
    "config": { "pricingModel": "flat", "baseFeeCentavos": 5500, "includedMeters": 0, "perKmCentavos": 0, "bands": [], "minFeeCentavos": 0, "maxFeeCentavos": null, "roundingStepCentavos": 100, "maxDistanceMeters": 20000 },
    "meters": 0,
    "fee": 5500
  },
  {
    "name": "per km within the included distance",
    "config": { "pricingModel": "per_km", "baseFeeCentavos": 5500, "includedMeters": 2000, "perKmCentavos": 1000, "bands": [], "minFeeCentavos": 0, "maxFeeCentavos": null, "roundingStepCentavos": 500, "maxDistanceMeters": 20000 },
    "meters": 2000,
    "fee": 5500
  },
  {
    "name": "per km charges extra metres and rounds up to 5 pesos",
    "config": { "pricingModel": "per_km", "baseFeeCentavos": 5500, "includedMeters": 2000, "perKmCentavos": 1000, "bands": [], "minFeeCentavos": 0, "maxFeeCentavos": null, "roundingStepCentavos": 500, "maxDistanceMeters": 20000 },
    "meters": 5300,
    "fee": 9000
  },
  {
    "name": "per km one metre over still rounds up",
    "config": { "pricingModel": "per_km", "baseFeeCentavos": 5500, "includedMeters": 2000, "perKmCentavos": 1000, "bands": [], "minFeeCentavos": 0, "maxFeeCentavos": null, "roundingStepCentavos": 500, "maxDistanceMeters": 20000 },
    "meters": 2001,
    "fee": 6000
  },
  {
    "name": "per km from zero with a minimum",
    "config": { "pricingModel": "per_km", "baseFeeCentavos": 4000, "includedMeters": 0, "perKmCentavos": 800, "bands": [], "minFeeCentavos": 5500, "maxFeeCentavos": null, "roundingStepCentavos": 100, "maxDistanceMeters": 20000 },
    "meters": 1000,
    "fee": 5500
  },
  {
    "name": "per km from zero above the minimum",
    "config": { "pricingModel": "per_km", "baseFeeCentavos": 4000, "includedMeters": 0, "perKmCentavos": 800, "bands": [], "minFeeCentavos": 5500, "maxFeeCentavos": null, "roundingStepCentavos": 100, "maxDistanceMeters": 20000 },
    "meters": 5300,
    "fee": 8300
  },
  {
    "name": "per km capped at the maximum",
    "config": { "pricingModel": "per_km", "baseFeeCentavos": 5500, "includedMeters": 2000, "perKmCentavos": 1000, "bands": [], "minFeeCentavos": 0, "maxFeeCentavos": 15000, "roundingStepCentavos": 500, "maxDistanceMeters": 20000 },
    "meters": 19999,
    "fee": 15000
  },
  {
    "name": "per km pro rata to the centavo without rounding",
    "config": { "pricingModel": "per_km", "baseFeeCentavos": 5500, "includedMeters": 0, "perKmCentavos": 1234, "bands": [], "minFeeCentavos": 0, "maxFeeCentavos": null, "roundingStepCentavos": 1, "maxDistanceMeters": 20000 },
    "meters": 1001,
    "fee": 6736
  },
  {
    "name": "beyond the maximum distance gives no fee",
    "config": { "pricingModel": "per_km", "baseFeeCentavos": 5500, "includedMeters": 2000, "perKmCentavos": 1000, "bands": [], "minFeeCentavos": 0, "maxFeeCentavos": null, "roundingStepCentavos": 500, "maxDistanceMeters": 20000 },
    "meters": 20001,
    "fee": null
  },
  {
    "name": "at the maximum distance is still served",
    "config": { "pricingModel": "flat", "baseFeeCentavos": 5500, "includedMeters": 0, "perKmCentavos": 0, "bands": [], "minFeeCentavos": 0, "maxFeeCentavos": null, "roundingStepCentavos": 100, "maxDistanceMeters": 20000 },
    "meters": 20000,
    "fee": 5500
  },
  {
    "name": "bands first band",
    "config": { "pricingModel": "bands", "baseFeeCentavos": 0, "includedMeters": 0, "perKmCentavos": 0, "bands": [{ "upToMeters": 3000, "feeCentavos": 5500 }, { "upToMeters": 6000, "feeCentavos": 8000 }, { "upToMeters": 10000, "feeCentavos": 11000 }], "minFeeCentavos": 0, "maxFeeCentavos": null, "roundingStepCentavos": 100, "maxDistanceMeters": 10000 },
    "meters": 3000,
    "fee": 5500
  },
  {
    "name": "bands upper bound is inclusive, next metre is the next band",
    "config": { "pricingModel": "bands", "baseFeeCentavos": 0, "includedMeters": 0, "perKmCentavos": 0, "bands": [{ "upToMeters": 3000, "feeCentavos": 5500 }, { "upToMeters": 6000, "feeCentavos": 8000 }, { "upToMeters": 10000, "feeCentavos": 11000 }], "minFeeCentavos": 0, "maxFeeCentavos": null, "roundingStepCentavos": 100, "maxDistanceMeters": 10000 },
    "meters": 3001,
    "fee": 8000
  },
  {
    "name": "bands last band",
    "config": { "pricingModel": "bands", "baseFeeCentavos": 0, "includedMeters": 0, "perKmCentavos": 0, "bands": [{ "upToMeters": 3000, "feeCentavos": 5500 }, { "upToMeters": 6000, "feeCentavos": 8000 }, { "upToMeters": 10000, "feeCentavos": 11000 }], "minFeeCentavos": 0, "maxFeeCentavos": null, "roundingStepCentavos": 100, "maxDistanceMeters": 10000 },
    "meters": 9999,
    "fee": 11000
  },
  {
    "name": "bands beyond the maximum distance gives no fee",
    "config": { "pricingModel": "bands", "baseFeeCentavos": 0, "includedMeters": 0, "perKmCentavos": 0, "bands": [{ "upToMeters": 3000, "feeCentavos": 5500 }, { "upToMeters": 6000, "feeCentavos": 8000 }, { "upToMeters": 10000, "feeCentavos": 11000 }], "minFeeCentavos": 0, "maxFeeCentavos": null, "roundingStepCentavos": 100, "maxDistanceMeters": 10000 },
    "meters": 10001,
    "fee": null
  },
  {
    "name": "bands fee rounds up to the step",
    "config": { "pricingModel": "bands", "baseFeeCentavos": 0, "includedMeters": 0, "perKmCentavos": 0, "bands": [{ "upToMeters": 5000, "feeCentavos": 5250 }], "minFeeCentavos": 0, "maxFeeCentavos": null, "roundingStepCentavos": 500, "maxDistanceMeters": 5000 },
    "meters": 100,
    "fee": 5500
  }
]$cases$::jsonb) as c;

select throws_ok(
  $$select public.fare_for_distance('flat', 5500, 0, 0, '[]', 0, null, 100, 20000, -1)$$,
  'P0001', null, 'a negative distance is refused');

-- 2. Seed: nothing changes until ops edits a zone ---------------------------
-- The first version is the seed; ops may have added newer ones on a hosted project.
select is(
  (select pricing_model || ':' || base_fee_centavos || ':' || no_store_fee_centavos || ':' || distance_basis
   from public.zone_fare_config where zone_id = pg_temp.bogo()
   order by created_at, id limit 1),
  'flat:5500:5500:store_to_dropoff', 'every zone starts as its old flat fee');
select is(
  (select count(*)::int from public.service_zones z
   where not exists (select 1 from public.zone_fare_config c where c.zone_id = z.id)),
  0, 'every zone has a fare');

-- 3. Ops changes the fare -----------------------------------------------------
create temp table fares_before as
  select id from public.zone_fare_config where zone_id = pg_temp.bogo();
select lives_ok(
  $$select pg_temp.set_fare('{"pricing_model":"per_km","base_fee_centavos":6000,"included_meters":2000,"per_km_centavos":1000,"rounding_step_centavos":500,"no_store_fee_centavos":6000,"max_fee_centavos":15000}')$$,
  'ops sets a per-km fare');
select is(
  public.fare_for_config(public.zone_current_fare(pg_temp.bogo()), 5300),
  9500::bigint, 'the newest version is in force');
select is(
  (select count(*)::int from public.zone_fare_config c
   where c.zone_id = pg_temp.bogo() and c.id not in (select id from fares_before)),
  1, 'a change adds one version');
select is(
  (select count(*)::int from public.zone_fare_config c
   where c.zone_id = pg_temp.bogo() and c.id in (select id from fares_before)),
  (select count(*)::int from fares_before), 'earlier versions are kept');
select is(
  (select delivery_fee_base_centavos from public.service_zones where id = pg_temp.bogo()),
  6000::bigint, 'the zone base fee follows the new base fee');
select is(
  (select created_by from public.zone_fare_config where zone_id = pg_temp.bogo() order by created_at desc limit 1),
  '00000000-0000-4000-8000-0000000000e9'::uuid, 'the version records who set it');

select lives_ok(
  $$select pg_temp.set_fare('{"pricing_model":"bands","base_fee_centavos":0,"no_store_fee_centavos":5500,"max_distance_meters":6000,"bands":[{"up_to_meters":3000,"fee_centavos":5500},{"up_to_meters":6000,"fee_centavos":8000}]}')$$,
  'ops sets distance bands');
select is(public.fare_for_config(public.zone_current_fare(pg_temp.bogo()), 4000), 8000::bigint, 'bands price by distance');
select is(
  (select delivery_fee_base_centavos from public.service_zones where id = pg_temp.bogo()),
  5500::bigint, 'a bands config never leaves errands at a zero fee (first band)');

select pg_temp.set_fare('{"pricing_model":"flat","base_fee_centavos":5550,"no_store_fee_centavos":5550,"rounding_step_centavos":100}');
select is(
  (select delivery_fee_base_centavos from public.service_zones where id = pg_temp.bogo()),
  5600::bigint, 'the zone fee is rounded like a quote');

select lives_ok(
  $$select pg_temp.set_fare('{"pricing_model":"bands","base_fee_centavos":0,"no_store_fee_centavos":5500,"max_distance_meters":6000,"bands":[{"up_to_meters":3000.0,"fee_centavos":5500},{"up_to_meters":6000,"fee_centavos":8000}]}')$$,
  'whole numbers written as 3000.0 are accepted');
select is(
  (select bands -> 0 -> 'up_to_meters' from public.zone_current_fare(pg_temp.bogo())),
  '3000'::jsonb, 'band numbers are stored as integers');

-- 4. Refused configs ------------------------------------------------------------
select throws_like(
  $$select pg_temp.set_fare('{"pricing_model":"bands","base_fee_centavos":0,"no_store_fee_centavos":5500,"max_distance_meters":8000,"bands":[{"up_to_meters":3000,"fee_centavos":5500}]}')$$,
  '%must reach the maximum distance%', 'bands must reach the maximum distance');
select throws_like(
  $$select pg_temp.set_fare('{"pricing_model":"bands","base_fee_centavos":0,"no_store_fee_centavos":5500,"max_distance_meters":6000,"bands":[{"up_to_meters":3000,"fee_centavos":5500},{"up_to_meters":2000,"fee_centavos":4000},{"up_to_meters":6000,"fee_centavos":8000}]}')$$,
  '%larger distance than the one before%', 'bands must ascend');
select throws_ok(
  $$select pg_temp.set_fare('{"pricing_model":"flat","base_fee_centavos":5500,"no_store_fee_centavos":5500,"bands":[{"up_to_meters":3000,"fee_centavos":5500}]}')$$,
  'P0001', null, 'bands only with the bands model');
select throws_like(
  $$select pg_temp.set_fare('{"pricing_model":"flat","base_fee_centavos":-1,"no_store_fee_centavos":5500}')$$,
  '%whole number from 0 to 1,000,000%', 'a negative fee is refused');
select throws_ok(
  $$select pg_temp.set_fare('{"pricing_model":"flat","base_fee_centavos":5500,"no_store_fee_centavos":5500,"min_fee_centavos":9000,"max_fee_centavos":8000}')$$,
  '23514', null, 'the maximum must be at least the minimum');
select throws_like(
  $$select pg_temp.set_fare('{"pricing_model":"surge","base_fee_centavos":5500,"no_store_fee_centavos":5500}')$$,
  '%Choose a pricing model%', 'an unknown model is refused');
select throws_like(
  $$select pg_temp.set_fare('{"pricing_model":"flat","base_fee_centavos":5500,"no_store_fee_centavos":5500,"distance_basis":"anywhere"}')$$,
  '%Choose how distance is measured%', 'an unknown distance basis is refused');
select throws_like(
  $$select pg_temp.set_fare('{"pricing_model":"bands","base_fee_centavos":0,"no_store_fee_centavos":5500,"max_distance_meters":6000,"bands":[{"up_to_meters":3000,"fee_centavos":5500},{}]}')$$,
  '%needs a distance and a fee%', 'a band with missing fields is refused');
select throws_like(
  $$select pg_temp.set_fare('{"pricing_model":"bands","base_fee_centavos":0,"no_store_fee_centavos":5500,"max_distance_meters":6000,"bands":[5]}')$$,
  '%needs a distance and a fee%', 'a band that is not an object is refused');
select throws_like(
  $$select pg_temp.set_fare('{"pricing_model":"bands","base_fee_centavos":0,"no_store_fee_centavos":5500,"max_distance_meters":6000,"bands":[{"up_to_meters":"abc","fee_centavos":5500}]}')$$,
  '%needs a distance and a fee%', 'a band distance that is text is refused clearly');
select throws_like(
  $$select pg_temp.set_fare('{"base_fee_centavos":5500,"no_store_fee_centavos":5500}')$$,
  '%Choose a pricing model%', 'a missing model is refused clearly');
select throws_like(
  $$select pg_temp.set_fare('{"pricing_model":"flat","no_store_fee_centavos":5500}')$$,
  '%Enter the base fee%', 'a missing base fee is refused clearly');
select throws_like(
  $$select pg_temp.set_fare(null)$$,
  '%as an object%', 'an empty request is refused clearly');
select throws_like(
  $$select pg_temp.set_fare('{"pricing_model":"flat","base_fee_centavos":"55","no_store_fee_centavos":5500}')$$,
  '%whole number%', 'a fee sent as text is refused clearly');
select throws_like(
  $$select public.fare_for_distance('flat', 5500, 0, 0, '[]', 0, null, 0, 20000, 100)$$,
  '%incomplete fare config%', 'the pricing rule refuses a zero rounding step');
select throws_like(
  $$select public.fare_for_config(null::public.zone_fare_config, 100)$$,
  '%no fare is set%', 'the pricing rule refuses a zone with no fare');
select throws_ok(
  $$select public.admin_set_zone_fare('00000000-0000-4000-8000-0000000000ea', pg_temp.bogo(), '{"pricing_model":"flat","base_fee_centavos":1,"no_store_fee_centavos":1}', 'test fare change',
      (select c.id from public.zone_fare_config as c where c.zone_id = pg_temp.bogo() order by c.created_at desc, c.id desc limit 1),
      (select z.name from public.service_zones as z where z.id = pg_temp.bogo()))$$,
  '42501', null, 'only an admin can set a fare');

-- 5. Who can read and write ---------------------------------------------------
select ok(not has_function_privilege('authenticated', f, 'execute'), f || ' is not callable by apps')
from unnest(array[
  'public.admin_set_zone_fare(uuid,uuid,jsonb,text,uuid,text)',
  'public.fare_for_distance(text,bigint,integer,bigint,jsonb,bigint,bigint,bigint,integer,integer)',
  'public.zone_current_fare(uuid)',
  'public.fare_for_config(public.zone_fare_config,integer)',
  'public.zone_fare_config_append_only()'
]) as f;
select ok(
  not has_function_privilege('anon', 'public.admin_set_zone_fare(uuid,uuid,jsonb,text,uuid,text)', 'execute')
  and not has_function_privilege('public', 'public.admin_set_zone_fare(uuid,uuid,jsonb,text,uuid,text)', 'execute'),
  'nobody signed out can set fares');
select ok(has_function_privilege('service_role', 'public.admin_set_zone_fare(uuid,uuid,jsonb,text,uuid,text)', 'execute'),
  'web-admin can set fares');

set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000000ea');
select ok((select count(*) > 0 from public.zone_fare_config), 'signed-in users can read fares of enabled zones');
select throws_ok($$select note from public.zone_fare_config$$, '42501', null, 'apps cannot read ops notes');
select throws_ok($$select created_by from public.zone_fare_config$$, '42501', null, 'apps cannot see which admin set a fare');
select throws_ok(
  $$insert into public.zone_fare_config (zone_id, pricing_model, base_fee_centavos, no_store_fee_centavos) values (pg_temp.bogo(), 'flat', 1, 1)$$,
  '42501', null, 'apps cannot write fares');
select throws_ok(
  $$update public.zone_fare_config set base_fee_centavos = 1$$,
  '42501', null, 'apps cannot change fares');
reset role;
set local role service_role;
select throws_ok(
  $$update public.zone_fare_config set base_fee_centavos = 1$$,
  '42501', null, 'versions are append-only, even for server code');
select throws_ok($$delete from public.zone_fare_config$$, '42501', null, 'server code cannot delete versions');
reset role;
select throws_ok(
  $$update public.zone_fare_config set base_fee_centavos = 1$$,
  '42501', null, 'not even the database owner can rewrite a version');
select throws_ok($$delete from public.zone_fare_config$$, '42501', null, 'not even the database owner can delete a version');
select throws_ok(
  $$delete from public.service_zones where id = pg_temp.bogo()$$,
  '23503', null, 'a zone with fare history cannot be deleted');
set local role anon;
select throws_ok($$select * from public.zone_fare_config$$, '42501', null, 'signed-out users cannot read fares');
reset role;

select * from finish();
rollback;
