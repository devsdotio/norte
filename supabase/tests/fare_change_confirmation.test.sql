-- F7.5 — fare change confirmation (20260105090000_fare_change_confirmation.sql) — run with: pnpm test:db
-- admin_set_zone_fare needs a reason, the version the admin reviewed and the zone's name typed exactly,
-- and refuses a change that changes nothing. Spec: docs/superpowers/specs/2026-12-23-fare-change-confirmation-design.md
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at) values
  ('00000000-0000-4000-8000-0000000075a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990007501', now()),
  ('00000000-0000-4000-8000-0000000075c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990007502', now());
update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-0000000075a1';

create function pg_temp.bogo() returns uuid language sql as
  $$select id from public.service_zones where slug = 'bogo-city'$$;
create function pg_temp.zname() returns text language sql as
  $$select name from public.service_zones where slug = 'bogo-city'$$;
-- The zone's newest version, as the admin page reads it.
create function pg_temp.cur() returns uuid language sql as
  $$select id from public.zone_fare_config where zone_id = pg_temp.bogo() order by created_at desc, id desc limit 1$$;
create function pg_temp.n() returns integer language sql as
  $$select count(*)::int from public.zone_fare_config where zone_id = pg_temp.bogo()$$;
-- A change with every confirmation right; each case below spoils one of them.
create function pg_temp.change(p_config jsonb, p_note text, p_expected uuid, p_name text)
returns public.zone_fare_config language sql as
  $$select public.admin_set_zone_fare('00000000-0000-4000-8000-0000000075a1', pg_temp.bogo(), p_config, p_note, p_expected, p_name)$$;

-- 1. A confirmed change ----------------------------------------------------------
-- An odd fare, so it differs from whatever is in force (ops may have changed it on a hosted project).
create temp table v0 as select pg_temp.cur() as id, pg_temp.n() as n;
select lives_ok(
  $$select pg_temp.change('{"pricing_model":"flat","base_fee_centavos":6100,"no_store_fee_centavos":6200}',
      '  Fuel price went up in Bogo  ', (select id from v0), '  ' || pg_temp.zname() || ' ')$$,
  'a change with a reason, the reviewed version and the zone name (spaces trimmed) is saved');
select is(pg_temp.n(), (select n + 1 from v0), 'a confirmed change adds one version');
select is(
  (select delivery_fee_base_centavos from public.service_zones where id = pg_temp.bogo()),
  6100::bigint, 'the zone fee follows the new fare');
select is(
  (select note from public.zone_fare_config where id = pg_temp.cur()),
  'Fuel price went up in Bogo', 'the reason is stored trimmed');
select is(
  (select created_by from public.zone_fare_config where id = pg_temp.cur()),
  '00000000-0000-4000-8000-0000000075a1'::uuid, 'the version records who changed it');

-- 2. Refusals ----------------------------------------------------------------------
create temp table v1 as select pg_temp.cur() as id, pg_temp.n() as n;

select throws_ok(
  $$select public.admin_set_zone_fare('00000000-0000-4000-8000-0000000075c1', pg_temp.bogo(),
      '{"pricing_model":"flat","base_fee_centavos":6300,"no_store_fee_centavos":6300}', null, null, null)$$,
  '42501', null, 'a non-admin is refused before anything else');
select throws_ok(
  $$select pg_temp.change('{"pricing_model":"flat","base_fee_centavos":6300,"no_store_fee_centavos":6300}',
      null, (select id from v1), pg_temp.zname())$$,
  'P0001', 'Write why you''re changing the fare (at least 10 characters).', 'a missing reason is refused');
select throws_ok(
  $$select pg_temp.change('{"pricing_model":"flat","base_fee_centavos":6300,"no_store_fee_centavos":6300}',
      '          ', (select id from v1), pg_temp.zname())$$,
  'P0001', 'Write why you''re changing the fare (at least 10 characters).', 'a reason of only spaces is refused');
