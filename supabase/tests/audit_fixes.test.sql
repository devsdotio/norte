-- Audit fixes (20251219090000): the receipt photo must be uploaded, tips aren't recorded, the rider list is bound to
-- the customer's own errand with distance rounded to 100 m, and rider fees use the same 10-minute freshness as the list.
-- Run with: pnpm test:db
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

-- c1..c4: customers · d1: rider near the store · d3: rider last seen 7 minutes ago · a1: admin
create function pg_temp.u(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000030' || p)::uuid
$$;
grant execute on function pg_temp.u(text) to public;
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at)
select pg_temp.u(x.k), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', x.phone, now()
from (values ('c1', '639990003001'), ('c2', '639990003002'), ('c3', '639990003003'), ('c4', '639990003004'),
             ('d1', '639990003011'), ('d3', '639990003013'), ('a1', '639990003021')) as x (k, phone);
update public.profiles set role = 'admin' where id = pg_temp.u('a1');
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status)
select pg_temp.u(k), 2, 'approved' from unnest(array['d1', 'd3']) as k;
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason)
select pg_temp.u(k), 'adjustment', 100000, pg_temp.u(k), 'test fixture credit' from unnest(array['d1', 'd3']) as k;
-- Data already on this database must not show up (rolled back).
update public.rider_presence set online = false;

create function pg_temp.as_(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.as_(text) to public;
create function pg_temp.eid(p_desc text) returns uuid language sql security definer as
  'select id from public.errands where description = p_desc';
grant execute on function pg_temp.eid(text) to public;
-- F7.5: a change needs a reason, the current version and the zone name. A fare equal to the one in
-- force is refused; here that only means the fare wanted is already set (fresh database), so it is skipped.
create function pg_temp.set_fare(p_config jsonb) returns void language plpgsql security definer as $$
begin
  perform public.admin_set_zone_fare(pg_temp.u('a1'), z.id, p_config, 'test fare setup',
      (select c.id from public.zone_fare_config as c where c.zone_id = z.id order by c.created_at desc, c.id desc limit 1),
      z.name)
  from public.service_zones as z where z.slug = 'bogo-city';
exception when sqlstate 'P0001' then
  if sqlerrm <> 'This is the same as the current fare.' then raise; end if;
end $$;
grant execute on function pg_temp.set_fare(jsonb) to public;
-- A Pabili from a quote: store about 1 km from the drop-off, inside Bogo.
create function pg_temp.order_(p_desc text) returns uuid language sql as $$
  select (public.create_errand_v2(
    (select id from public.quote_delivery('bogo-city', 'pabili', 124.0, 11.059, 124.0, 11.05)),
    'rider_fronts_cod', 10000, 'Plaza', p_desc)).id
$$;
grant execute on function pg_temp.order_(text) to public;
create function pg_temp.listed(p_desc text) returns uuid[] language sql as
  $$select coalesce(array_agg(rider_id order by rider_id), '{}') from public.customer_match_riders(pg_temp.eid(p_desc))$$;
grant execute on function pg_temp.listed(text) to public;
-- Stands in for a Storage API upload by p_owner.
create function pg_temp.upload(p_path text, p_owner text, p_mime text) returns void language sql security definer as
  $$insert into storage.objects (bucket_id, name, owner_id, metadata)
    values ('errand-receipts', p_path, pg_temp.u(p_owner)::text, jsonb_build_object('mimetype', p_mime))$$;
grant execute on function pg_temp.upload(text, text, text) to public;
create function pg_temp.dropoff_photo(p_errand uuid) returns void language sql security definer as
  $$insert into public.job_proofs (job_kind, job_id, kind, rider_id, storage_path, mime_type)
    select 'errand', e.id, 'dropoff', e.rider_id, e.id || '/d.jpg', 'image/jpeg' from public.errands as e where e.id = p_errand$$;
grant execute on function pg_temp.dropoff_photo(uuid) to public;

select pg_temp.set_fare('{"pricing_model":"flat","base_fee_centavos":5500,"no_store_fee_centavos":5500}');

set local role authenticated;
select pg_temp.as_('d1');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.051);
select public.rider_update_declared_cash(150000);
select pg_temp.as_('d3');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.052);
select public.rider_update_declared_cash(150000);
reset role;
update public.rider_presence set last_location_at = now() - interval '7 minutes' where rider_id = pg_temp.u('d3');
set local role authenticated;

-- 1. The rider list is bound to the customer's own errand ------------------------------------------------
select ok(not has_function_privilege('authenticated', 'public.match_riders_nearby(text, double precision, double precision, text, text, bigint, double precision, integer, bigint)', 'execute'),
  'apps can no longer list riders from any point');
select ok(has_function_privilege('authenticated', 'public.customer_match_riders(uuid)', 'execute')
          and not has_function_privilege('anon', 'public.customer_match_riders(uuid)', 'execute'),
  'signed-in customers can list riders for an errand; anon cannot');

select pg_temp.as_('c1');
select pg_temp.order_('am flat');
select is(pg_temp.listed('am flat'), array[pg_temp.u('d1'), pg_temp.u('d3')],
  'the customer sees eligible riders for their own errand, including one last seen 7 minutes ago');
select ok((select bool_and(distance_meters::numeric % 100 = 0) from public.customer_match_riders(pg_temp.eid('am flat'))),
  'distances are rounded to 100 m');
