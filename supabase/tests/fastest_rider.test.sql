-- Pabili flow v3, PR 5 (20251230090000): Fastest rider offers (F2.8, ADR-027) and the snapped rider position in the
-- picker map (F2.2). Run with: pnpm test:db. Rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();
-- Customers here place several orders: treat them as past the new-customer rules (20251231090000).
update public.payment_settings set new_customer_until_delivered = 0 where id;

-- a1 admin · c1, c2 customers · d1..d6 riders (d6 is ~7.8 km away, outside round 1)
create function pg_temp.u(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000030' || p)::uuid
$$;
grant execute on function pg_temp.u(text) to public;
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at)
select pg_temp.u(x.k), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', x.phone, now()
from (values ('a1', '639990003001'), ('c1', '639990003002'), ('c2', '639990003003'),
             ('d1', '639990003004'), ('d2', '639990003005'), ('d3', '639990003006'),
             ('d4', '639990003007'), ('d5', '639990003008'), ('d6', '639990003009')) as x (k, phone);
update public.profiles set role = 'admin' where id = pg_temp.u('a1');
-- F7.5: a change needs a reason, the current version and the zone name; a fare equal to the one
-- in force is refused, and on a fresh database this setup fare already is it, so that refusal is skipped.
do $fare$ begin
  perform public.admin_set_zone_fare(pg_temp.u('a1'), z.id,
    '{"pricing_model":"flat","base_fee_centavos":5500,"no_store_fee_centavos":5500}', 'test fare setup',
    (select c.id from public.zone_fare_config as c where c.zone_id = z.id order by c.created_at desc, c.id desc limit 1),
    z.name)
  from public.service_zones as z where z.slug = 'bogo-city';
exception when sqlstate 'P0001' then
  if sqlerrm <> 'This is the same as the current fare.' then raise; end if;
end $fare$;
update public.rider_presence set online = false;
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values
  (pg_temp.u('d1'), 2, 'approved'), (pg_temp.u('d2'), 2, 'approved'), (pg_temp.u('d3'), 2, 'approved'),
  (pg_temp.u('d4'), 2, 'approved'), (pg_temp.u('d5'), 2, 'approved'), (pg_temp.u('d6'), 2, 'approved');
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason)
select pg_temp.u(k), 'adjustment', 100000, pg_temp.u(k), 'test fixture credit'
from unnest(array['d1', 'd2', 'd3', 'd4', 'd5', 'd6']) as k;

-- d6 is ~7.8 km north of the pickup pin (11.05); the others are 110..550 m away.
update public.rider_presence set
  online = true,
  zone_id = (select id from public.service_zones where slug = 'bogo-city'),
  declared_cash_centavos = 150000,
  last_location = extensions.ST_SetSRID(extensions.ST_MakePoint(124.0, 11.05 + x.offset_deg), 4326)::extensions.geography,
  last_location_at = now()
from (values ('d1', 0.001), ('d2', 0.002), ('d3', 0.003), ('d4', 0.004), ('d5', 0.005), ('d6', 0.07)) as x (k, offset_deg)
where rider_id = pg_temp.u(x.k);

