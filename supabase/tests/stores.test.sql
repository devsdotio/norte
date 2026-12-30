-- F2.7 — store directory (20260115090000): who sees which stores, customer-added stores (zone, daily cap, retry),
-- linking a store to a new Pabili (visibility, zone, pin within 150 m, only before a rider has it), recent stores, and
-- ops add, edit, list, hide and merge.
-- Run with: pnpm test:db
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

-- c1, c2: customers · d1: the rider · a1: admin
create function pg_temp.u(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000062' || p)::uuid
$$;
grant execute on function pg_temp.u(text) to public;
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at)
select pg_temp.u(x.k), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', x.phone, now()
from (values ('c1', '639990006201'), ('c2', '639990006202'), ('d1', '639990006203'), ('a1', '639990006205'))
  as x (k, phone);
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

create function pg_temp.as_(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.as_(text) to public;
-- Ops calls (web-admin uses the service role).
create function pg_temp.save(p_id uuid, p_name text, p_cat text, p_lng float8, p_lat float8, p_note text default null,
  p_admin text default 'a1') returns public.stores language sql security definer as
  'select * from public.admin_save_store(pg_temp.u(p_admin), p_id, p_name, p_cat, p_lng, p_lat, p_note, null)';
grant execute on function pg_temp.save(uuid, text, text, float8, float8, text, text) to public;
create function pg_temp.review(p_id uuid, p_action text, p_into uuid default null) returns public.stores
language sql security definer as 'select * from public.admin_review_store(pg_temp.u(''a1''), p_id, p_action, p_into)';
grant execute on function pg_temp.review(uuid, text, uuid) to public;
create function pg_temp.store(p_name text) returns public.stores language sql security definer as
  'select * from public.stores where name = p_name';
grant execute on function pg_temp.store(text) to public;
create function pg_temp.sid(p_name text) returns uuid language sql security definer as
  'select id from public.stores where name = p_name';
grant execute on function pg_temp.sid(text) to public;
create function pg_temp.eid(p_desc text) returns uuid language sql security definer as
  'select id from public.errands where description = p_desc';
grant execute on function pg_temp.eid(text) to public;
create function pg_temp.errand_store(p_desc text) returns uuid language sql security definer as
  'select store_id from public.errands where description = p_desc';
grant execute on function pg_temp.errand_store(text) to public;
-- What the calling customer can read (RLS).
-- Only stores this run created (created_at defaults to now(), the transaction start), so real stores on a hosted
-- project don't change the expected lists.
create function pg_temp.visible() returns text[] language sql as
  $$select coalesce(array_agg(name order by name), '{}') from public.stores where created_at >= now()$$;
grant execute on function pg_temp.visible() to public;
-- A Pabili from a quote: store pin at 124.0, 11.05 (inside Bogo), drop-off ~1 km north.
create function pg_temp.order_(p_desc text, p_kind text default 'pabili') returns uuid language sql as $$
  select (public.create_errand_v2(
    (select id from public.quote_delivery('bogo-city', p_kind, 124.0, 11.059, 124.0, 11.05)),
    case when p_kind = 'pabili' then 'rider_fronts_cod' else 'customer_paid_seller' end,
    case when p_kind = 'pabili' then 10000 else 0 end, 'Plaza', p_desc)).id
$$;
grant execute on function pg_temp.order_(text, text) to public;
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
create function pg_temp.accept(p_desc text) returns void language plpgsql as $$
begin
  perform pg_temp.as_('c1');
  perform public.customer_select_rider(pg_temp.eid(p_desc), pg_temp.u('d1'));
  perform pg_temp.as_('d1');
  perform public.rider_accept_errand(pg_temp.eid(p_desc));
end $$;
grant execute on function pg_temp.accept(text) to public;
create function pg_temp.deliver(p_desc text) returns void language plpgsql as $$
begin
  perform pg_temp.accept(p_desc);
  perform public.rider_advance_errand(pg_temp.eid(p_desc), 'purchasing');
  perform public.rider_submit_receipt(pg_temp.eid(p_desc), pg_temp.receipt_photo(pg_temp.eid(p_desc)), 'image/jpeg', 8000);
  perform pg_temp.dropoff_photo(pg_temp.eid(p_desc));
  perform public.rider_settle_errand(pg_temp.eid(p_desc), 200000);
  perform pg_temp.as_('c1');
end $$;
grant execute on function pg_temp.deliver(text) to public;
-- One transaction gives every row the same now(): move an errand back so "newest first" is testable.
create function pg_temp.backdate(p_desc text) returns void language sql security definer as
  $$update public.errands set created_at = created_at - interval '1 hour' where description = p_desc$$;
grant execute on function pg_temp.backdate(text) to public;

-- 0. Grants and RLS ------------------------------------------------------------------------------
select ok(has_function_privilege('authenticated', 'public.customer_add_store(text, text, double precision, double precision, text)', 'execute')
          and not has_function_privilege('anon', 'public.customer_add_store(text, text, double precision, double precision, text)', 'execute'),
  'signed-in customers add stores; anonymous callers cannot');
select ok(has_function_privilege('authenticated', 'public.customer_set_errand_store(uuid, uuid)', 'execute')
          and has_function_privilege('authenticated', 'public.customer_recent_stores()', 'execute'),
  'customers link a store and read their recents');
select ok(not has_function_privilege('authenticated', 'public.admin_save_store(uuid, uuid, text, text, double precision, double precision, text, text)', 'execute')
          and not has_function_privilege('authenticated', 'public.admin_review_store(uuid, uuid, text, uuid)', 'execute')
          and has_function_privilege('service_role', 'public.admin_review_store(uuid, uuid, text, uuid)', 'execute'),
  'only the service role (web-admin) saves and reviews stores');
select ok(not has_table_privilege('authenticated', 'public.stores', 'insert')
          and not has_table_privilege('authenticated', 'public.stores', 'update')
          and not has_table_privilege('authenticated', 'public.stores', 'delete')
          and not has_table_privilege('anon', 'public.stores', 'select'),
  'no client writes to stores, no anonymous reads (ADR-016)');
select ok((select relrowsecurity from pg_class where oid = 'public.stores'::regclass), 'RLS is on');
select ok(has_column_privilege('authenticated', 'public.stores', 'name', 'select')
          and not has_column_privilege('authenticated', 'public.stores', 'created_by', 'select')
          and not has_column_privilege('authenticated', 'public.stores', 'reviewed_by', 'select'),
  'apps read a store but not who added or reviewed it');

-- 1. Ops add and edit stores ----------------------------------------------------------------------
select is((pg_temp.save(null, '  Bogo   Fresh Mart ', 'grocery', 124.0, 11.05, 'Near the plaza')).name, 'Bogo Fresh Mart',
  'ops add a store; the name is trimmed');
select is((pg_temp.store('Bogo Fresh Mart')).status, 'listed', 'an ops store is listed straight away');
select is((pg_temp.store('Bogo Fresh Mart')).source, 'ops', 'and its source is ops');
select pg_temp.save(null, 'Far Away Botika', 'pharmacy', 124.0, 11.0525);   -- ~280 m from the order pin
select pg_temp.save(null, 'Closed Sari-sari', 'other', 124.0, 11.05);
select pg_temp.save(null, 'Cogon Market', 'palengke', 124.0, 11.0502);
select throws_ok($$select pg_temp.save(null, 'X', 'grocery', 124.0, 11.05)$$,
  '22023', 'Enter the store''s name.', 'a one-letter name is refused');
select throws_ok($$select pg_temp.save(null, 'Bakery', 'bakery', 124.0, 11.05)$$,
  '22023', 'Choose what kind of store it is.', 'an unknown category is refused');
select throws_ok($$select pg_temp.save(null, 'Manila Store', 'grocery', 121.0, 14.6)$$,
  'P0001', 'That pin is outside every service zone.', 'a pin outside every zone is refused');
select throws_ok($$select pg_temp.save(null, 'Sneaky Store', 'grocery', 124.0, 11.05, null, 'c1')$$,
  '42501', 'admin required', 'a customer id cannot act as ops');
select is((pg_temp.save(pg_temp.sid('Cogon Market'), 'Cogon Public Market', 'palengke', 124.0, 11.0502, 'By the church')).note,
  'By the church', 'ops edit a store');
select pg_temp.review(pg_temp.sid('Closed Sari-sari'), 'hide');

set local role authenticated;
select pg_temp.as_('d1');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select public.rider_update_declared_cash(150000);

-- 2. Customers add stores -------------------------------------------------------------------------
select pg_temp.as_('c1');
select is((public.customer_add_store('Tindahan ni Ana', 'grocery', 124.0, 11.0501, 'Blue gate')).status, 'pending',
  'a store a customer adds is pending');
select is((public.customer_add_store(' tindahan NI ana ', 'grocery', 124.0001, 11.0501)).id, pg_temp.sid('Tindahan ni Ana'),
  'a retry (same name nearby) returns the same store');
select throws_ok($$select public.customer_add_store('Manila Store', 'grocery', 121.0, 14.6)$$,
  'P0001', 'That spot is outside the area Norte serves.', 'a customer store outside the zone is refused');
select throws_ok($$select public.customer_add_store('Store', 'bakery', 124.0, 11.05)$$,
  '22023', 'Choose what kind of store it is.', 'an unknown category is refused');
select throws_ok($$select public.customer_add_store('Store', 'grocery', null, 11.05)$$,
  '22023', 'Set the store''s pin on the map.', 'a store needs a pin');

select is(pg_temp.visible(), array['Bogo Fresh Mart', 'Cogon Public Market', 'Far Away Botika', 'Tindahan ni Ana'],
  'the customer sees listed stores and their own pending one, not hidden ones');
select pg_temp.as_('c2');
select is(pg_temp.visible(), array['Bogo Fresh Mart', 'Cogon Public Market', 'Far Away Botika'],
  'another customer does not see that pending store');
select public.customer_add_store('Store of C2', 'food', 124.0, 11.05, 'Green door');

-- Five a day.
select pg_temp.as_('c1');
select public.customer_add_store('Extra ' || n, 'other', 124.0, 11.05 + n * 0.0001) from generate_series(1, 4) as n;
select throws_ok($$select public.customer_add_store('Extra 5', 'other', 124.0, 11.0506)$$,
  'P0001', 'You''ve added the most stores for today. Pick one from the list, or try again tomorrow.',
  'a sixth store in a day is refused');
select is((public.customer_add_store('Extra 1', 'other', 124.0, 11.0501)).id, pg_temp.sid('Extra 1'),
  'a retry still works at the cap');

-- 3. Linking a store to a new Pabili -------------------------------------------------------------
select pg_temp.order_('store order');
select is((public.customer_set_errand_store(pg_temp.eid('store order'), pg_temp.sid('Bogo Fresh Mart'))).store_id,
  pg_temp.sid('Bogo Fresh Mart'), 'a listed store at the order pin is linked');
select is((public.customer_set_errand_store(pg_temp.eid('store order'), pg_temp.sid('Bogo Fresh Mart'))).store_id,
  pg_temp.sid('Bogo Fresh Mart'), 'linking the same store again is a no-op');
select throws_ok($$select public.customer_set_errand_store(pg_temp.eid('store order'), pg_temp.sid('Cogon Public Market'))$$,
  'P0001', 'This errand already has a store.', 'another store cannot replace it');
select pg_temp.as_('c2');
select throws_ok($$select public.customer_set_errand_store(pg_temp.eid('store order'), pg_temp.sid('Bogo Fresh Mart'))$$,
  null, 'errand not found', 'another customer cannot touch the errand');
select pg_temp.as_('c1');
select public.customer_cancel_errand(pg_temp.eid('store order'));

select pg_temp.order_('store checks');
select throws_ok($$select public.customer_set_errand_store(pg_temp.eid('store checks'), pg_temp.sid('Store of C2'))$$,
  'P0001', 'That store isn''t available. Pick another.', 'another customer''s pending store is refused');
select throws_ok($$select public.customer_set_errand_store(pg_temp.eid('store checks'), pg_temp.sid('Closed Sari-sari'))$$,
  'P0001', 'That store isn''t available. Pick another.', 'a hidden store is refused');
select throws_ok($$select public.customer_set_errand_store(pg_temp.eid('store checks'), pg_temp.sid('Far Away Botika'))$$,
  'P0001', 'The store pin doesn''t match the store. Pick the store again.', 'a store 280 m from the pin is refused');
select is((public.customer_set_errand_store(pg_temp.eid('store checks'), pg_temp.sid('Tindahan ni Ana'))).store_id,
  pg_temp.sid('Tindahan ni Ana'), 'the customer''s own pending store ~11 m away is linked');
select public.customer_cancel_errand(pg_temp.eid('store checks'));

select pg_temp.order_('parcel', 'padeliver');
select throws_ok($$select public.customer_set_errand_store(pg_temp.eid('parcel'), pg_temp.sid('Bogo Fresh Mart'))$$,
  '22023', 'Only a Pabili has a store.', 'a Padeliver has no store');
select public.customer_cancel_errand(pg_temp.eid('parcel'));

select pg_temp.order_('offered store');
select public.customer_select_rider(pg_temp.eid('offered store'), pg_temp.u('d1'));
select throws_ok($$select public.customer_set_errand_store(pg_temp.eid('offered store'), pg_temp.sid('Bogo Fresh Mart'))$$,
  'P0001', 'The store can''t be changed once a rider has the errand.', 'too late once a rider has the offer');
select public.customer_cancel_errand(pg_temp.eid('offered store'));

select pg_temp.order_('late store');
select pg_temp.accept('late store');
select pg_temp.as_('c1');
select throws_ok($$select public.customer_set_errand_store(pg_temp.eid('late store'), pg_temp.sid('Bogo Fresh Mart'))$$,
  'P0001', 'The store can''t be changed once a rider has the errand.', 'too late once the rider accepted');
select pg_temp.as_('d1');
select public.rider_advance_errand(pg_temp.eid('late store'), 'purchasing');
select public.rider_submit_receipt(pg_temp.eid('late store'), pg_temp.receipt_photo(pg_temp.eid('late store')), 'image/jpeg', 8000);
select pg_temp.dropoff_photo(pg_temp.eid('late store'));
select public.rider_settle_errand(pg_temp.eid('late store'), 200000);

-- 4. Recent stores --------------------------------------------------------------------------------
select pg_temp.as_('c1');
select is((select coalesce(array_agg(name), '{}') from public.customer_recent_stores()), '{}'::text[],
  'no recents before a delivered errand with a store');
select pg_temp.order_('recent one');
select public.customer_set_errand_store(pg_temp.eid('recent one'), pg_temp.sid('Bogo Fresh Mart'));
select pg_temp.deliver('recent one');
select pg_temp.backdate('recent one');
select pg_temp.order_('recent two');
select public.customer_set_errand_store(pg_temp.eid('recent two'), pg_temp.sid('Tindahan ni Ana'));
select pg_temp.deliver('recent two');
select is((select array_agg(name) from public.customer_recent_stores()), array['Tindahan ni Ana', 'Bogo Fresh Mart'],
  'recents are the stores of delivered errands, newest first');
select pg_temp.as_('c2');
select is((select coalesce(array_agg(name), '{}') from public.customer_recent_stores()), '{}'::text[],
  'another customer has no recents from them');

-- 5. Ops list, hide and merge ---------------------------------------------------------------------
reset role;
select is((pg_temp.review(pg_temp.sid('Tindahan ni Ana'), 'list')).status, 'listed', 'ops list a customer store');
select throws_ok($$select pg_temp.review(pg_temp.sid('Extra 2'), 'merge', pg_temp.sid('Extra 2'))$$,
  '22023', 'A store can''t be merged into itself.', 'no merge into itself');
select throws_ok($$select pg_temp.review(pg_temp.sid('Extra 2'), 'merge', pg_temp.sid('Closed Sari-sari'))$$,
  'P0001', 'Merge into a listed store.', 'no merge into a hidden store');
select throws_ok($$select pg_temp.review(pg_temp.sid('Extra 2'), 'hide', pg_temp.sid('Bogo Fresh Mart'))$$,
  '22023', 'Only a merge has a store to merge into.', 'hide takes no target');
select throws_ok($$select pg_temp.review(pg_temp.sid('Extra 2'), 'delete')$$,
  '22023', 'Choose list, hide or merge.', 'an unknown action is refused');

select is((pg_temp.review(pg_temp.sid('Bogo Fresh Mart'), 'merge', pg_temp.sid('Cogon Public Market'))).merged_into,
  pg_temp.sid('Cogon Public Market'), 'ops merge a duplicate into a listed store');
select is((pg_temp.store('Bogo Fresh Mart')).status, 'hidden', 'the merged store is hidden');
select is(pg_temp.errand_store('recent one'), pg_temp.sid('Cogon Public Market'), 'its errands move to the other store');
select throws_ok($$select pg_temp.review(pg_temp.sid('Bogo Fresh Mart'), 'list')$$,
  'P0001', 'This store was merged into another one already.', 'a merged store cannot be reviewed again');
select throws_ok($$select pg_temp.save(pg_temp.sid('Bogo Fresh Mart'), 'Bogo Fresh Mart', 'grocery', 124.0, 11.05)$$,
  'P0001', 'This store was merged into another one. Edit that one instead.', 'a merged store cannot be edited');

set local role authenticated;
select pg_temp.as_('c1');
select is((select array_agg(name) from public.customer_recent_stores()), array['Tindahan ni Ana', 'Cogon Public Market'],
  'recents follow the merge');
select is((public.customer_add_store('Tindahan ni Ana', 'grocery', 124.0, 11.0501)).id, pg_temp.sid('Tindahan ni Ana'),
  'a retry after ops listed it still returns the same store');
select pg_temp.as_('c2');
select ok('Tindahan ni Ana' = any (pg_temp.visible()), 'a listed customer store is shown to everyone');
select ok(not ('Bogo Fresh Mart' = any (pg_temp.visible())), 'the merged store is not shown');

-- 6. A deleted account -------------------------------------------------------------------------
reset role;
select public.account_delete(pg_temp.u('c2'));
select is((pg_temp.store('Store of C2')).status, 'hidden', 'a deleted customer''s pending store leaves the queue');
select is((pg_temp.store('Store of C2')).note, null, 'and loses its note');
set local role authenticated;
select pg_temp.as_('c2');
select throws_ok($$select public.customer_add_store('Another Store', 'food', 124.0, 11.05)$$,
  'P0001', 'Your account is on hold. Contact Norte support.', 'a suspended customer adds no stores');

select * from finish();
rollback;
