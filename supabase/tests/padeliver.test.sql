-- P8 — Padeliver end to end + seller-paid proof (F3.1, F3.4) — run with: pnpm test:db
-- Rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

-- Fixtures: a1 admin, c1 customer, c2 other customer, r1 rider, r2 other rider -----------------
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at) values
  ('00000000-0000-4000-8000-000000000ba1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000101', now()),
  ('00000000-0000-4000-8000-000000000bc1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000102', now()),
  ('00000000-0000-4000-8000-000000000bc2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000103', now()),
  ('00000000-0000-4000-8000-000000000bd1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000104', now()),
  ('00000000-0000-4000-8000-000000000bd2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000105', now());
update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-000000000ba1';
-- F7.5: a change needs a reason, the current version and the zone name; a fare equal to the one
-- in force is refused, and on a fresh database this setup fare already is it, so that refusal is skipped.
do $fare$ begin
  perform public.admin_set_zone_fare('00000000-0000-4000-8000-000000000ba1', z.id,
    '{"pricing_model":"flat","base_fee_centavos":5500,"no_store_fee_centavos":5500,"service_fee_bands":[{"over_centavos":0,"fee_centavos":1000}]}', 'test fare setup',
    (select c.id from public.zone_fare_config as c where c.zone_id = z.id order by c.created_at desc, c.id desc limit 1),
    z.name)
  from public.service_zones as z where z.slug = 'bogo-city';
exception when sqlstate 'P0001' then
  if sqlerrm <> 'This is the same as the current fare.' then raise; end if;
end $fare$;
update public.rider_presence set online = false;
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values
  ('00000000-0000-4000-8000-000000000bd1', 1, 'approved'),
  ('00000000-0000-4000-8000-000000000bd2', 2, 'approved');
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason) values
  ('00000000-0000-4000-8000-000000000bd1', 'adjustment', 100000, '00000000-0000-4000-8000-000000000bd1', 'test fixture credit'),
  ('00000000-0000-4000-8000-000000000bd2', 'adjustment', 100000, '00000000-0000-4000-8000-000000000bd2', 'test fixture credit');
-- r1 has no cash on hand: Padeliver needs none.
update public.rider_presence set
  online = true,
  zone_id = (select id from public.service_zones where slug = 'bogo-city'),
  declared_cash_centavos = 0,
  last_location = extensions.ST_SetSRID(extensions.ST_MakePoint(124.0, 11.051), 4326)::extensions.geography,
  last_location_at = now()
where rider_id in ('00000000-0000-4000-8000-000000000bd1', '00000000-0000-4000-8000-000000000bd2');

