-- F5.2 preview — nearby riders on the customer Home map (20251210090000) — run with: pnpm test:db
-- Rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

-- Fixtures: c1 customer; r1, r2 riders in one cell; r3 rider alone; r4 suspended; r5 stale; r6 far away ----------
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at) values
  ('00000000-0000-4000-8000-000000000ac1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000201', now()),
  ('00000000-0000-4000-8000-000000000ad1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000202', now()),
  ('00000000-0000-4000-8000-000000000ad2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000203', now()),
  ('00000000-0000-4000-8000-000000000ad3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000204', now()),
  ('00000000-0000-4000-8000-000000000ad4', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000205', now()),
  ('00000000-0000-4000-8000-000000000ad5', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000206', now()),
  ('00000000-0000-4000-8000-000000000ad6', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000207', now());
update public.rider_presence set online = false;
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values
  ('00000000-0000-4000-8000-000000000ad1', 2, 'approved'),
  ('00000000-0000-4000-8000-000000000ad2', 2, 'approved'),
  ('00000000-0000-4000-8000-000000000ad3', 2, 'approved'),
  ('00000000-0000-4000-8000-000000000ad4', 2, 'approved'),
  ('00000000-0000-4000-8000-000000000ad5', 2, 'approved'),
  ('00000000-0000-4000-8000-000000000ad6', 2, 'approved');

create function pg_temp.place(p_rider text, p_lng double precision, p_lat double precision, p_age interval default '0'::interval)
returns void language sql security definer as $$
  update public.rider_presence set
    online = true,
    zone_id = (select id from public.service_zones where slug = 'bogo-city'),
    last_location = extensions.ST_SetSRID(extensions.ST_MakePoint(p_lng, p_lat), 4326)::extensions.geography,
    last_location_at = now() - p_age
  where rider_id = p_rider::uuid
$$;
-- r1 + r2 share a cell near the origin; r3 is alone 1 km away; r5's fix is 30 min old; r6 is 20 km away.
select pg_temp.place('00000000-0000-4000-8000-000000000ad1', 124.0050, 11.0520);
select pg_temp.place('00000000-0000-4000-8000-000000000ad2', 124.0051, 11.0521);
select pg_temp.place('00000000-0000-4000-8000-000000000ad3', 124.0140, 11.0520);
select pg_temp.place('00000000-0000-4000-8000-000000000ad4', 124.0050, 11.0520);
select pg_temp.place('00000000-0000-4000-8000-000000000ad5', 124.0050, 11.0520, '30 minutes');
select pg_temp.place('00000000-0000-4000-8000-000000000ad6', 124.2000, 11.0520);
-- Suspending r4 forces them offline (trust lock trigger).
update public.rider_profiles set kyc_status = 'suspended' where profile_id = '00000000-0000-4000-8000-000000000ad4';

create function pg_temp.act_as(p_id text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.act_as(text) to public;

-- 1. Privileges and shape -------------------------------------------------------------------------
select ok(has_function_privilege('authenticated', 'public.nearby_riders_preview(text, double precision, double precision)', 'execute'),
  'signed-in users can ask');
select ok(not has_function_privilege('anon', 'public.nearby_riders_preview(text, double precision, double precision)', 'execute'),
  'signed-out users cannot');
select is(
  (select array_agg(p.parameter_name::text order by p.ordinal_position)
     from information_schema.parameters as p
     join information_schema.routines as r on r.specific_name = p.specific_name
    where r.routine_schema = 'public' and r.routine_name = 'nearby_riders_preview' and p.parameter_mode = 'OUT'),
  array['lng', 'lat', 'riders', 'total'],
  'no rider id, name, tier or cash in the answer');

-- 2. What a customer sees ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-000000000ac1');

select is((select count(*)::int from public.nearby_riders_preview('bogo-city', 124.0050, 11.0520) where lng is not null),
  1, 'one dot: the cell with two riders');
select is((select riders from public.nearby_riders_preview('bogo-city', 124.0050, 11.0520) where lng is not null),
  2, 'that dot counts its two riders');
select is((select max(total) from public.nearby_riders_preview('bogo-city', 124.0050, 11.0520)),
  3, 'total counts the lone rider too, but suspended, stale and far riders are left out');

-- 3. Moving the origin inside one cell changes nothing (no edge probing) ---------------------------
select results_eq(
  $$select lng, lat, riders, total from public.nearby_riders_preview('bogo-city', 124.0040, 11.0512) order by lng$$,
  $$select lng, lat, riders, total from public.nearby_riders_preview('bogo-city', 124.0060, 11.0530) order by lng$$,
  'the same answer anywhere inside a grid cell');

-- 4. Nobody nearby: one row, no position --------------------------------------------------------------
select is((select count(*)::int from public.nearby_riders_preview('bogo-city', 123.9000, 11.0520)), 1,
  'one row when no one is nearby');
select ok((select lng is null and lat is null and total = 0
             from public.nearby_riders_preview('bogo-city', 123.9000, 11.0520)),
  'it carries no position and a zero total');

select throws_ok($$select * from public.nearby_riders_preview('nowhere', 124.0, 11.05)$$,
  'zone not found', 'unknown zone is refused');

reset role;
select * from finish();
rollback;