select pg_temp.as_('c2');
select throws_like($$select public.customer_match_riders(pg_temp.eid('am flat'))$$, '%errand not found%',
  'another customer cannot list riders for that errand');
set local role anon;
select throws_ok($$select public.customer_match_riders(pg_temp.eid('am flat'))$$, '42501', null, 'anon cannot list riders');
set local role authenticated;

-- A rider already holding another errand is left out (customer_select_rider would refuse them).
select pg_temp.as_('c2');
select pg_temp.order_('am busy');
select public.customer_select_rider(pg_temp.eid('am busy'), pg_temp.u('d1'));
select pg_temp.as_('c1');
select is(pg_temp.listed('am flat'), array[pg_temp.u('d3')], 'a rider with an active errand is not listed');
select pg_temp.as_('c2');
select public.customer_cancel_errand(pg_temp.eid('am busy'));
select pg_temp.as_('c1');
select is(pg_temp.listed('am flat'), array[pg_temp.u('d1'), pg_temp.u('d3')], 'and is listed again once it ends');

-- A rider who gave this errand back is left out (as customer_select_rider refuses them).
reset role;
insert into public.errand_rider_releases (errand_id, rider_id, reason, from_status)
values (pg_temp.eid('am flat'), pg_temp.u('d3'), 'other', 'confirmed');
set local role authenticated;
select pg_temp.as_('c1');
select is(pg_temp.listed('am flat'), array[pg_temp.u('d1')], 'a rider who gave the errand back is not listed');

select public.customer_cancel_errand(pg_temp.eid('am flat'));
select throws_like($$select public.customer_match_riders(pg_temp.eid('am flat'))$$, '%not awaiting rider%',
  'an errand that no longer waits for a rider has no list');

-- 2. Rider fees use the same 10-minute freshness as the list ---------------------------------------------
select pg_temp.set_fare('{"pricing_model":"per_km","base_fee_centavos":5000,"included_meters":0,"per_km_centavos":1000,"rounding_step_centavos":100,"no_store_fee_centavos":5000,"distance_basis":"rider_store_dropoff"}');
select pg_temp.as_('c3');
select pg_temp.order_('am rider basis');
create temp table rq as select * from public.quote_rider_fees(pg_temp.eid('am rider basis'));
select is(
  (select array_agg(rider_id order by rider_id) from rq),
  array[pg_temp.u('d1'), pg_temp.u('d3')],
  'a rider last seen 7 minutes ago is listed and priced');
select ok((select bool_and(rider_leg_meters % 100 = 0 and rider_leg_meters > 0) from rq),
  'each rider''s leg on the customer''s quote is rounded up to 100 m');
select pg_temp.set_fare('{"pricing_model":"flat","base_fee_centavos":5500,"no_store_fee_centavos":5500}');

-- 3. The receipt photo must be the rider's own upload ------------------------------------------------------
select pg_temp.as_('c4');
select pg_temp.order_('rc main');
select public.customer_select_rider(pg_temp.eid('rc main'), pg_temp.u('d1'));
select pg_temp.as_('d1');
select public.rider_accept_errand(pg_temp.eid('rc main'));
select public.rider_advance_errand(pg_temp.eid('rc main'), 'purchasing');

select throws_like(format('select public.rider_submit_receipt(%L, %L, %L, 8000)', pg_temp.eid('rc main'),
    pg_temp.eid('rc main') || '/never.jpg', 'image/jpeg'),
  '%didn''t upload%', 'a receipt with no uploaded photo is refused');
select pg_temp.upload(pg_temp.eid('rc main') || '/other.jpg', 'd3', 'image/jpeg');
select throws_like(format('select public.rider_submit_receipt(%L, %L, %L, 8000)', pg_temp.eid('rc main'),
    pg_temp.eid('rc main') || '/other.jpg', 'image/jpeg'),
  '%didn''t upload%', 'a photo someone else uploaded is refused');
select is((select status from public.errands where id = pg_temp.eid('rc main')), 'purchasing', 'the errand is still shopping');

select pg_temp.upload(pg_temp.eid('rc main') || '/r.png', 'd1', 'image/png');
select is((select status from public.rider_submit_receipt(pg_temp.eid('rc main'), pg_temp.eid('rc main') || '/r.png', 'image/jpeg', 8000)),
  'in_transit', 'the rider''s own upload is accepted');
select is((select mime_type from public.errand_receipts where errand_id = pg_temp.eid('rc main')), 'image/png',
  'the type Storage recorded is kept');

-- 4. Tips are not recorded; the extra cash is change -------------------------------------------------------
select pg_temp.dropoff_photo(pg_temp.eid('rc main'));
select is((select status from public.rider_settle_errand(pg_temp.eid('rc main'), 100000, 5000)), 'delivered',
  'an older app that sends a tip still settles');
select results_eq(
  format($q$select s.tip_centavos, s.change_centavos = 100000 - s.goods_centavos - s.delivery_fee_centavos - s.service_fee_centavos
            from public.errand_settlements as s where s.errand_id = %L$q$, pg_temp.eid('rc main')),
  $$values (0::bigint, true)$$,
  'the tip is recorded as 0 and the rest is change');

select * from finish();
rollback;
