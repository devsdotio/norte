-- F5.3 — the customer follows their own rider (20260113090000) — run with: pnpm test:db
-- Rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

-- Fixtures: c1 the errand's customer, c2 another customer, r1 the assigned rider, r2 another rider ---------------
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at) values
  ('00000000-0000-4000-8000-0000000153c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990005301', now()),
  ('00000000-0000-4000-8000-0000000153c2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990005302', now()),
  ('00000000-0000-4000-8000-0000000153b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990005303', now()),
  ('00000000-0000-4000-8000-0000000153b2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990005304', now()),
  ('00000000-0000-4000-8000-0000000153b3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990005305', now());
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values
  ('00000000-0000-4000-8000-0000000153b1', 2, 'approved'),
  ('00000000-0000-4000-8000-0000000153b2', 2, 'approved'),
  ('00000000-0000-4000-8000-0000000153b3', 2, 'approved');
insert into public.rider_presence (rider_id) values
  ('00000000-0000-4000-8000-0000000153b1'),
  ('00000000-0000-4000-8000-0000000153b2'),
  ('00000000-0000-4000-8000-0000000153b3')
on conflict (rider_id) do nothing;

create function pg_temp.place(p_rider text, p_lng double precision, p_lat double precision, p_age interval default '0'::interval)
returns void language sql security definer as $$
  update public.rider_presence set
    online = true,
    zone_id = (select id from public.service_zones where slug = 'bogo-city'),
    last_location = extensions.ST_SetSRID(extensions.ST_MakePoint(p_lng, p_lat), 4326)::extensions.geography,
    last_location_at = now() - p_age
  where rider_id = p_rider::uuid
$$;
select pg_temp.place('00000000-0000-4000-8000-0000000153b1', 124.0050, 11.0520, '20 seconds');
select pg_temp.place('00000000-0000-4000-8000-0000000153b2', 124.0100, 11.0600);
select pg_temp.place('00000000-0000-4000-8000-0000000153b3', 124.0200, 11.0700, '20 seconds');

-- A rider has one active errand at a time (errands_one_active_per_rider_idx), so r1 takes e1 and then e2.
-- e1: c1's Pabili with r1; e2: c1's Padeliver, waiting for a rider (r1, then r3); e3: c2's Pabili with r2; e4: c1's Pabili, no rider yet.
insert into public.errands (id, zone_id, customer_id, rider_id, kind, status, settlement_mode, description, dropoff_landmark)
select v.id::uuid, z.id, v.customer::uuid, v.rider::uuid, v.kind, v.status, v.mode, 'tracking test', 'Plaza'
from public.service_zones as z
cross join (values
  ('00000000-0000-4000-8000-0000000153e1', '00000000-0000-4000-8000-0000000153c1', '00000000-0000-4000-8000-0000000153b1', 'pabili', 'confirmed', 'customer_paid_seller'),
  ('00000000-0000-4000-8000-0000000153e2', '00000000-0000-4000-8000-0000000153c1', null, 'padeliver', 'awaiting_rider', 'customer_paid_seller'),
  ('00000000-0000-4000-8000-0000000153e3', '00000000-0000-4000-8000-0000000153c2', '00000000-0000-4000-8000-0000000153b2', 'pabili', 'in_transit', 'customer_paid_seller'),
  ('00000000-0000-4000-8000-0000000153e4', '00000000-0000-4000-8000-0000000153c1', null, 'pabili', 'awaiting_rider', 'customer_paid_seller')
) as v (id, customer, rider, kind, status, mode)
where z.slug = 'bogo-city';