create function pg_temp.as_(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.as_(text) to public;
create function pg_temp.eid(p_desc text) returns uuid language sql security definer as
  'select id from public.errands where description = p_desc';
grant execute on function pg_temp.eid(text) to public;
create function pg_temp.offers(p_desc text) returns setof public.job_offers language sql security definer as
  'select * from public.job_offers where job_kind = ''errand'' and job_id = pg_temp.eid(p_desc) order by round, rider_id';
grant execute on function pg_temp.offers(text) to public;
create function pg_temp.offer_for(p_desc text, p_rider text) returns uuid language sql security definer as
  'select id from public.job_offers where job_kind = ''errand'' and job_id = pg_temp.eid(p_desc) and rider_id = pg_temp.u(p_rider) order by round desc limit 1';
grant execute on function pg_temp.offer_for(text, text) to public;
create function pg_temp.expire_open(p_desc text) returns void language sql security definer as
  $$update public.job_offers set expires_at = now() - interval '1 second' where job_kind = 'errand' and job_id = pg_temp.eid(p_desc) and status = 'open'$$;
grant execute on function pg_temp.expire_open(text) to public;
create function pg_temp.pushes(p_kind text) returns text[] language sql security definer as
  $$select coalesce(array_agg(distinct recipient_id::text), '{}') from public.push_outbox where kind = p_kind$$;
grant execute on function pg_temp.pushes(text) to public;
-- An item photo on an errand (table row + storage object), and what the caller can read of the customer and photos.
create function pg_temp.add_photo(p_desc text) returns void language plpgsql security definer as $f$
declare v_customer uuid := (select customer_id from public.errands where id = pg_temp.eid(p_desc));
begin
  insert into storage.objects (bucket_id, name, owner_id, metadata)
  values ('errand-item-photos', v_customer::text || '/' || p_desc || '.jpg', v_customer::text, '{"mimetype":"image/jpeg"}');
  insert into public.errand_item_photos (errand_id, position, path)
  values (pg_temp.eid(p_desc), 1, v_customer::text || '/' || p_desc || '.jpg');
end $f$;
grant execute on function pg_temp.add_photo(text) to public;
-- "customer line:photo rows:photo objects" the current caller can read for the errand.
create function pg_temp.sees(p_desc text) returns text language sql as $f$
  select (select count(*) from public.rider_errand_customer(pg_temp.eid(p_desc)))::text || ':'
    || (select count(*) from public.errand_item_photos where errand_id = pg_temp.eid(p_desc))::text || ':'
    || (select count(*) from storage.objects where bucket_id = 'errand-item-photos'
          and name in (select path from public.errand_item_photos where errand_id = pg_temp.eid(p_desc)))::text
$f$;
grant execute on function pg_temp.sees(text) to public;
create function pg_temp.pushes_n(p_kind text) returns bigint language sql security definer as
  $$select count(*) from public.push_outbox where kind = p_kind$$;
grant execute on function pg_temp.pushes_n(text) to public;
create function pg_temp.clear_pushes() returns void language sql security definer as
  $$delete from public.push_outbox$$;
grant execute on function pg_temp.clear_pushes() to public;
create function pg_temp.sweep() returns jsonb language sql security definer as
  'select public.expire_job_offers()';
grant execute on function pg_temp.sweep() to public;
-- One call to customer_request_fastest_rider: "offer_count:round:has_expiry".
create function pg_temp.req(p_desc text) returns text language plpgsql security definer as $$
declare r record;
begin
  select * into r from public.customer_request_fastest_rider(pg_temp.eid(p_desc));
  return r.offer_count || ':' || coalesce(r.round::text, '-') || ':' || (r.expires_at is not null)::text;
end $$;
grant execute on function pg_temp.req(text) to public;
-- Same for customer_fastest_offer_state: "status:round:offer_count".
create function pg_temp.state(p_desc text) returns text language plpgsql security definer as $$
declare r record;
begin
  select * into r from public.customer_fastest_offer_state(pg_temp.eid(p_desc));
  return r.status || ':' || coalesce(r.round::text, '-') || ':' || r.offer_count;
end $$;
grant execute on function pg_temp.state(text) to public;
-- Drop-off 124.0, 11.059; store pin 124.0, 11.05 (the riders' origin). goods 30000 → 110% reserve 33000.
create function pg_temp.new_errand(p_customer text, p_desc text) returns uuid language plpgsql as $$
declare v_q uuid;
begin
  perform pg_temp.as_(p_customer);
  select id into v_q from public.quote_delivery('bogo-city', 'pabili', 124.0, 11.059, 124.0, 11.05, 30000);
  return (public.create_errand_v2(v_q, 'rider_fronts_cod', 30000, 'Plaza', p_desc)).id;
end $$;
grant execute on function pg_temp.new_errand(text, text) to public;
create function pg_temp.set_fare_basis(p_desc text, p_basis text) returns void language sql security definer as
  $$update public.errands set fare_basis = p_basis where id = pg_temp.eid(p_desc)$$;
grant execute on function pg_temp.set_fare_basis(text, text) to public;

-- 1. Privileges ---------------------------------------------------------------------------------------
select ok(has_function_privilege('authenticated', 'public.customer_request_fastest_rider(uuid)', 'execute')
          and has_function_privilege('authenticated', 'public.customer_fastest_offer_state(uuid)', 'execute')
          and has_function_privilege('authenticated', 'public.rider_open_offers()', 'execute')
          and has_function_privilege('authenticated', 'public.rider_accept_offer(uuid)', 'execute')
          and has_function_privilege('authenticated', 'public.rider_decline_offer(uuid)', 'execute'),
  'signed-in customers and riders can call the offer RPCs');
select ok(not has_function_privilege('anon', 'public.customer_request_fastest_rider(uuid)', 'execute')
          and not has_function_privilege('anon', 'public.customer_fastest_offer_state(uuid)', 'execute')
          and not has_function_privilege('anon', 'public.rider_open_offers()', 'execute')
          and not has_function_privilege('anon', 'public.rider_accept_offer(uuid)', 'execute')
          and not has_function_privilege('anon', 'public.rider_decline_offer(uuid)', 'execute'),
  'signed-out users cannot');
select ok(not has_function_privilege('authenticated', 'public.fastest_make_offers(uuid, smallint)', 'execute')
          and not has_function_privilege('authenticated', 'public.fastest_advance_offers(uuid)', 'execute')
          and not has_function_privilege('authenticated', 'public.expire_job_offers()', 'execute')
          and not has_function_privilege('service_role', 'public.fastest_make_offers(uuid, smallint)', 'execute')
          and not has_function_privilege('service_role', 'public.fastest_advance_offers(uuid)', 'execute')
          and not has_function_privilege('service_role', 'public.expire_job_offers()', 'execute'),
  'the internal offer helpers and the sweep are not callable');
select ok(not has_table_privilege('authenticated', 'public.job_offers', 'insert')
          and not has_table_privilege('authenticated', 'public.job_offers', 'update')
          and not has_table_privilege('authenticated', 'public.job_offers', 'delete')
          and not has_table_privilege('anon', 'public.job_offers', 'select')
          and has_table_privilege('authenticated', 'public.job_offers', 'select')
          and has_table_privilege('service_role', 'public.job_offers', 'select'),
  'offers are read-only for the app; signed-out users read nothing');

-- 2. Picker map: snapped rider positions --------------------------------------------------------------
set local role authenticated;
select pg_temp.as_('c1');
select pg_temp.new_errand('c1', 'fast map');
select is((select count(*) from public.customer_match_riders(pg_temp.eid('fast map'))), 6::bigint,
  'the list has all six eligible riders');
select is((select count(*) from public.customer_match_riders(pg_temp.eid('fast map')) as r
           where r.snap_lng is null or r.snap_lat is null
              or abs(round(r.snap_lng / 0.00225) * 0.00225 - r.snap_lng) > 0.000000001
              or abs(round(r.snap_lat / 0.00225) * 0.00225 - r.snap_lat) > 0.000000001), 0::bigint,
  'every rider position is snapped to the ~250 m grid the Home map uses');

-- 3. Fastest rider: round 1 offers the closest 5 within 5 km -------------------------------------------
select pg_temp.clear_pushes();
select pg_temp.as_('c1');
select pg_temp.new_errand('c1', 'fast 1');
select is(pg_temp.req('fast 1'), '5:1:true', 'round 1 offers to the closest five riders for 45 s');
select is((select count(*) from pg_temp.offers('fast 1') where status = 'open' and round = 1), 5::bigint,
  'five open offers in the table');
select is((select count(*) from pg_temp.offers('fast 1') where rider_id = pg_temp.u('d6')), 0::bigint,
  'the rider ~7.8 km away is not offered in round 1');
select ok((select bool_and(expires_at between now() + interval '40 seconds' and now() + interval '50 seconds')
           from pg_temp.offers('fast 1')), 'each offer lasts 45 seconds');
select is(pg_temp.pushes_n('job_offer'), 5::bigint,
  'each offered rider gets a job_offer push');
select throws_like($$select public.customer_request_fastest_rider(pg_temp.eid('fast 1'))$$,
  '%already tried%', 'Fastest rider can only be tried once per errand');
select pg_temp.as_('c2');
select throws_like($$select public.customer_request_fastest_rider(pg_temp.eid('fast 1'))$$,
  '%not found%', 'another customer cannot ask for someone else''s errand');

-- The rider sees only their own open offer, with the errand details.
select pg_temp.as_('d1');
select is((select count(*) from public.job_offers where rider_id = pg_temp.u('d1')), 1::bigint,
  'a rider reads their own offer');
select is((select count(*) from public.job_offers where rider_id <> pg_temp.u('d1')), 0::bigint,
  'a rider cannot read another rider''s offer');
select is((select errand_id from public.rider_open_offers()), pg_temp.eid('fast 1'),
  'rider_open_offers shows the errand to accept');
select ok((select expires_at is not null from public.rider_open_offers()), 'the offer shows when it expires');
select pg_temp.as_('d6');
select is((select count(*) from public.rider_open_offers()), 0::bigint,
  'the rider not offered the job has nothing to accept');

-- Spec §5: an offered rider checks the customer (name, track record) and the item photos before accepting.
select pg_temp.add_photo('fast 1');
select pg_temp.as_('d1');
select is(pg_temp.sees('fast 1'), '1:1:1', 'an offered rider reads the customer line and the item photos');
select pg_temp.as_('d6');
select is(pg_temp.sees('fast 1'), '0:0:0', 'a rider without an offer reads neither');
-- A rider sent back to KYC during the offer window stops reading at once.
reset role;
update public.rider_profiles set kyc_status = 'pending' where profile_id = pg_temp.u('d1');
set local role authenticated;
select pg_temp.as_('d1');
select is(pg_temp.sees('fast 1'), '0:0:0', 'an offered rider who is no longer approved reads neither');
reset role;
update public.rider_profiles set kyc_status = 'approved' where profile_id = pg_temp.u('d1');
-- Leaving approval also takes a rider offline (trust lock); put d1 back online for the rest of the file.
update public.rider_presence set online = true, last_location_at = now() where rider_id = pg_temp.u('d1');
set local role authenticated;

-- 4. Decline and the one widening to 8 km --------------------------------------------------------------
select pg_temp.as_('d1');
select lives_ok($$select public.rider_decline_offer(pg_temp.offer_for('fast 1', 'd1'))$$,
  'an offered rider can decline');
select is((select count(*) from public.rider_open_offers()), 0::bigint, 'a declined offer leaves the list');
select throws_like($$select public.rider_decline_offer(pg_temp.offer_for('fast 1', 'd1'))$$,
  '%no longer open%', 'the same offer cannot be declined twice');
select is(pg_temp.sees('fast 1'), '0:0:0', 'after declining, the rider no longer reads the customer or the photos');
select pg_temp.as_('c1');
select is(pg_temp.state('fast 1'), 'offers_open:1:4', 'the other offers still run');

-- Time runs out on the rest of round 1.
select pg_temp.expire_open('fast 1');
select pg_temp.clear_pushes();
select pg_temp.as_('c1');
select is(pg_temp.state('fast 1'), 'offers_open:2:1',
  'after round 1 expires the state widens once to the remaining rider');
select is((select count(*) from pg_temp.offers('fast 1') where round = 1 and status = 'expired'), 4::bigint,
  'the four unanswered round 1 offers are expired');
select is((select rider_id from pg_temp.offers('fast 1') where round = 2), pg_temp.u('d6'),
  'round 2 reaches the rider outside 5 km but inside 8 km');
select is(pg_temp.pushes('job_offer'), array[pg_temp.u('d6')::text],
  'the widened offer pushes to that rider');

-- 5. First accept wins ---------------------------------------------------------------------------------
select pg_temp.as_('d6');
select pg_temp.clear_pushes();
select is((select status from public.rider_accept_offer(pg_temp.offer_for('fast 1', 'd6'))), 'confirmed',
  'accepting an offer confirms the errand');
select is((select rider_id from public.errands where id = pg_temp.eid('fast 1')), pg_temp.u('d6'),
  'the accepting rider gets the errand');
select is((select reserved_float_centavos from public.errands where id = pg_temp.eid('fast 1')), 33000::bigint,
  'the float reserve is set (110% of the goods budget)');
select is((select amount_centavos from public.rider_credit_ledger
           where job_kind = 'errand' and job_id = pg_temp.eid('fast 1') and rider_id = pg_temp.u('d6') and entry = 'hold'),
  -660::bigint, 'the 12% commission is held from the rider''s credit');
select is((select status from public.job_offers where id = pg_temp.offer_for('fast 1', 'd6')), 'accepted',
  'the accepted offer is marked accepted');
select is((select count(*) from public.job_offers where job_kind = 'errand' and job_id = pg_temp.eid('fast 1') and status = 'open'), 0::bigint,
  'no offer to this errand stays open');
select is(pg_temp.pushes('rider_accepted'), array[pg_temp.u('c1')::text],
  'the customer is pushed that a rider accepted');
select pg_temp.as_('c1');
select is(pg_temp.state('fast 1'), 'assigned:2:0', 'the customer state says the errand is assigned');
select pg_temp.as_('d6');
select is(pg_temp.sees('fast 1'), '1:1:1', 'the rider who accepted reads the customer and the photos');
select pg_temp.as_('d2');
select is(pg_temp.sees('fast 1'), '0:0:0', 'a rider whose offer expired reads neither');

-- 6. Second accept fails; expired offers are refused ----------------------------------------------------
select pg_temp.as_('c2');
select pg_temp.new_errand('c2', 'fast 2');
select is(pg_temp.req('fast 2'), '5:1:true', 'another errand gets its own five offers');
-- Like the pick path: no job on a stale location.
reset role;
update public.rider_presence set last_location_at = now() - interval '1 hour' where rider_id = pg_temp.u('d3');
set local role authenticated;
select pg_temp.as_('d3');
select throws_like($$select public.rider_accept_offer(pg_temp.offer_for('fast 2', 'd3'))$$,
  '%location is out of date%', 'an offer cannot be accepted on a stale location');
reset role;
update public.rider_presence set last_location_at = now() where rider_id = pg_temp.u('d3');
set local role authenticated;
select pg_temp.as_('d1');
select is((select status from public.rider_accept_offer(pg_temp.offer_for('fast 2', 'd1'))), 'confirmed',
  'the first rider to accept wins');
select pg_temp.as_('d2');
select throws_like($$select public.rider_accept_offer(pg_temp.offer_for('fast 2', 'd2'))$$,
  '%already taken%', 'a second rider cannot accept the same errand');
select is((select status from public.job_offers where id = pg_temp.offer_for('fast 2', 'd2')), 'lost',
  'the other offers are closed as lost when the first rider accepts');

select pg_temp.as_('c1');
select pg_temp.new_errand('c1', 'fast 3');
select is(pg_temp.req('fast 3'), '4:1:true', 'only free riders are offered (d1 and d6 have active jobs)');
select pg_temp.expire_open('fast 3');
select pg_temp.as_('d2');
select throws_like($$select public.rider_accept_offer(pg_temp.offer_for('fast 3', 'd2'))$$,
  '%expired%', 'an expired offer cannot be accepted');

-- 7. Round 2 with nobody new left falls back to the pick list -------------------------------------------
select pg_temp.as_('c1');
select is(pg_temp.state('fast 3'), 'fallback:2:0',
  'round 2 is tried (nobody new is left) and the customer falls back to the list');
select is((select status from public.errands where id = pg_temp.eid('fast 3')), 'awaiting_rider',
  'the errand waits for a rider from the list');
select is((select count(*) from public.job_offers where job_kind = 'errand' and job_id = pg_temp.eid('fast 3') and status = 'open'), 0::bigint,
  'all offers are closed');
-- Round 2 is tried once: a rider who comes online later is not offered the errand behind the customer's back.
reset role;
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at)
values (pg_temp.u('d7'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990003010', now());
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values (pg_temp.u('d7'), 2, 'approved');
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason)
values (pg_temp.u('d7'), 'adjustment', 100000, pg_temp.u('d7'), 'test fixture credit');
update public.rider_presence set
  online = true,
  zone_id = (select id from public.service_zones where slug = 'bogo-city'),
  declared_cash_centavos = 150000,
  last_location = extensions.ST_SetSRID(extensions.ST_MakePoint(124.0, 11.0505), 4326)::extensions.geography,
  last_location_at = now()
where rider_id = pg_temp.u('d7');
set local role authenticated;
select pg_temp.sweep();
select pg_temp.as_('c1');
select is(pg_temp.state('fast 3'), 'fallback:2:0', 'after the fallback, later sweeps and polls make no new offers');
select is((select count(*) from pg_temp.offers('fast 3') where rider_id = pg_temp.u('d7')), 0::bigint,
  'the rider who came online later is not offered the errand');
reset role;
update public.rider_presence set online = false where rider_id = pg_temp.u('d7');
set local role authenticated;

-- 8. Only on the store → drop-off fare basis -----------------------------------------------------------
select pg_temp.as_('c2');
select pg_temp.new_errand('c2', 'fast 4');
select pg_temp.set_fare_basis('fast 4', 'rider_store_dropoff');
select throws_like($$select public.customer_request_fastest_rider(pg_temp.eid('fast 4'))$$,
  '%depends on the rider%', 'Fastest rider is refused when each rider has their own fee');

-- 9. The sweep (cron) closes offers on an errand that moved on ------------------------------------------
select pg_temp.as_('c2');
select pg_temp.new_errand('c2', 'fast 5');
select pg_temp.clear_pushes();
select pg_temp.as_('c2');
select is(pg_temp.req('fast 5'), '4:1:true', 'a new errand is offered to the four free riders');
select public.customer_cancel_errand(pg_temp.eid('fast 5'));
select lives_ok($$select pg_temp.sweep()$$, 'the sweep runs as the owner');
select is((select count(*) from public.job_offers where job_kind = 'errand' and job_id = pg_temp.eid('fast 5') and status = 'open'), 0::bigint,
  'the sweep closes offers on a cancelled errand');

select * from finish();
rollback;