create function pg_temp.act_as(p_id text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.act_as(text) to public;
create function pg_temp.eid(p_desc text) returns uuid language sql security definer as
  'select id from public.errands where description = p_desc';
grant execute on function pg_temp.eid(text) to public;
-- Stands in for a Storage API upload by p_owner.
create function pg_temp.upload(p_path text, p_owner text, p_mime text default 'image/png')
returns void language sql security definer as
  $$insert into storage.objects (bucket_id, name, owner_id, metadata)
    values ('job-proofs', p_path, p_owner, jsonb_build_object('mimetype', p_mime))$$;
grant execute on function pg_temp.upload(text, text, text) to public;
create function pg_temp.dropoff_photo(p_errand uuid) returns void language sql security definer as
  $$select pg_temp.upload(p_errand || '/d.jpg', (select rider_id::text from public.errands where id = p_errand), 'image/jpeg')$$;
grant execute on function pg_temp.dropoff_photo(uuid) to public;
create function pg_temp.obj(p_path text) returns boolean language sql security definer as
  $$select exists (select 1 from storage.objects where bucket_id = 'job-proofs' and name = p_path)$$;
grant execute on function pg_temp.obj(text) to public;

-- 1. Privileges ----------------------------------------------------------------------------------
select ok(has_function_privilege('authenticated', 'public.customer_attach_seller_proof(uuid, text, text)', 'execute')
          and not has_function_privilege('anon', 'public.customer_attach_seller_proof(uuid, text, text)', 'execute'),
  'signed-in customers can attach a seller proof; signed-out users cannot');
select ok(not has_table_privilege('authenticated', 'public.errand_seller_proofs', 'insert')
          and not has_table_privilege('authenticated', 'public.errand_seller_proofs', 'update')
          and not has_table_privilege('service_role', 'public.errand_seller_proofs', 'insert'),
  'no direct writes to seller proofs');

-- 2. Quote and order -----------------------------------------------------------------------------
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-000000000bc1');
select throws_like($$select public.quote_delivery('bogo-city', 'padeliver', 124.0, 11.059, null, null)$$,
  '%pickup%', 'Padeliver needs a pickup pin');
create temp table q as select * from public.quote_delivery('bogo-city', 'padeliver', 124.0, 11.059, 124.0, 11.05, 50000);
select is((select service_fee_centavos from q), 0::bigint, 'no service fee on Padeliver, even with bands and a budget');
select ok((select fee_centavos > 0 from q), 'the delivery fee is quoted');
select throws_like($$select public.create_errand_v2((select id from q), 'rider_fronts_cod', 0, 'Blue gate', 'pd wrong mode')$$,
  '%customer_paid_seller%', 'Padeliver is always customer_paid_seller');
create temp table e as
  select * from public.create_errand_v2((select id from q), 'customer_paid_seller', 0, 'Blue gate', 'pd parcel',
    null, 'Lazada shop on Rizal St.');
select ok((select kind = 'padeliver' and estimated_goods_centavos = 0 and service_fee_centavos = 0
                  and pickup_location is not null and pickup_hint = 'Lazada shop on Rizal St.' from e),
  'the order keeps the pickup pin and note, with no goods and no service fee');

-- 3. Seller-paid proof -----------------------------------------------------------------------------
select throws_like(format('select public.customer_attach_seller_proof(%L)', pg_temp.eid('pd parcel')),
  '%screenshot or a note%', 'a proof needs a screenshot or a note');
select throws_like(format('select public.customer_attach_seller_proof(%L, null, %L)', pg_temp.eid('pd parcel'), repeat('x', 201)),
  '%200 characters%', 'the note is short');
select is((select note from public.customer_attach_seller_proof(pg_temp.eid('pd parcel'), null, '  Order #1234, under Maria  ')),
  'Order #1234, under Maria', 'a note alone is enough');
select lives_ok(format($f$insert into storage.objects (bucket_id, name) values ('job-proofs', %L)$f$,
    pg_temp.eid('pd parcel') || '/seller-direct.png'), 'the customer can upload into the errand folder before pickup');
select pg_temp.upload(pg_temp.eid('pd parcel') || '/seller.png', '00000000-0000-4000-8000-000000000bc1');
select pg_temp.upload(pg_temp.eid('pd parcel') || '/seller.gif', '00000000-0000-4000-8000-000000000bc1', 'image/gif');
select pg_temp.upload(pg_temp.eid('pd parcel') || '/not-mine.png', '00000000-0000-4000-8000-000000000bc2');
select throws_like(format('select public.customer_attach_seller_proof(%L, %L)', pg_temp.eid('pd parcel'), pg_temp.eid('pd parcel') || '/not-mine.png'),
  '%didn''t upload%', 'the screenshot must be the customer''s own upload');
select throws_like(format('select public.customer_attach_seller_proof(%L, %L)', pg_temp.eid('pd parcel'), pg_temp.eid('pd parcel') || '/seller.gif'),
  '%JPG or PNG%', 'only picture types');
select throws_like(format('select public.customer_attach_seller_proof(%L, %L)', pg_temp.eid('pd parcel'), gen_random_uuid() || '/seller.png'),
  '%errand folder%', 'the screenshot must be in this errand''s folder');
select ok((select storage_path is not null and mime_type = 'image/png' and note = 'Paid by GCash'
           from public.customer_attach_seller_proof(pg_temp.eid('pd parcel'), pg_temp.eid('pd parcel') || '/seller.png', 'Paid by GCash')),
  'a screenshot and a note replace the earlier proof');
select is((select count(*) from public.errand_seller_proofs where errand_id = pg_temp.eid('pd parcel')), 1::bigint, 'one proof per errand');
select pg_temp.act_as('00000000-0000-4000-8000-000000000bc2');
select throws_like(format('select public.customer_attach_seller_proof(%L, null, %L)', pg_temp.eid('pd parcel'), 'hi'),
  '%errand not found%', 'another customer cannot attach a proof');
select is((select count(*) from public.errand_seller_proofs where errand_id = pg_temp.eid('pd parcel')), 0::bigint,
  'or see it');
select throws_ok(format($f$insert into storage.objects (bucket_id, name) values ('job-proofs', %L)$f$,
    pg_temp.eid('pd parcel') || '/x.png'), '42501', null, 'or upload into its folder');

-- Replaced screenshots: the customer removes their own files, never anyone else's.
select pg_temp.act_as('00000000-0000-4000-8000-000000000bc1');
select pg_temp.upload(pg_temp.eid('pd parcel') || '/rider-owned.jpg', '00000000-0000-4000-8000-000000000bd1', 'image/jpeg');
set local storage.allow_delete_query = 'true';
delete from storage.objects where bucket_id = 'job-proofs' and name in (
  pg_temp.eid('pd parcel') || '/seller.gif', pg_temp.eid('pd parcel') || '/rider-owned.jpg', pg_temp.eid('pd parcel') || '/not-mine.png');
select ok(not pg_temp.obj(pg_temp.eid('pd parcel') || '/seller.gif'), 'the customer can remove a screenshot they uploaded');
select ok(pg_temp.obj(pg_temp.eid('pd parcel') || '/rider-owned.jpg') and pg_temp.obj(pg_temp.eid('pd parcel') || '/not-mine.png'),
  'but not files someone else uploaded');

-- Only Padeliver, only before pickup.
create temp table qp as select * from public.quote_delivery('bogo-city', 'pabili', 124.0, 11.059, 124.0, 11.05, 30000);
select public.create_errand_v2((select id from qp), 'rider_fronts_cod', 30000, 'Plaza', 'pd pabili');
select throws_like(format('select public.customer_attach_seller_proof(%L, null, %L)', pg_temp.eid('pd pabili'), 'hi'),
  '%Only Padeliver%', 'a Pabili errand takes no seller proof');
select throws_ok(format($f$insert into storage.objects (bucket_id, name) values ('job-proofs', %L)$f$,
    pg_temp.eid('pd pabili') || '/x.png'), '42501', null, 'and its customer cannot upload one into its folder');
select public.customer_cancel_errand(pg_temp.eid('pd pabili'));
create temp table q2 as select * from public.quote_delivery('bogo-city', 'padeliver', 124.0, 11.059, 124.0, 11.05, 50000);
select public.create_errand_v2((select id from q2), 'customer_paid_seller', 0, 'Blue gate', 'pd cancelled');
select public.customer_cancel_errand(pg_temp.eid('pd cancelled'));
select throws_like(format('select public.customer_attach_seller_proof(%L, null, %L)', pg_temp.eid('pd cancelled'), 'hi'),
  '%cancelled%', 'a cancelled errand takes no seller proof');
select throws_ok(format($f$insert into storage.objects (bucket_id, name) values ('job-proofs', %L)$f$,
    pg_temp.eid('pd cancelled') || '/x.png'), '42501', null, 'or uploads');

-- 4. Rider flow: no cash needed, pickup, delivery fee only at the door ---------------------------------
select pg_temp.act_as('00000000-0000-4000-8000-000000000bc1');
select public.customer_select_rider(pg_temp.eid('pd parcel'), '00000000-0000-4000-8000-000000000bd1');
select pg_temp.act_as('00000000-0000-4000-8000-000000000bd1');
select is((select count(*) from public.errand_seller_proofs where errand_id = pg_temp.eid('pd parcel')), 1::bigint,
  'the picked rider sees the seller proof');
select pg_temp.act_as('00000000-0000-4000-8000-000000000bd2');
select is((select count(*) from public.errand_seller_proofs where errand_id = pg_temp.eid('pd parcel')), 0::bigint,
  'a rider who was not picked cannot see the proof');
select is((select count(*) from storage.objects where bucket_id = 'job-proofs' and name like pg_temp.eid('pd parcel') || '/%'),
  0::bigint, 'or open its files');
select pg_temp.act_as('00000000-0000-4000-8000-000000000bd1');
select is((select status from public.rider_accept_errand(pg_temp.eid('pd parcel'))), 'confirmed',
  'a rider with no cash on hand can accept a Padeliver');
select throws_like(format('select public.rider_advance_errand(%L, %L)', pg_temp.eid('pd parcel'), 'purchasing'),
  '%invalid status transition%', 'Padeliver has no shopping step');
select is((select status from public.rider_advance_errand(pg_temp.eid('pd parcel'), 'picking_up')), 'picking_up', 'rider heads to the pickup');
select pg_temp.act_as('00000000-0000-4000-8000-000000000bc1');
select throws_like(format('select public.customer_attach_seller_proof(%L, null, %L)', pg_temp.eid('pd parcel'), 'late'),
  '%already picked it up%', 'the proof is fixed once the rider is picking up');
select throws_ok(format($f$insert into storage.objects (bucket_id, name) values ('job-proofs', %L)$f$,
    pg_temp.eid('pd parcel') || '/late.png'), '42501', null, 'and no more customer uploads');
select pg_temp.act_as('00000000-0000-4000-8000-000000000bd1');
select is((select status from public.rider_advance_errand(pg_temp.eid('pd parcel'), 'in_transit')), 'in_transit',
  'picked up, no receipt needed');
select pg_temp.dropoff_photo(pg_temp.eid('pd parcel'));
select public.rider_submit_dropoff_proof(pg_temp.eid('pd parcel'), pg_temp.eid('pd parcel') || '/d.jpg', 'image/jpeg');
select throws_like(format('select public.rider_settle_errand(%L, %s)', pg_temp.eid('pd parcel'), (select delivery_fee_centavos from e) - 1),
  '%below the amount due%', 'short of the delivery fee is refused');
select is((select status from public.rider_settle_errand(pg_temp.eid('pd parcel'), (select delivery_fee_centavos from e))),
  'delivered', 'the delivery fee alone settles it');
reset role;
select is((select goods_centavos from public.errand_settlements where errand_id = pg_temp.eid('pd parcel')), 0::bigint,
  'no goods in the settlement');

select * from finish();
rollback;