create function pg_temp.act_as(p_id text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.act_as(text) to public;

-- Moves an errand to a status as the test owner (the RPCs that would move it are tested elsewhere).
create function pg_temp.set_status(p_errand text, p_status text) returns void language sql security definer as $$
  update public.errands set status = p_status where id = p_errand::uuid
$$;
grant execute on function pg_temp.set_status(text, text) to public;
create function pg_temp.assign(p_errand text, p_rider text) returns void language sql security definer as $$
  update public.errands set rider_id = p_rider::uuid where id = p_errand::uuid
$$;
grant execute on function pg_temp.assign(text, text) to public;
-- In a test transaction now() never moves, so "the status changed a while ago" is set by hand.
create function pg_temp.status_since(p_errand text, p_ago interval) returns void language sql security definer as $$
  update public.errands set status_changed_at = now() - p_ago where id = p_errand::uuid
$$;
grant execute on function pg_temp.status_since(text, interval) to public;

create function pg_temp.rows_for(p_errand text) returns integer language sql as $$
  select count(*)::integer from public.customer_rider_position(p_errand::uuid)
$$;
grant execute on function pg_temp.rows_for(text) to public;

-- 1. Privileges and shape -------------------------------------------------------------------------
select ok(has_function_privilege('authenticated', 'public.customer_rider_position(uuid)', 'execute'),
  'signed-in users can ask');
select ok(not has_function_privilege('anon', 'public.customer_rider_position(uuid)', 'execute'),
  'signed-out users cannot');
select is(
  (select array_agg(p.parameter_name::text order by p.ordinal_position)
     from information_schema.parameters as p
     join information_schema.routines as r on r.specific_name = p.specific_name
    where r.routine_schema = 'public' and r.routine_name = 'customer_rider_position' and p.parameter_mode = 'OUT'),
  array['lng', 'lat', 'age_seconds'],
  'no rider id, name, tier or cash in the answer');
select is(
  (select p.prosecdef and p.proconfig @> array['search_path=""']
     from pg_proc as p where p.oid = 'public.customer_rider_position(uuid)'::regprocedure),
  true, 'security definer with an empty search_path');

-- 2. The owner sees their rider while the rider is on the way ---------------------------------------
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000153c1');

-- r1's fix is 20 s old and e1 became confirmed just now: that fix is from before the job.
select is(pg_temp.rows_for('00000000-0000-4000-8000-0000000153e1'), 0,
  'Pabili confirmed with a fix from before the rider took the job: nothing (no rider''s home on the map)');
reset role;
select pg_temp.status_since('00000000-0000-4000-8000-0000000153e1', '1 minute');
set local role authenticated;
select results_eq(
  $$select round(lng::numeric, 4), round(lat::numeric, 4) from public.customer_rider_position('00000000-0000-4000-8000-0000000153e1')$$,
  $$values (124.0050::numeric, 11.0520::numeric)$$,
  'Pabili confirmed (heading to the store), fix taken since: the assigned rider''s position');
select ok(
  (select age_seconds between 19 and 30 from public.customer_rider_position('00000000-0000-4000-8000-0000000153e1')),
  'age_seconds says how old the fix is');

select pg_temp.set_status('00000000-0000-4000-8000-0000000153e1', 'purchasing');
select is(pg_temp.rows_for('00000000-0000-4000-8000-0000000153e1'), 1, 'Pabili purchasing (at the store): shown');
select pg_temp.set_status('00000000-0000-4000-8000-0000000153e1', 'in_transit');
select is(pg_temp.rows_for('00000000-0000-4000-8000-0000000153e1'), 1, 'Pabili in_transit (to the drop-off): shown');

-- 3. Nothing outside the active job ----------------------------------------------------------------
select pg_temp.set_status('00000000-0000-4000-8000-0000000153e1', 'delivered');
select is(pg_temp.rows_for('00000000-0000-4000-8000-0000000153e1'), 0, 'delivered: nothing');
select pg_temp.set_status('00000000-0000-4000-8000-0000000153e1', 'disputed');
select is(pg_temp.rows_for('00000000-0000-4000-8000-0000000153e1'), 0, 'disputed: nothing');
select pg_temp.set_status('00000000-0000-4000-8000-0000000153e1', 'awaiting_confirm');
select is(pg_temp.rows_for('00000000-0000-4000-8000-0000000153e1'), 0, 'awaiting the rider''s confirmation: nothing');
select pg_temp.set_status('00000000-0000-4000-8000-0000000153e1', 'cancelled');
select is(pg_temp.rows_for('00000000-0000-4000-8000-0000000153e1'), 0, 'cancelled: nothing');
select is(pg_temp.rows_for('00000000-0000-4000-8000-0000000153e4'), 0, 'no rider assigned: nothing');
select is(pg_temp.rows_for('00000000-0000-4000-8000-000000015399'), 0, 'an errand that doesn''t exist: nothing, no error');

-- 4. Padeliver: only once the rider heads to the pickup ----------------------------------------------
select is(pg_temp.rows_for('00000000-0000-4000-8000-0000000153e2'), 0, 'Padeliver waiting for a rider: nothing');
select pg_temp.assign('00000000-0000-4000-8000-0000000153e2', '00000000-0000-4000-8000-0000000153b1');
select pg_temp.set_status('00000000-0000-4000-8000-0000000153e2', 'confirmed');
reset role;
select pg_temp.status_since('00000000-0000-4000-8000-0000000153e2', '5 minutes');
set local role authenticated;
select is(pg_temp.rows_for('00000000-0000-4000-8000-0000000153e2'), 0,
  'Padeliver confirmed: the rider hasn''t headed to the pickup yet, nothing');
select pg_temp.set_status('00000000-0000-4000-8000-0000000153e2', 'picking_up');
select is(pg_temp.rows_for('00000000-0000-4000-8000-0000000153e2'), 0,
  'Padeliver picking_up, last fix from before "Head to pickup": nothing');
reset role;
select pg_temp.place('00000000-0000-4000-8000-0000000153b1', 124.0060, 11.0530);
set local role authenticated;
select results_eq(
  $$select round(lng::numeric, 4), round(lat::numeric, 4) from public.customer_rider_position('00000000-0000-4000-8000-0000000153e2')$$,
  $$values (124.0060::numeric, 11.0530::numeric)$$,
  'Padeliver picking_up, a fix since: r1''s position');

-- The rider gives the job back (status awaiting_rider, rider cleared in one update) and r3 takes it.
select pg_temp.set_status('00000000-0000-4000-8000-0000000153e2', 'awaiting_rider');
select pg_temp.assign('00000000-0000-4000-8000-0000000153e2', null);
select is(pg_temp.rows_for('00000000-0000-4000-8000-0000000153e2'), 0, 'given back: nothing, not the old rider');
select pg_temp.assign('00000000-0000-4000-8000-0000000153e2', '00000000-0000-4000-8000-0000000153b3');
select pg_temp.set_status('00000000-0000-4000-8000-0000000153e2', 'in_transit');
select results_eq(
  $$select round(lng::numeric, 4), round(lat::numeric, 4) from public.customer_rider_position('00000000-0000-4000-8000-0000000153e2')$$,
  $$values (124.0200::numeric, 11.0700::numeric)$$,
  'Padeliver in_transit with the new rider: r3''s position, never r1''s');

-- 5. Only the errand's customer ---------------------------------------------------------------------
select is(pg_temp.rows_for('00000000-0000-4000-8000-0000000153e3'), 0, 'another customer''s errand: nothing');
select pg_temp.act_as('00000000-0000-4000-8000-0000000153c2');
select is(pg_temp.rows_for('00000000-0000-4000-8000-0000000153e2'), 0, 'c2 cannot follow c1''s rider');
select is(pg_temp.rows_for('00000000-0000-4000-8000-0000000153e3'), 1, 'c2 follows their own');
select results_eq(
  $$select round(lng::numeric, 4), round(lat::numeric, 4) from public.customer_rider_position('00000000-0000-4000-8000-0000000153e3')$$,
  $$values (124.0100::numeric, 11.0600::numeric)$$,
  'c2 sees their own rider (r2), not c1''s');
-- A rider asking is not the customer, not even about their own job.
select pg_temp.act_as('00000000-0000-4000-8000-0000000153b2');
select is(pg_temp.rows_for('00000000-0000-4000-8000-0000000153e3'), 0, 'the errand''s own rider gets nothing');
select pg_temp.act_as('00000000-0000-4000-8000-0000000153b1');
select is(pg_temp.rows_for('00000000-0000-4000-8000-0000000153e3'), 0, 'another rider gets nothing');

-- 6. Old fixes stay hidden (a position from before the job) ----------------------------------------
reset role;
select pg_temp.place('00000000-0000-4000-8000-0000000153b2', 124.0100, 11.0600, '11 minutes');
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000153c2');
select is(pg_temp.rows_for('00000000-0000-4000-8000-0000000153e3'), 0, 'a fix older than 10 minutes: nothing');
reset role;
select pg_temp.place('00000000-0000-4000-8000-0000000153b2', 124.0100, 11.0600, '9 minutes');
set local role authenticated;
select is(pg_temp.rows_for('00000000-0000-4000-8000-0000000153e3'), 1, 'a 9-minute-old fix still shows (the app says how old)');
reset role;
update public.rider_presence set last_location = null, last_location_at = null
  where rider_id = '00000000-0000-4000-8000-0000000153b2';
set local role authenticated;
select is(pg_temp.rows_for('00000000-0000-4000-8000-0000000153e3'), 0, 'no fix at all: nothing');

-- 7. Signed out --------------------------------------------------------------------------------------
reset role;
set local role anon;
select throws_ok($$select * from public.customer_rider_position('00000000-0000-4000-8000-0000000153e3')$$,
  '42501', null, 'anon is refused');
reset role;
select set_config('request.jwt.claims', '', true);
set local role authenticated;
select throws_ok($$select * from public.customer_rider_position('00000000-0000-4000-8000-0000000153e3')$$,
  '42501', 'not authenticated', 'no user in the token is refused');

reset role;
select * from finish();
rollback;