select throws_ok(
  $$select pg_temp.change('{"pricing_model":"flat","base_fee_centavos":6300,"no_store_fee_centavos":6300}',
      '   short  ', (select id from v1), pg_temp.zname())$$,
  'P0001', 'Write why you''re changing the fare (at least 10 characters).', 'a reason under 10 characters once trimmed is refused');
select throws_ok(
  $$select pg_temp.change('{"pricing_model":"flat","base_fee_centavos":6300,"no_store_fee_centavos":6300}',
      'Too short', (select id from v1), pg_temp.zname())$$,
  'P0001', 'Write why you''re changing the fare (at least 10 characters).', 'a 9-character reason is refused');
select throws_ok(
  $$select pg_temp.change('{"pricing_model":"flat","base_fee_centavos":6300,"no_store_fee_centavos":6300}',
      repeat('x', 501), (select id from v1), pg_temp.zname())$$,
  'P0001', 'Keep the reason under 500 characters.', 'a 501-character reason is refused');
select throws_ok(
  $$select pg_temp.change('{"pricing_model":"flat","base_fee_centavos":6300,"no_store_fee_centavos":6300}',
      'Fuel price went up again', (select id from v1), upper(pg_temp.zname()))$$,
  'P0001', 'Type the zone''s name exactly to confirm.', 'the zone name in other case is refused');
select throws_ok(
  $$select pg_temp.change('{"pricing_model":"flat","base_fee_centavos":6300,"no_store_fee_centavos":6300}',
      'Fuel price went up again', (select id from v1), left(pg_temp.zname(), -1))$$,
  'P0001', 'Type the zone''s name exactly to confirm.', 'the zone name with a typo is refused');
select throws_ok(
  $$select pg_temp.change('{"pricing_model":"flat","base_fee_centavos":6300,"no_store_fee_centavos":6300}',
      'Fuel price went up again', (select id from v1), null)$$,
  'P0001', 'Type the zone''s name exactly to confirm.', 'a missing zone name is refused');
select throws_ok(
  $$select pg_temp.change('{"pricing_model":"flat","base_fee_centavos":6300,"no_store_fee_centavos":6300}',
      'Fuel price went up again', (select id from v0), pg_temp.zname())$$,
  'P0001', 'The fare changed since you opened it. Reload and review again.', 'an older version than the newest is refused as stale');
select throws_ok(
  $$select pg_temp.change('{"pricing_model":"flat","base_fee_centavos":6300,"no_store_fee_centavos":6300}',
      'Fuel price went up again', null, pg_temp.zname())$$,
  'P0001', 'The fare changed since you opened it. Reload and review again.', 'a missing expected version is refused as stale');
select throws_ok(
  $$select pg_temp.change('{"pricing_model":"flat","base_fee_centavos":6100,"no_store_fee_centavos":6200,"service_fee_bands":[]}',
      'Saving the same fare again', (select id from v1), pg_temp.zname())$$,
  'P0001', 'This is the same as the current fare.', 'a fare equal to the current one is refused');
select throws_ok(
  $$select pg_temp.change('{"pricing_model":"flat","base_fee_centavos":6100.0,"no_store_fee_centavos":6200,"rounding_step_centavos":100,"max_distance_meters":20000}',
      'Saving the same fare again', (select id from v1), pg_temp.zname())$$,
  'P0001', 'This is the same as the current fare.', 'a fare equal once defaults are filled in is refused');
-- Validation still runs: a bad config is refused for what is wrong with it.
select throws_like(
  $$select pg_temp.change('{"pricing_model":"surge","base_fee_centavos":6300,"no_store_fee_centavos":6300}',
      'Fuel price went up again', (select id from v1), pg_temp.zname())$$,
  '%Choose a pricing model%', 'the fare is still validated');
select is(pg_temp.n(), (select n from v1), 'refusals add no version');
select is(pg_temp.cur(), (select id from v1), 'refusals leave the fare in force');
select is(
  (select delivery_fee_base_centavos from public.service_zones where id = pg_temp.bogo()),
  6100::bigint, 'refusals leave the zone fee');

