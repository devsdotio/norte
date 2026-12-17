-- F5.2 / F5.3 — the server checks rider positions before storing them (20251220090000): valid coordinates, inside the
-- zone or within 1 km of it (PHASE1_BOGO.riderZoneBufferMeters), and no write within 5 seconds of the last one
-- (PHASE1_BOGO.riderLocationMinWriteSeconds). Run with: pnpm test:db
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

-- f1: rider
create function pg_temp.u(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000040' || p)::uuid
$$;
grant execute on function pg_temp.u(text) to public;
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at)
values (pg_temp.u('f1'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990004001', now());
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values (pg_temp.u('f1'), 2, 'approved');
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason)
values (pg_temp.u('f1'), 'adjustment', 100000, pg_temp.u('f1'), 'test fixture credit');

create function pg_temp.as_(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.as_(text) to public;
create function pg_temp.bogo() returns uuid language sql as
  $$select id from public.service_zones where slug = 'bogo-city'$$;
grant execute on function pg_temp.bogo() to public;
create function pg_temp.pr() returns public.rider_presence language sql security definer as
  $$select * from public.rider_presence where rider_id = pg_temp.u('f1')$$;
grant execute on function pg_temp.pr() to public;
create function pg_temp.at(p_lng double precision, p_lat double precision) returns boolean language sql security definer as
  $$select extensions.ST_DWithin((pg_temp.pr()).last_location,
      extensions.ST_SetSRID(extensions.ST_MakePoint(p_lng, p_lat), 4326)::extensions.geography, 1)$$;
grant execute on function pg_temp.at(double precision, double precision) to public;
-- The last stored position, made older (as if the app last sent it a while ago).
create function pg_temp.aged(p_age interval) returns void language sql security definer as
  $$update public.rider_presence set last_location_at = now() - p_age where rider_id = pg_temp.u('f1')$$;
grant execute on function pg_temp.aged(interval) to public;
-- A point outside the zone, p_meters from its nearest edge (north of the zone).
create function pg_temp.off_edge(p_meters double precision) returns double precision[] language sql security definer as $$
  with far as (
    select extensions.ST_SetSRID(extensions.ST_MakePoint(
      extensions.ST_X(extensions.ST_Centroid(z.boundary::extensions.geometry)),
      extensions.ST_YMax(z.boundary::extensions.geometry) + 0.1), 4326) as p, z.boundary
    from public.service_zones as z where z.slug = 'bogo-city'
  ), edge as (
    select extensions.ST_ClosestPoint(far.boundary::extensions.geometry, far.p) as c, far.p from far
  ), out as (
    select extensions.ST_Project(edge.c::extensions.geography, p_meters,
      extensions.ST_Azimuth(edge.c::extensions.geography, edge.p::extensions.geography))::extensions.geometry as q
    from edge
  )
  select array[extensions.ST_X(out.q), extensions.ST_Y(out.q)] from out
$$;
grant execute on function pg_temp.off_edge(double precision) to public;
create function pg_temp.update_at(p double precision[]) returns public.rider_presence language sql as
  $$select public.rider_update_location(p[1], p[2])$$;
grant execute on function pg_temp.update_at(double precision[]) to public;

select ok(not has_function_privilege('authenticated', 'public.rider_checked_point(uuid, double precision, double precision)', 'execute'),
  'the position check is internal');

set local role authenticated;
select pg_temp.as_('f1');

-- 1. Going online -------------------------------------------------------------------------------------
select throws_like($$select public.rider_set_online(true, pg_temp.bogo(), 125.5, 11.05)$$, '%outside%',
  'going online from far outside the zone is refused');
select ok(coalesce((pg_temp.pr()).online, false) = false, 'and the rider stays offline');
select throws_like($$select public.rider_set_online(true, pg_temp.bogo(), 'NaN'::double precision, 11.05)$$, '%isn''t valid%',
  'going online with a broken position is refused');
select is((select online from public.rider_set_online(true, pg_temp.bogo(), 124.0, 11.05)), true,
  'going online inside the zone works');
select ok(pg_temp.at(124.0, 11.05), 'and stores that position');

-- 2. Too soon: skipped, not an error -----------------------------------------------------------------------
select lives_ok($$select public.rider_update_location(124.01, 11.06)$$, 'an update right after going online does not fail');
select ok(pg_temp.at(124.0, 11.05), 'but within 5 seconds nothing is stored');

-- 3. Bad positions are refused and change nothing ----------------------------------------------------------
select pg_temp.aged(interval '1 minute');
select throws_like($$select public.rider_update_location('NaN'::double precision, 11.05)$$, '%isn''t valid%', 'NaN is refused');
select throws_like($$select public.rider_update_location(124.0, 95.0)$$, '%isn''t valid%', 'a latitude past 90 is refused');
select throws_like($$select public.rider_update_location('Infinity'::double precision, 11.05)$$, '%isn''t valid%',
  'infinity is refused');
select throws_like($$select public.rider_update_location(125.5, 11.05)$$, '%outside Bogo%', 'a point far outside the zone is refused');
select throws_like($$select pg_temp.update_at(pg_temp.off_edge(1500))$$, '%outside%', 'a point 1.5 km past the edge is refused');
select ok(pg_temp.at(124.0, 11.05) and (pg_temp.pr()).last_location_at < now() - interval '50 seconds',
  'refused positions leave the last good one');

-- 4. Good positions are stored ----------------------------------------------------------------------------
select lives_ok($$select pg_temp.update_at(pg_temp.off_edge(500))$$, 'a point 500 m past the edge is accepted (GPS drift, edge roads)');
select pg_temp.aged(interval '1 minute');
select lives_ok($$select public.rider_update_location(124.01, 11.06)$$, 'a point inside the zone is accepted');
select ok(pg_temp.at(124.01, 11.06) and (pg_temp.pr()).last_location_at > now() - interval '5 seconds',
  'and stored with the current time');

-- A zone ops turned off takes no new positions.
reset role;
update public.service_zones set enabled = false where slug = 'bogo-city';
set local role authenticated;
select pg_temp.as_('f1');
select pg_temp.aged(interval '1 minute');
select throws_like($$select public.rider_update_location(124.0, 11.05)$$, '%disabled zone%',
  'a disabled zone takes no new positions');
reset role;
update public.service_zones set enabled = true where slug = 'bogo-city';
set local role authenticated;
select pg_temp.as_('f1');

select public.rider_set_online(false);
select throws_like($$select public.rider_update_location(124.0, 11.05)$$, '%go online%', 'an offline rider shares no location');

select * from finish();
rollback;
