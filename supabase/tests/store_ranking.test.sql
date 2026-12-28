-- F2.7 store ranking (20260116090000): a customer's usual stores rank by how often they ordered (theirs only), and
-- popular_stores() ranks listed stores across customers for Home: last 30 days, at least 2 customers, ids and rank only.
-- Run with: pnpm test:db
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

-- c1, c2, c3: customers · d1: the rider · a1: admin
create function pg_temp.u(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000063' || p)::uuid
$$;
grant execute on function pg_temp.u(text) to public;
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at)
select pg_temp.u(x.k), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', x.phone, now()
from (values ('c1', '639990006301'), ('c2', '639990006302'), ('c3', '639990006304'), ('d1', '639990006303'),
             ('a1', '639990006305')) as x (k, phone);
update public.profiles set role = 'admin' where id = pg_temp.u('a1');
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values (pg_temp.u('d1'), 2, 'approved');
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason) values
  (pg_temp.u('d1'), 'adjustment', 100000, pg_temp.u('d1'), 'test fixture credit');
do $fare$ begin
  perform public.admin_set_zone_fare(pg_temp.u('a1'), z.id,
    '{"pricing_model":"flat","base_fee_centavos":5500,"no_store_fee_centavos":5500}', 'test fare setup',
    (select c.id from public.zone_fare_config as c where c.zone_id = z.id order by c.created_at desc, c.id desc limit 1),
    z.name)
  from public.service_zones as z where z.slug = 'bogo-city';
exception when sqlstate 'P0001' then
  if sqlerrm <> 'This is the same as the current fare.' then raise; end if;
end $fare$;

-- Ops list three stores within 150 m of the order pin (124.0, 11.05).
select public.admin_save_store(pg_temp.u('a1'), null, 'Mart A', 'grocery', 124.0, 11.05, null, null);
select public.admin_save_store(pg_temp.u('a1'), null, 'Mart B', 'grocery', 124.0, 11.0502, null, null);
select public.admin_save_store(pg_temp.u('a1'), null, 'Mart C', 'food', 124.0, 11.0504, null, null);

