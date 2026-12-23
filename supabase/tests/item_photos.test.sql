-- Pabili flow v3, PR 4 (20251229090000): up to 3 photos of what to buy. Only the customer uploads (to their own
-- folder) and attaches them, before a rider accepts; the customer and the errand's rider can see them.
-- Run with: pnpm test:db. Rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();
-- These tests place several orders per customer: treat every customer as past the new-customer rules
-- (20251231090000 allows a new customer one open COD Pabili; customer_starter_cap covers that).
update public.payment_settings set new_customer_until_delivered = 0 where id;

-- c1 customer · c2 other customer · d1 picked rider · d2 other rider
create function pg_temp.u(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000029' || p)::uuid
$$;
grant execute on function pg_temp.u(text) to public;
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at)
select pg_temp.u(x.k), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', x.phone, now()
from (values ('a1', '639990002901'), ('c1', '639990002902'), ('c2', '639990002903'),
             ('d1', '639990002904'), ('d2', '639990002905')) as x (k, phone);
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
  (pg_temp.u('d1'), 2, 'approved'), (pg_temp.u('d2'), 2, 'approved');
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason)
select pg_temp.u(k), 'adjustment', 100000, pg_temp.u(k), 'test fixture credit' from unnest(array['d1', 'd2']) as k;
update public.rider_presence set
  online = true,
  zone_id = (select id from public.service_zones where slug = 'bogo-city'),
  declared_cash_centavos = 150000,
  last_location = extensions.ST_SetSRID(extensions.ST_MakePoint(124.0, 11.051), 4326)::extensions.geography,
  last_location_at = now()
where rider_id in (pg_temp.u('d1'), pg_temp.u('d2'));