-- 3. The service fee bands are part of the fare -------------------------------------
select lives_ok(
  $$select pg_temp.change('{"pricing_model":"flat","base_fee_centavos":6100,"no_store_fee_centavos":6200,"service_fee_bands":[{"over_centavos":0,"fee_centavos":1000}]}',
      'Pabili service fee from today', (select id from v1), pg_temp.zname())$$,
  'a change to the service fee bands alone is saved');
select is(pg_temp.n(), (select n + 1 from v1), 'the service fee change adds one version');
create temp table v2 as select pg_temp.cur() as id, pg_temp.n() as n;
select throws_ok(
  $$select pg_temp.change('{"pricing_model":"flat","base_fee_centavos":6100,"no_store_fee_centavos":6200,"service_fee_bands":[{"over_centavos":0,"fee_centavos":1000}]}',
      'Saving the same fare again', (select id from v2), pg_temp.zname())$$,
  'P0001', 'This is the same as the current fare.', 'the same fare with the same service fee bands is refused');

-- 4. A double-clicked Save: the second call is stale -------------------------------
select lives_ok(
  $$select pg_temp.change('{"pricing_model":"flat","base_fee_centavos":6500,"no_store_fee_centavos":6500}',
      'Raising the fare after review', (select id from v2), pg_temp.zname())$$,
  'the first Save is saved');
select throws_ok(
  $$select pg_temp.change('{"pricing_model":"flat","base_fee_centavos":6500,"no_store_fee_centavos":6500}',
      'Raising the fare after review', (select id from v2), pg_temp.zname())$$,
  'P0001', 'The fare changed since you opened it. Reload and review again.', 'the second Save with the same version is refused as stale');
select is(pg_temp.n(), (select n + 1 from v2), 'two Saves add exactly one version');

-- Two admins on the same version: the second never overwrites the first.
create temp table v3 as select pg_temp.cur() as id;
select lives_ok(
  $$select pg_temp.change('{"pricing_model":"flat","base_fee_centavos":7000,"no_store_fee_centavos":7000}',
      'First admin raises the fare', (select id from v3), pg_temp.zname())$$,
  'the first admin saves');
select throws_ok(
  $$select pg_temp.change('{"pricing_model":"flat","base_fee_centavos":4000,"no_store_fee_centavos":4000}',
      'Second admin lowers the fare', (select id from v3), pg_temp.zname())$$,
  'P0001', 'The fare changed since you opened it. Reload and review again.', 'the second admin is refused as stale');
select is(
  (select base_fee_centavos from public.zone_fare_config where id = pg_temp.cur()),
  7000::bigint, 'the first admin''s fare stays in force');

-- 5. Signature and grants ----------------------------------------------------------
select hasnt_function('public', 'admin_set_zone_fare', array['uuid', 'uuid', 'jsonb', 'text'],
  'the 4-argument admin_set_zone_fare is gone, so no caller skips the confirmation');
select has_function('public', 'admin_set_zone_fare', array['uuid', 'uuid', 'jsonb', 'text', 'uuid', 'text'],
  'admin_set_zone_fare takes the expected version and the zone name');
select ok(has_function_privilege('service_role', 'public.admin_set_zone_fare(uuid,uuid,jsonb,text,uuid,text)', 'execute'),
  'web-admin (service_role) can set fares');
select ok(not has_function_privilege('anon', 'public.admin_set_zone_fare(uuid,uuid,jsonb,text,uuid,text)', 'execute'),
  'signed-out callers cannot set fares');
select ok(not has_function_privilege('authenticated', 'public.admin_set_zone_fare(uuid,uuid,jsonb,text,uuid,text)', 'execute'),
  'apps cannot set fares');
select ok(not has_function_privilege('public', 'public.admin_set_zone_fare(uuid,uuid,jsonb,text,uuid,text)', 'execute'),
  'public cannot set fares');

select * from finish();
rollback;