create function pg_temp.as_(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.as_(text) to public;
create function pg_temp.sid(p_name text) returns uuid language sql security definer as
  'select id from public.stores where name = p_name';
grant execute on function pg_temp.sid(text) to public;
create function pg_temp.eid(p_desc text) returns uuid language sql security definer as
  'select id from public.errands where description = p_desc';
grant execute on function pg_temp.eid(text) to public;
create function pg_temp.receipt_photo(p_errand uuid) returns text language plpgsql security definer as $rp$
begin
  insert into storage.objects (bucket_id, name, owner_id, metadata)
  select 'errand-receipts', p_errand || '/r.jpg', (select e.rider_id from public.errands as e where e.id = p_errand)::text,
         '{"mimetype":"image/jpeg"}'
  where not exists (select 1 from storage.objects as o where o.bucket_id = 'errand-receipts' and o.name = p_errand || '/r.jpg');
  return p_errand || '/r.jpg';
end $rp$;
grant execute on function pg_temp.receipt_photo(uuid) to public;
create function pg_temp.dropoff_photo(p_errand uuid) returns void language sql security definer as
  $$insert into public.job_proofs (job_kind, job_id, kind, rider_id, storage_path, mime_type)
    select 'errand', e.id, 'dropoff', e.rider_id, e.id || '/d.jpg', 'image/jpeg' from public.errands as e where e.id = p_errand$$;
grant execute on function pg_temp.dropoff_photo(uuid) to public;
-- One transaction gives every row the same now(): move an errand back in time.
create function pg_temp.backdate(p_desc text, p_by interval) returns void language sql security definer as
  $$update public.errands set created_at = created_at - p_by where description = p_desc$$;
grant execute on function pg_temp.backdate(text, interval) to public;
-- Customer `p_who` orders from `p_store` and d1 delivers it.
create function pg_temp.deliver(p_who text, p_desc text, p_store text) returns void language plpgsql as $$
begin
  perform pg_temp.as_(p_who);
  perform public.create_errand_v2(
    (select id from public.quote_delivery('bogo-city', 'pabili', 124.0, 11.059, 124.0, 11.05)),
    'rider_fronts_cod', 10000, 'Plaza', p_desc);
  perform public.customer_set_errand_store(pg_temp.eid(p_desc), pg_temp.sid(p_store));
  perform public.customer_select_rider(pg_temp.eid(p_desc), pg_temp.u('d1'));
  perform pg_temp.as_('d1');
  perform public.rider_accept_errand(pg_temp.eid(p_desc));
  perform public.rider_advance_errand(pg_temp.eid(p_desc), 'purchasing');
  perform public.rider_submit_receipt(pg_temp.eid(p_desc), pg_temp.receipt_photo(pg_temp.eid(p_desc)), 'image/jpeg', 8000);
  perform pg_temp.dropoff_photo(pg_temp.eid(p_desc));
  perform public.rider_settle_errand(pg_temp.eid(p_desc), 200000);
end $$;
grant execute on function pg_temp.deliver(text, text, text) to public;
create function pg_temp.usual() returns text[] language sql as
  $$select coalesce(array_agg(name), '{}') from public.customer_recent_stores()$$;
grant execute on function pg_temp.usual() to public;
create function pg_temp.popular() returns text[] language sql as
  $$select coalesce(array_agg(s.name order by p.rank), '{}')
    from public.popular_stores('bogo-city') as p join public.stores as s on s.id = p.store_id$$;
grant execute on function pg_temp.popular() to public;

-- 0. Grants --------------------------------------------------------------------------------------
select ok(has_function_privilege('authenticated', 'public.popular_stores(text)', 'execute')
          and not has_function_privilege('anon', 'public.popular_stores(text)', 'execute'),
  'signed-in customers read popular stores; anonymous callers cannot');
select is((select array_agg(a.attname::text order by a.n)
           from pg_proc as p, unnest(p.proargnames, p.proargmodes) with ordinality as a (attname, mode, n)
           where p.oid = 'public.popular_stores(text)'::regprocedure and a.mode = 't'),
  array['store_id', 'rank'], 'popular stores return only a store id and a rank (no counts, customers or errands)');

set local role authenticated;
select pg_temp.as_('d1');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select public.rider_update_declared_cash(150000);

-- 1. Usual stores: how often, per customer ---------------------------------------------------------
select pg_temp.deliver('c1', 'c1 a one', 'Mart A');
select pg_temp.deliver('c1', 'c1 a two', 'Mart A');
select pg_temp.deliver('c1', 'c1 b one', 'Mart B');
reset role;
select pg_temp.backdate('c1 a one', interval '3 days');
select pg_temp.backdate('c1 a two', interval '2 days');
set local role authenticated;

select pg_temp.as_('c1');
select is(pg_temp.usual(), array['Mart A', 'Mart B'],
  'the store ordered from most often comes first, even when another was ordered more recently');

select pg_temp.deliver('c2', 'c2 c one', 'Mart C');
select pg_temp.as_('c1');
select is(pg_temp.usual(), array['Mart A', 'Mart B'], 'another customer''s orders don''t change someone''s usual stores');
select pg_temp.as_('c2');
select is(pg_temp.usual(), array['Mart C'], 'each customer sees only their own');
select pg_temp.as_('c3');
select is(pg_temp.usual(), '{}'::text[], 'a new customer has no usual stores');

-- 2. Popular: all customers, at least 2 of them, last 30 days ---------------------------------------
select is(pg_temp.popular(), '{}'::text[],
  'a store one customer orders from often is not popular (Mart A: 2 orders, 1 customer)');

select pg_temp.deliver('c2', 'c2 a one', 'Mart A');
select pg_temp.deliver('c3', 'c3 c one', 'Mart C');
select pg_temp.as_('c3');
select is((select count(*)::int from public.popular_stores('somewhere-else')), 0, 'another zone''s ranking is its own');
select is(pg_temp.popular(), array['Mart A', 'Mart C'],
  'popular: most orders first, once 2 customers ordered (Mart A 3, Mart C 2; Mart B only c1)');
select pg_temp.as_('c1');
select is(pg_temp.popular(), array['Mart A', 'Mart C'], 'everyone sees the same ranking');

reset role;
select pg_temp.backdate('c3 c one', interval '40 days');
set local role authenticated;
select pg_temp.as_('c3');
select is(pg_temp.popular(), array['Mart A'], 'orders older than 30 days don''t count');

reset role;
select public.admin_review_store(pg_temp.u('a1'), pg_temp.sid('Mart A'), 'hide', null);
set local role authenticated;
select pg_temp.as_('c3');
select is(pg_temp.popular(), '{}'::text[], 'a hidden store is never popular');
select pg_temp.as_('c1');
select is(pg_temp.usual(), array['Mart B'], 'and drops out of usual stores');

select * from finish();
rollback;