create function pg_temp.as_(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.as_(text) to public;
create function pg_temp.eid(p_desc text) returns uuid language sql security definer as
  'select id from public.errands where description = p_desc';
grant execute on function pg_temp.eid(text) to public;
-- A file in someone's folder of the bucket.
create function pg_temp.path(p_who text, p_file text) returns text language sql as
  $$select pg_temp.u(p_who)::text || '/' || p_file$$;
grant execute on function pg_temp.path(text, text) to public;
-- How many of these files the current caller can see (Storage RLS).
create function pg_temp.visible(p_paths text[]) returns int language sql as
  $$select count(*)::int from storage.objects where bucket_id = 'errand-item-photos' and name = any (p_paths)$$;
grant execute on function pg_temp.visible(text[]) to public;
-- c1 orders a Pabili (as the database owner; the RPCs check the caller from the claims).
create function pg_temp.order_(p_desc text, p_kind text default 'pabili') returns void language plpgsql as $$
declare v_q uuid;
begin
  perform pg_temp.as_('c1');
  select id into v_q from public.quote_delivery('bogo-city', p_kind, 124.0, 11.059, 124.0, 11.05, 30000);
  if p_kind = 'pabili' then
    perform public.create_errand_v2(v_q, 'rider_fronts_cod', 30000, 'Plaza', p_desc);
  else
    perform public.create_errand_v2(v_q, 'customer_paid_seller', 0, 'Plaza', p_desc);
  end if;
end $$;
grant execute on function pg_temp.order_(text, text) to public;

select pg_temp.order_('ip main');
select pg_temp.order_('ip other');

-- 1. Privileges --------------------------------------------------------------------------------------------
select ok(has_function_privilege('authenticated', 'public.customer_attach_item_photos(uuid, text[])', 'execute')
          and not has_function_privilege('anon', 'public.customer_attach_item_photos(uuid, text[])', 'execute'),
  'customers attach through the RPC; anon cannot');
select ok(not has_table_privilege('authenticated', 'public.errand_item_photos', 'insert')
          and not has_table_privilege('authenticated', 'public.errand_item_photos', 'update')
          and not has_table_privilege('authenticated', 'public.errand_item_photos', 'delete')
          and not has_table_privilege('service_role', 'public.errand_item_photos', 'insert'),
  'no client writes the table directly');
select is((select public from storage.buckets where id = 'errand-item-photos'), false, 'the bucket is private');

-- 2. Uploads: only into your own folder ----------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_('c1');
select lives_ok($$insert into storage.objects (bucket_id, name, owner_id, metadata) values
  ('errand-item-photos', pg_temp.path('c1', 'a.jpg'), pg_temp.u('c1')::text, '{"mimetype":"image/jpeg"}'),
  ('errand-item-photos', pg_temp.path('c1', 'b.jpg'), pg_temp.u('c1')::text, '{"mimetype":"image/jpeg"}'),
  ('errand-item-photos', pg_temp.path('c1', 'c.jpg'), pg_temp.u('c1')::text, '{"mimetype":"image/jpeg"}'),
  ('errand-item-photos', pg_temp.path('c1', 'd.jpg'), pg_temp.u('c1')::text, '{"mimetype":"image/jpeg"}'),
  ('errand-item-photos', pg_temp.path('c1', 'doc.pdf'), pg_temp.u('c1')::text, '{"mimetype":"application/pdf"}')$$,
  'the customer uploads to their own folder');
select throws_ok($$insert into storage.objects (bucket_id, name, owner_id)
  values ('errand-item-photos', pg_temp.path('c2', 'x.jpg'), pg_temp.u('c1')::text)$$,
  '42501', null, 'not into someone else''s folder');
select pg_temp.as_('c2');
select lives_ok($$insert into storage.objects (bucket_id, name, owner_id, metadata)
  values ('errand-item-photos', pg_temp.path('c2', 'mine.jpg'), pg_temp.u('c2')::text, '{"mimetype":"image/jpeg"}')$$,
  'another customer uploads their own');
select is(pg_temp.visible(array[pg_temp.path('c1', 'a.jpg')]), 0, 'and can''t see the first customer''s');
select lives_ok($$insert into storage.objects (bucket_id, name, owner_id, metadata)
  select 'errand-item-photos', pg_temp.path('c2', 'n' || i || '.jpg'), pg_temp.u('c2')::text, '{"mimetype":"image/jpeg"}'
  from generate_series(1, 9) as i$$,
  'up to 10 uploads can wait to be attached');
select is(public.item_photo_uploads_pending(), 10, 'all 10 are counted as waiting');
select throws_ok($$insert into storage.objects (bucket_id, name, owner_id)
  values ('errand-item-photos', pg_temp.path('c2', 'n11.jpg'), pg_temp.u('c2')::text)$$,
  '42501', null, 'an 11th waiting upload is refused');
select throws_ok($$insert into storage.objects (bucket_id, name, owner_id)
  values ('errand-item-photos', pg_temp.path('c1', 'owner.jpg'), pg_temp.u('c2')::text)$$,
  '42501', null, 'an upload can''t be recorded as someone else''s');
reset role;
set local role anon;
select throws_ok('select count(*) from public.errand_item_photos', '42501', null, 'signed-out users read nothing');
reset role;
set local role authenticated;

-- 3. Attach --------------------------------------------------------------------------------------------------
select throws_like(format('select public.customer_attach_item_photos(%L, %L)', pg_temp.eid('ip main'),
    array[pg_temp.path('c2', 'mine.jpg')]),
  '%errand not found%', 'only the errand''s customer attaches');
select pg_temp.as_('c1');
select throws_ok(format('select public.customer_attach_item_photos(%L, %L)', pg_temp.eid('ip main'),
    array[pg_temp.path('c1', 'a.jpg'), pg_temp.path('c1', 'b.jpg'), pg_temp.path('c1', 'c.jpg'), pg_temp.path('c1', 'd.jpg')]),
  '22023', null, 'at most 3');
select throws_ok(format('select public.customer_attach_item_photos(%L, %L)', pg_temp.eid('ip main'), '{}'::text[]),
  '22023', null, 'at least 1');
select throws_ok(format('select public.customer_attach_item_photos(%L, %L)', pg_temp.eid('ip main'),
    array[pg_temp.path('c1', 'a.jpg'), pg_temp.path('c1', 'a.jpg')]),
  '22023', null, 'not the same photo twice');
select throws_ok(format('select public.customer_attach_item_photos(%L, %L)', pg_temp.eid('ip main'),
    array[pg_temp.path('c2', 'mine.jpg')]),
  '22023', null, 'not a photo from another folder');
select throws_like(format('select public.customer_attach_item_photos(%L, %L)', pg_temp.eid('ip main'),
    array[pg_temp.path('c1', 'missing.jpg')]),
  '%didn''t upload%', 'not a photo that isn''t there');
select throws_like(format('select public.customer_attach_item_photos(%L, %L)', pg_temp.eid('ip main'),
    array[pg_temp.path('c1', 'doc.pdf')]),
  '%isn''t supported%', 'only images');
select is((select array_agg(position order by position) from public.customer_attach_item_photos(pg_temp.eid('ip main'),
    array[pg_temp.path('c1', 'a.jpg'), pg_temp.path('c1', 'b.jpg')])),
  array[1, 2]::smallint[], 'two photos attached, in order');
select is((select count(*)::int from public.customer_attach_item_photos(pg_temp.eid('ip main'),
    array[pg_temp.path('c1', 'a.jpg'), pg_temp.path('c1', 'b.jpg')])),
  2, 'a retry with the same photos returns them');
select throws_like(format('select public.customer_attach_item_photos(%L, %L)', pg_temp.eid('ip main'),
    array[pg_temp.path('c1', 'c.jpg')]),
  '%already attached%', 'attached once');
select throws_like(format('select public.customer_attach_item_photos(%L, %L)', pg_temp.eid('ip other'),
    array[pg_temp.path('c1', 'a.jpg')]),
  '%another order%', 'a photo belongs to one order');

-- 4. Delete: only an unattached photo ------------------------------------------------------------------------
-- The Storage API sets this before its own delete; SQL deletes are otherwise refused outright. RLS still applies.
select set_config('storage.allow_delete_query', 'true', true);
delete from storage.objects where bucket_id = 'errand-item-photos' and name = pg_temp.path('c1', 'c.jpg');
select is(pg_temp.visible(array[pg_temp.path('c1', 'c.jpg')]), 0, 'the customer removes a photo not yet attached');
delete from storage.objects where bucket_id = 'errand-item-photos' and name = pg_temp.path('c1', 'a.jpg');
select is(pg_temp.visible(array[pg_temp.path('c1', 'a.jpg')]), 1, 'an attached photo stays');

-- 5. Who sees them -------------------------------------------------------------------------------------------
select is((select count(*)::int from public.errand_item_photos where errand_id = pg_temp.eid('ip main')), 2,
  'the customer sees their photos');
select pg_temp.as_('d1');
select is((select count(*)::int from public.errand_item_photos where errand_id = pg_temp.eid('ip main')), 0,
  'a rider not picked sees no rows');
select is(pg_temp.visible(array[pg_temp.path('c1', 'a.jpg'), pg_temp.path('c1', 'b.jpg')]), 0, 'nor the files');
select pg_temp.as_('c1');
select public.customer_select_rider(pg_temp.eid('ip main'), pg_temp.u('d1'));
select pg_temp.as_('d1');
select is((select count(*)::int from public.errand_item_photos where errand_id = pg_temp.eid('ip main')), 2,
  'the picked rider sees them before accepting');
select is(pg_temp.visible(array[pg_temp.path('c1', 'a.jpg'), pg_temp.path('c1', 'b.jpg')]), 2, 'and opens the files');
select is(pg_temp.visible(array[pg_temp.path('c1', 'd.jpg')]), 0, 'but not the customer''s other uploads');
select pg_temp.as_('d2');
select is((select count(*)::int from public.errand_item_photos where errand_id = pg_temp.eid('ip main')), 0,
  'another rider sees nothing');
select is(pg_temp.visible(array[pg_temp.path('c1', 'a.jpg')]), 0, 'nor opens the files');
select pg_temp.as_('d1');
select public.rider_accept_errand(pg_temp.eid('ip main'));
select is((select count(*)::int from public.errand_item_photos where errand_id = pg_temp.eid('ip main')), 2,
  'the rider keeps them once accepted');
select pg_temp.as_('c2');
select is((select count(*)::int from public.errand_item_photos where errand_id = pg_temp.eid('ip main')), 0,
  'another customer sees nothing');

-- 6. Only before a rider accepts; Pabili only ---------------------------------------------------------------
select pg_temp.as_('c1');
select throws_like(format('select public.customer_attach_item_photos(%L, %L)', pg_temp.eid('ip main'),
    array[pg_temp.path('c1', 'd.jpg')]),
  '%before a rider accepts%', 'not once a rider has accepted');
reset role;
select pg_temp.order_('ip parcel', 'padeliver');
set local role authenticated;
select pg_temp.as_('c1');
select throws_like(format('select public.customer_attach_item_photos(%L, %L)', pg_temp.eid('ip parcel'),
    array[pg_temp.path('c1', 'd.jpg')]),
  '%Pabili%', 'not on a Padeliver');

-- 7. While the picked rider decides; a declined rider loses them ------------------------------------------
reset role;
select pg_temp.as_('c1');
select public.customer_select_rider(pg_temp.eid('ip other'), pg_temp.u('d2'));
select is((select status::text from public.errands where id = pg_temp.eid('ip other')), 'awaiting_confirm',
  'the rider hasn''t answered yet');
select lives_ok(format('select public.customer_attach_item_photos(%L, %L)', pg_temp.eid('ip other'),
    array[pg_temp.path('c1', 'd.jpg')]),
  'photos can still be added while the picked rider decides');
select pg_temp.as_('d2');
select public.rider_decline_errand(pg_temp.eid('ip other'), 'Too far for me');
set local role authenticated;
select is((select count(*)::int from public.errand_item_photos where errand_id = pg_temp.eid('ip other')), 0,
  'after declining, the rider no longer sees them');
select is(pg_temp.visible(array[pg_temp.path('c1', 'd.jpg')]), 0, 'nor opens the file');
reset role;

select * from finish();
rollback;
