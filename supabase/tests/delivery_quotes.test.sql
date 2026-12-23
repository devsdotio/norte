-- F3.3 / ADR-025, ADR-026 — delivery quotes — run with: pnpm test:db
-- Rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

-- Fixtures: a9 admin, c7/c8 customers, r7 rider near the store, r8 rider far away,
-- r9 rider whose position is stale --------------------------------------------
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at) values
  ('00000000-0000-4000-8000-00000000a0a9', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000051', now()),
  ('00000000-0000-4000-8000-00000000c0c7', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000052', now()),
  ('00000000-0000-4000-8000-00000000c0c8', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000053', now()),
  ('00000000-0000-4000-8000-00000000d0d7', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000054', now()),
  ('00000000-0000-4000-8000-00000000d0d8', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000055', now()),
  ('00000000-0000-4000-8000-00000000d0d9', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000056', now());
update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-00000000a0a9';
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values
  ('00000000-0000-4000-8000-00000000d0d7', 2, 'approved'),
  ('00000000-0000-4000-8000-00000000d0d8', 2, 'approved'),
  ('00000000-0000-4000-8000-00000000d0d9', 2, 'approved');
-- Fixture (ADR-028, 20251204170000): test riders get ₱1,000 of commission credit to go online and accept.
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason)
select rp.profile_id, 'adjustment', 100000, rp.profile_id, 'test fixture credit'
from public.rider_profiles as rp
where rp.profile_id::text like '00000000-0000-4000-8000-%'
  and not exists (select 1 from public.rider_credit_ledger as l where l.rider_id = rp.profile_id);
-- Data already on this database must not show up (rolled back).
update public.rider_presence set online = false;
update public.rider_presence as pr set
  online = true,
  zone_id = (select id from public.service_zones where slug = 'bogo-city'),
  declared_cash_centavos = 150000,
  last_location = extensions.ST_SetSRID(extensions.ST_MakePoint(v.lng, v.lat), 4326)::extensions.geography,
  last_location_at = now() - v.age
from (values
  ('00000000-0000-4000-8000-00000000d0d7'::uuid, 124.0, 11.051, interval '0'),
  ('00000000-0000-4000-8000-00000000d0d8'::uuid, 124.0, 11.08, interval '0'),
  ('00000000-0000-4000-8000-00000000d0d9'::uuid, 124.0, 11.052, interval '20 minutes')
) as v(rider, lng, lat, age)
where pr.rider_id = v.rider;

create function pg_temp.act_as(p_id text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.act_as(text) to public;
create function pg_temp.bogo() returns uuid language sql as
  $$select id from public.service_zones where slug = 'bogo-city'$$;
grant execute on function pg_temp.bogo() to public;
-- F7.5: a change needs a reason, the current version and the zone name. A fare equal to the one in
-- force is refused; here that only means the fare wanted is already set (fresh database), so it is skipped.
create function pg_temp.set_fare(p_config jsonb) returns void language plpgsql as $$
begin
  perform public.admin_set_zone_fare('00000000-0000-4000-8000-00000000a0a9', pg_temp.bogo(), p_config, 'test fare setup',
      (select c.id from public.zone_fare_config as c where c.zone_id = pg_temp.bogo() order by c.created_at desc, c.id desc limit 1),
      (select z.name from public.service_zones as z where z.id = pg_temp.bogo()));
exception when sqlstate 'P0001' then
  if sqlerrm <> 'This is the same as the current fare.' then raise; end if;
end $$;
-- Start from a known flat ₱55 fare: ops may have changed the live one on a hosted
-- project (rolled back).
select pg_temp.set_fare('{"pricing_model":"flat","base_fee_centavos":5500,"no_store_fee_centavos":5500}');
-- Store and drop-off about 1 km apart inside Bogo.
create function pg_temp.quote(p_kind text default 'pabili', p_store boolean default true)
returns public.delivery_quotes language sql as $$
  select public.quote_delivery('bogo-city', p_kind, 124.0, 11.059,
    case when p_store then 124.0 end, case when p_store then 11.05 end)
$$;
grant execute on function pg_temp.quote(text, boolean) to public;

-- 1. Measuring and pricing -------------------------------------------------------
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-00000000c0c7');
create temp table q1 as select * from pg_temp.quote();
select is(
  (select distance_meters from q1),
  ceil(extensions.ST_Distance(
    extensions.ST_SetSRID(extensions.ST_MakePoint(124.0, 11.05), 4326)::extensions.geography,
    extensions.ST_SetSRID(extensions.ST_MakePoint(124.0, 11.059), 4326)::extensions.geography) * 1.3)::integer,
  'distance = straight line × the zone road factor (1.3), rounded up');
select ok((select distance_meters between 1250 and 1350 from q1), 'about 1.3 km for pins 1 km apart');
select is((select fee_centavos from q1), 5500::bigint, 'the zone''s flat ₱55 fare prices it at ₱55');
select is((select distance_source || '/' || fare_basis from q1), 'estimate/store_to_dropoff', 'marked as an estimate, store → drop-off');
select ok((select expires_at between now() + interval '9 minutes' and now() + interval '11 minutes' from q1), 'valid for 10 minutes');

create temp table q_any as select * from pg_temp.quote('pabili', false);
select is(
  (select fee_centavos || '/' || coalesce(distance_meters::text, 'none') || '/' || distance_source from q_any),
  '5500/none/none', 'Pabili with any nearby store pays the no-store fee');

select throws_like($$select public.quote_delivery('bogo-city', 'pabili', 125.5, 11.05)$$, '%outside Bogo City%', 'a drop-off outside the zone is refused');
select throws_like($$select public.quote_delivery('bogo-city', 'pabili', 124.0, 11.05, 125.5, 11.05)$$, '%pickup is outside%', 'a pickup outside the zone is refused');
select throws_like($$select public.quote_delivery('bogo-city', 'padeliver', 124.0, 11.05)$$, '%Pin the pickup%', 'Padeliver needs a pickup pin');
select throws_like($$select public.quote_delivery('bogo-city', 'pabili', 124.0, null)$$, '%both coordinates%', 'half a pin is refused');
select throws_like($$select public.quote_delivery('nowhere', 'pabili', 124.0, 11.05)$$, '%zone not found%', 'an unknown zone is refused');

reset role;
select pg_temp.set_fare('{"pricing_model":"per_km","base_fee_centavos":5500,"included_meters":0,"per_km_centavos":1000,"rounding_step_centavos":100,"no_store_fee_centavos":6000}');
set local role authenticated;
create temp table q2 as select * from pg_temp.quote();
reset role; -- the pricing rule is internal; compute the expected fee as the owner
select is(
  (select fee_centavos from q2),
  (select public.fare_for_config(public.zone_current_fare(pg_temp.bogo()), q2.distance_meters) from q2),
  'quotes are priced with the zone''s current fare');
set local role authenticated;
select ok((select fee_centavos > 5500 from q2), 'per-km pricing charges for the distance');

reset role;
select pg_temp.set_fare('{"pricing_model":"per_km","base_fee_centavos":5500,"per_km_centavos":1000,"no_store_fee_centavos":5500,"max_distance_meters":1000}');
set local role authenticated;
select throws_like($$select pg_temp.quote()$$, '%farther than we deliver%', 'beyond the longest delivery no quote is given');
reset role;
select pg_temp.set_fare('{"pricing_model":"flat","base_fee_centavos":5500,"no_store_fee_centavos":5500}');
set local role authenticated;

-- 2. The errand takes the quote's fee ----------------------------------------------
select pg_temp.act_as('00000000-0000-4000-8000-00000000c0c7');
create temp table q3 as select * from pg_temp.quote();
reset role;
select pg_temp.set_fare('{"pricing_model":"flat","base_fee_centavos":9900,"no_store_fee_centavos":9900}');
set local role authenticated;
create temp table e3 as
  select * from public.create_errand_v2((select id from q3), 'rider_fronts_cod', 10000, 'Plaza', 'buy rice');
select is((select delivery_fee_centavos from e3), 5500::bigint, 'the errand keeps the quoted fee even after ops changed the fare');
select ok((select pickup_location is not null and dropoff_location is not null from e3), 'the errand stores the pins');
select is((select distance_meters from e3), (select distance_meters from q3), 'the errand stores the distance');
select is((select fare_config_id from e3), (select fare_config_id from q3), 'the errand records the fare version');
select ok((select used_at is not null from public.delivery_quotes where id = (select id from q3)), 'the quote is used up');
select throws_like(
  $$select public.create_errand_v2((select id from q3), 'rider_fronts_cod', 10000, 'Plaza', 'again')$$,
  '%already used%', 'a quote cannot be used twice');

create temp table q4 as select * from pg_temp.quote();
reset role;
update public.delivery_quotes set expires_at = now() - interval '1 second' where id = (select id from q4);
set local role authenticated;
select throws_like(
  $$select public.create_errand_v2((select id from q4), 'rider_fronts_cod', 10000, 'Plaza', 'late')$$,
  '%expired%', 'an expired quote is refused');

create temp table q5 as select * from pg_temp.quote();
grant select on q5 to public;
select pg_temp.act_as('00000000-0000-4000-8000-00000000c0c8');
select throws_like(
  $$select public.create_errand_v2((select id from q5), 'rider_fronts_cod', 10000, 'Plaza', 'not mine')$$,
  '%not found%', 'another customer''s quote cannot be used');
select is((select count(*)::int from public.delivery_quotes where customer_id = '00000000-0000-4000-8000-00000000c0c7'), 0, 'customers cannot see each other''s quotes');
select pg_temp.act_as('00000000-0000-4000-8000-00000000c0c7');
select throws_like(
  $$select public.create_errand_v2((select id from q5), 'rider_fronts_cod', 0, 'Plaza', 'no budget')$$,
  '%estimated goods%', 'Pabili still needs a budget');
create temp table q6 as select * from public.quote_delivery('bogo-city', 'padeliver', 124.0, 11.059, 124.0, 11.05);
select throws_like(
  $$select public.create_errand_v2((select id from q6), 'rider_fronts_cod', 0, 'Plaza')$$,
  '%customer_paid_seller%', 'Padeliver must be paid to the seller');

-- 3. Rider basis: each rider's own fee, locked when picked -------------------------
reset role;
select pg_temp.set_fare('{"pricing_model":"per_km","base_fee_centavos":5000,"included_meters":0,"per_km_centavos":1000,"rounding_step_centavos":100,"no_store_fee_centavos":5000,"distance_basis":"rider_store_dropoff"}');
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-00000000c0c8');
create temp table q7 as select * from pg_temp.quote();
select is((select fare_basis from q7), 'rider_store_dropoff', 'the quote follows the zone''s rider basis');
create temp table e7 as
  select * from public.create_errand_v2((select id from q7), 'rider_fronts_cod', 10000, 'Plaza', 'rider basis');
create temp table rq as select * from public.quote_rider_fees((select id from e7));
select is(
  (select array_agg(rider_id order by rider_id) from rq),
  array['00000000-0000-4000-8000-00000000d0d7', '00000000-0000-4000-8000-00000000d0d8']::uuid[],
  'every eligible rider with a fresh position gets a fee (stale positions are left out)');
select ok(
  (select f.fee_centavos > n.fee_centavos from rq as f, rq as n
   where f.rider_id = '00000000-0000-4000-8000-00000000d0d8' and n.rider_id = '00000000-0000-4000-8000-00000000d0d7'),
  'a rider farther from the store costs more');
select ok(
  (select bool_and(distance_meters = (select distance_meters from e7) + rider_leg_meters) from rq),
  'each fee covers the rider leg plus store → drop-off');
select throws_ok(
  $$select public.customer_select_rider((select id from e7), '00000000-0000-4000-8000-00000000d0d7')$$,
  '42501', null, 'the old pick cannot skip the rider fee');
select is(
  (select status from public.customer_select_rider_v2(
     (select id from e7), (select id from rq where rider_id = '00000000-0000-4000-8000-00000000d0d7'))),
  'awaiting_confirm', 'picking from the fee list works');
select is(
  (select delivery_fee_centavos from public.errands where id = (select id from e7)),
  (select fee_centavos from rq where rider_id = '00000000-0000-4000-8000-00000000d0d7'),
  'the picked rider''s fee is locked on the errand');

select pg_temp.act_as('00000000-0000-4000-8000-00000000d0d7');
select public.rider_decline_errand((select id from e7));
select pg_temp.act_as('00000000-0000-4000-8000-00000000c0c8');
select is((select rider_quote_id from public.errands where id = (select id from e7)), null, 'a decline forgets the rider''s fee');
select is(
  (select delivery_fee_centavos from public.errands where id = (select id from e7)),
  (select fee_centavos from q7), 'after a decline the errand shows the quoted fee again');
select throws_ok(
  $$select public.customer_select_rider((select id from e7), '00000000-0000-4000-8000-00000000d0d7')$$,
  '42501', null, 'after a decline the old pick still cannot skip the fee');
select throws_like(
  $$select public.customer_select_rider_v2((select id from e7), (select id from rq where rider_id = '00000000-0000-4000-8000-00000000d0d7'))$$,
  '%already used%', 'a rider''s fee cannot be reused');
reset role;
update public.errands set rider_fees_quoted_at = now() - interval '1 minute' where id = (select id from e7);
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-00000000c0c8');
create temp table rq2 as select * from public.quote_rider_fees((select id from e7));
select is(
  (select status from public.customer_select_rider_v2(
     (select id from e7), (select id from rq2 where rider_id = '00000000-0000-4000-8000-00000000d0d8'))),
  'awaiting_confirm', 'the customer can pick another rider from a fresh list');
select is(
  (select delivery_fee_centavos from public.errands where id = (select id from e7)),
  (select fee_centavos from rq2 where rider_id = '00000000-0000-4000-8000-00000000d0d8'),
  'the new rider''s fee replaces the old one');
reset role;
update public.errands set confirm_expires_at = now() - interval '1 second' where id = (select id from e7);
select ok(public.expire_stale_rider_confirms() >= 1, 'an unanswered pick expires');
select is(
  (select rider_quote_id is null and delivery_fee_centavos = (select fee_centavos from q7)
   from public.errands where id = (select id from e7)),
  true, 'an expired pick also goes back to the quoted fee');
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-00000000c0c8');
select throws_like($$select public.quote_rider_fees((select id from e7))$$, '%Wait a moment%', 'rider list refreshes are rate-limited per call');
reset role;
update public.errands set rider_fees_quoted_at = now() - interval '1 minute' where id = (select id from e7);
set local role authenticated;
select lives_ok($$select public.quote_rider_fees((select id from e7))$$, 'a later refresh works');

grant select on e3 to public;
select throws_like($$select public.quote_rider_fees((select id from e3))$$, '%not found%', 'another customer''s errand gets no rider fees');
select pg_temp.act_as('00000000-0000-4000-8000-00000000c0c7');
select throws_like($$select public.quote_rider_fees((select id from e3))$$, '%does not depend on the rider%', 'a store-basis errand has no rider fees');

-- 4. Limits and permissions -----------------------------------------------------------
select throws_ok($$insert into public.delivery_quotes (customer_id) values (gen_random_uuid())$$, '42501', null, 'apps cannot write quotes');
select throws_ok($$update public.delivery_quotes set fee_centavos = 1$$, '42501', null, 'apps cannot change quotes');
select throws_ok($$update public.errands set delivery_fee_centavos = 1$$, '42501', null, 'apps cannot change an errand''s fee');
reset role;
select ok(not has_function_privilege('authenticated', f, 'execute'), f || ' is internal')
from unnest(array[
  'public.estimate_road_meters(extensions.geography,extensions.geography,integer)',
  'public.assert_quote_rate(uuid)',
  'public.errands_rider_fee_lock()',
  'public.purge_delivery_quotes()'
]) as f;
select ok(not has_function_privilege('anon', f, 'execute'), f || ' needs sign-in')
from unnest(array[
  'public.quote_delivery(text,text,double precision,double precision,double precision,double precision,bigint)',
  'public.create_errand_v2(uuid,text,bigint,text,text,text,text,text,boolean)',
  'public.quote_rider_fees(uuid)',
  'public.customer_select_rider_v2(uuid,uuid)'
]) as f;

insert into public.delivery_quotes (customer_id, zone_id, kind, dropoff_location, fare_config_id, fare_basis, fee_centavos, expires_at, distance_source)
select '00000000-0000-4000-8000-00000000c0c7', pg_temp.bogo(), 'pabili',
       extensions.ST_SetSRID(extensions.ST_MakePoint(124.0, 11.05), 4326)::extensions.geography,
       (public.zone_current_fare(pg_temp.bogo())).id, 'store_to_dropoff', 5500, now(), 'none'
from generate_series(1, 30);
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-00000000c0c7');
select throws_ok($$select pg_temp.quote()$$, '54000', null, 'at most 30 fee checks an hour');
reset role;
select is(public.purge_delivery_quotes(), 0, 'recent quotes are kept');

select * from finish();
rollback;
