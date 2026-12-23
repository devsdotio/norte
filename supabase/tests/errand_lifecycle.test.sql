-- F2.1–F2.6, F5.1–F5.2, F6.1 regression — run with: pnpm test:db
-- Locks in the errand flow so later slices (Realtime, vehicles, busy riders)
-- cannot change it by accident. Rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

-- match_riders_nearby is internal since 20251219090000; its matching rules are still checked here, as the database runs it.
create function pg_temp.match_riders_nearby(p_zone_slug text, p_lng double precision, p_lat double precision, p_kind text,
  p_settlement_mode text default 'rider_fronts_cod', p_estimated_goods_centavos bigint default 0,
  p_radius_meters double precision default 8000, p_limit integer default 20, p_delivery_fee_centavos bigint default null)
returns table (rider_id uuid, vehicle_tier smallint, distance_meters double precision, available_float_centavos bigint,
  pabili_enabled boolean, padeliver_enabled boolean)
language sql security definer as $mr$
  select * from public.match_riders_nearby(p_zone_slug, p_lng, p_lat, p_kind, p_settlement_mode, p_estimated_goods_centavos,
    p_radius_meters, p_limit, p_delivery_fee_centavos)
$mr$;
grant execute on function pg_temp.match_riders_nearby(text, double precision, double precision, text, text, bigint, double precision, integer, bigint) to public;

-- Stands in for the rider's Storage upload of the receipt photo (rider_submit_receipt checks it, 20251219090000).
create function pg_temp.receipt_photo(p_errand uuid) returns text language plpgsql security definer as $rp$
begin
  insert into storage.objects (bucket_id, name, owner_id, metadata)
  select 'errand-receipts', p_errand || '/r.jpg', (select e.rider_id from public.errands as e where e.id = p_errand)::text,
         '{"mimetype":"image/jpeg"}'
  where not exists (select 1 from storage.objects as o where o.bucket_id = 'errand-receipts' and o.name = p_errand || '/r.jpg');
  return p_errand || '/r.jpg';
end $rp$;
grant execute on function pg_temp.receipt_photo(uuid) to public;

-- create_errand is service_role only since 20251204180000 (ADR-031). Tests still use it as a
-- shortcut: this wrapper runs it as service_role; auth.uid() is still the acting customer.
create function pg_temp.create_errand(
  p_zone_slug text, p_kind text, p_settlement_mode text, p_estimated_goods_centavos bigint,
  p_dropoff_landmark text, p_description text default null, p_category text default null,
  p_pickup_hint text default null, p_cargo_size text default null, p_requires_advance_payment boolean default false
) returns public.errands language sql security definer as $w$
  select public.create_errand(p_zone_slug, p_kind, p_settlement_mode, p_estimated_goods_centavos,
    p_dropoff_landmark, p_description, p_category, p_pickup_hint, p_cargo_size, p_requires_advance_payment);
$w$;
alter function pg_temp.create_errand(text, text, text, bigint, text, text, text, text, text, boolean) owner to service_role;
grant execute on function pg_temp.create_errand(text, text, text, bigint, text, text, text, text, text, boolean) to public;

-- Fixtures: r1/r2 approved riders, c1/c2 customers -----------------------------
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at) values
  ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000011', now()),
  ('00000000-0000-4000-8000-0000000000d2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000012', now()),
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000013', now()),
  ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000014', now()),
  ('00000000-0000-4000-8000-0000000000a5', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000015', now());
update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-0000000000a5';
-- Bogo charges a known flat ₱55 here: ops may have changed the live fare on a
-- hosted project (rolled back).
-- F7.5: a change needs a reason, the current version and the zone name; a fare equal to the one
-- in force is refused, and on a fresh database this setup fare already is it, so that refusal is skipped.
do $fare$ begin
  perform public.admin_set_zone_fare('00000000-0000-4000-8000-0000000000a5', z.id,
    '{"pricing_model":"flat","base_fee_centavos":5500,"no_store_fee_centavos":5500}', 'test fare setup',
    (select c.id from public.zone_fare_config as c where c.zone_id = z.id order by c.created_at desc, c.id desc limit 1),
    z.name)
  from public.service_zones as z where z.slug = 'bogo-city';
exception when sqlstate 'P0001' then
  if sqlerrm <> 'This is the same as the current fare.' then raise; end if;
end $fare$;
-- Data already on this database must not show up in counts (rolled back).
update public.rider_presence set online = false;
update public.errands set confirm_expires_at = null where confirm_expires_at is not null;
-- Fixture (F1.2, 20251206100000): customer e1 already has 2 delivered errands, so the
-- new-customer goods cap (₱300 COD Pabili) does not apply to the ₱1,000 budget below.
insert into public.errands (zone_id, customer_id, kind, status, settlement_mode, dropoff_landmark)
select z.id, '00000000-0000-4000-8000-0000000000e1', 'padeliver', 'delivered', 'customer_paid_seller', 'test fixture history'
from public.service_zones as z, generate_series(1, 2)
where z.slug = 'bogo-city';
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values
  ('00000000-0000-4000-8000-0000000000d1', 2, 'approved'),
  ('00000000-0000-4000-8000-0000000000d2', 1, 'approved');
-- Fixture (ADR-028, 20251204170000): test riders get ₱1,000 of commission credit to go online and accept.
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason)
select rp.profile_id, 'adjustment', 100000, rp.profile_id, 'test fixture credit'
from public.rider_profiles as rp
where rp.profile_id::text like '00000000-0000-4000-8000-%'
  and not exists (select 1 from public.rider_credit_ledger as l where l.rider_id = rp.profile_id);

-- ADR-031 (20251204190000): settling needs a drop-off photo; this stands in for the upload + RPC.
create function pg_temp.dropoff_photo(p_errand uuid) returns void language sql security definer as
  $$insert into public.job_proofs (job_kind, job_id, kind, rider_id, storage_path, mime_type)
    select 'errand', e.id, 'dropoff', e.rider_id, e.id || '/d.jpg', 'image/jpeg' from public.errands as e where e.id = p_errand$$;
grant execute on function pg_temp.dropoff_photo(uuid) to public;
create function pg_temp.act_as(p_id text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.act_as(text) to public;

-- 'id' lookups by description keep the assertions readable.
create function pg_temp.eid(p_desc text) returns uuid language sql security definer as
  'select id from public.errands where description = p_desc';
grant execute on function pg_temp.eid(text) to public;

set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000000d1');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);

-- 1. Declared cash and tier cap (F6.1) -------------------------------------------
select throws_ok($$select public.rider_update_declared_cash(150001)$$, 'P0001', null, 'tier 2 cannot declare above 1,500');
select throws_ok($$select public.rider_update_declared_cash(-1)$$, 'P0001', null, 'cash cannot be negative');
select is((select declared_cash_centavos from public.rider_update_declared_cash(150000)), 150000::bigint, 'tier 2 declares exactly the cap');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000d2');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select throws_ok($$select public.rider_update_declared_cash(50001)$$, 'P0001', null, 'tier 1 cannot declare above 500');
select public.rider_update_declared_cash(50000);

-- 2. Create and match (F2.1, F2.2, F5.2) ------------------------------------------
select pg_temp.act_as('00000000-0000-4000-8000-0000000000e1');
select is((select status from pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 100000, 'Plaza', 'main errand')), 'awaiting_rider', 'a new errand waits for a rider');
select is((select delivery_fee_centavos from public.errands where description = 'main errand'), 5500::bigint, 'fee comes from the zone, not the client');
select throws_ok($$select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 0, 'Plaza', 'no budget')$$, 'P0001', null, 'pabili needs a budget');
select throws_ok($$select pg_temp.create_errand('nowhere', 'pabili', 'rider_fronts_cod', 1000, 'Plaza', 'bad zone')$$, 'P0001', null, 'unknown zone refused');
select throws_ok($$select pg_temp.create_errand('bogo-city', 'padeliver', 'rider_fronts_cod', 0, 'Plaza')$$, 'P0001', null, 'padeliver must be paid to the seller');
select is(
  (select array_agg(rider_id) from pg_temp.match_riders_nearby('bogo-city', 124.0, 11.05, 'pabili', 'rider_fronts_cod', 100000)),
  array['00000000-0000-4000-8000-0000000000d1'::uuid], 'only the rider with enough float is listed');
select is(
  (select count(*)::int from pg_temp.match_riders_nearby('bogo-city', 124.0, 11.05, 'pabili', 'rider_fronts_cod', 10000)),
  2, 'both riders are listed for a small budget');
select is(
  (select count(*)::int from pg_temp.match_riders_nearby('bogo-city', 125.0, 11.05, 'pabili', 'rider_fronts_cod', 10000)),
  0, 'far riders are not listed');

-- 3. Service toggles (F5.1) ---------------------------------------------------------
select pg_temp.act_as('00000000-0000-4000-8000-0000000000d1');
select public.rider_set_service_toggles(false, true);
select pg_temp.act_as('00000000-0000-4000-8000-0000000000e1');
select is(
  (select count(*)::int from pg_temp.match_riders_nearby('bogo-city', 124.0, 11.05, 'pabili', 'rider_fronts_cod', 100000)),
  0, 'pabili off hides the rider');
select throws_ok(
  $$select public.customer_select_rider(pg_temp.eid('main errand'), '00000000-0000-4000-8000-0000000000d1')$$,
  'P0001', null, 'pabili off cannot be picked either');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000d1');
select public.rider_set_service_toggles(true, true);

-- 4. Pick rules (F2.2) ----------------------------------------------------------------
select pg_temp.act_as('00000000-0000-4000-8000-0000000000e2');
select throws_ok(
  $$select public.customer_select_rider(pg_temp.eid('main errand'), '00000000-0000-4000-8000-0000000000d1')$$,
  'P0001', null, 'cannot pick for someone else''s errand');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000e1');
select throws_ok(
  $$select public.customer_select_rider(pg_temp.eid('main errand'), '00000000-0000-4000-8000-0000000000d2')$$,
  'P0001', null, 'rider without enough float cannot be picked');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000d1');
select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 1000, 'Plaza', 'own errand');
select throws_ok(
  $$select public.customer_select_rider(pg_temp.eid('own errand'), '00000000-0000-4000-8000-0000000000d1')$$,
  'P0001', null, 'a rider cannot take their own errand');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000e1');
select is(
  (select status from public.customer_select_rider(pg_temp.eid('main errand'), '00000000-0000-4000-8000-0000000000d1')),
  'awaiting_confirm', 'pick waits for the rider');
select ok(
  (select confirm_expires_at = now() + interval '300 seconds' from public.errands where description = 'main errand'),
  'rider has 5 minutes to confirm');

-- 5. One active errand per rider, from the pick on ------------------------------------
select pg_temp.act_as('00000000-0000-4000-8000-0000000000e2');
select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 1000, 'Port', 'second errand');
select throws_ok(
  $$select public.customer_select_rider(pg_temp.eid('second errand'), '00000000-0000-4000-8000-0000000000d1')$$,
  'P0001', null, 'a picked rider cannot be picked again');
reset role;
select throws_ok(
  $$update public.errands set rider_id = '00000000-0000-4000-8000-0000000000d1', status = 'confirmed' where description = 'second errand'$$,
  '23505', null, 'the database itself refuses a second active errand');
set local role authenticated;

-- 6. Visibility -------------------------------------------------------------------------
select is((select count(*)::int from public.errands where description = 'main errand'), 0, 'another customer cannot see the errand');
select throws_ok(
  $$update public.errands set status = 'delivered'$$,
  '42501', null, 'errands are not client-writable');
select throws_ok($$update public.rider_presence set declared_cash_centavos = 1$$, '42501', null, 'presence is not client-writable');
select is((select count(*)::int from public.rider_presence), 0, 'customers cannot read rider presence rows');

-- 7. Decline and timeout (F2.3) -----------------------------------------------------------
select pg_temp.act_as('00000000-0000-4000-8000-0000000000d2');
select throws_ok($$select public.rider_accept_errand(pg_temp.eid('main errand'))$$, 'P0001', null, 'a rider who was not picked cannot accept');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000d1');
select is((select status from public.rider_decline_errand(pg_temp.eid('main errand'))), 'awaiting_rider', 'decline returns it to the customer');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000e1');
select is(
  (select status from public.customer_select_rider(pg_temp.eid('main errand'), '00000000-0000-4000-8000-0000000000d1')),
  'awaiting_confirm', 'customer can pick again after a decline');
reset role;
update public.errands set confirm_expires_at = now() - interval '1 second' where description = 'main errand';
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000000d1');
select throws_ok($$select public.rider_accept_errand(pg_temp.eid('main errand'))$$, 'P0001', null, 'cannot accept after the window');
reset role;
select is(public.expire_stale_rider_confirms(), 1, 'the sweep expires the stale pick');
select is((select status from public.errands where description = 'main errand'), 'awaiting_rider', 'expired pick returns to the customer');
set local role authenticated;

-- 8. Accept, shop, receipt, settle (F2.3, F2.5, F2.6) ---------------------------------------
select pg_temp.act_as('00000000-0000-4000-8000-0000000000e1');
select public.customer_select_rider(pg_temp.eid('main errand'), '00000000-0000-4000-8000-0000000000d1');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000d1');
select is((select status from public.rider_accept_errand(pg_temp.eid('main errand'))), 'confirmed', 'rider accepts');
select is((select reserved_float_centavos from public.rider_presence), 110000::bigint, 'accept reserves 110% of the goods');
select throws_ok($$select public.rider_update_declared_cash(100000)$$, 'P0001', null, 'cash cannot drop below what is reserved');
select throws_ok($$select public.rider_accept_errand(pg_temp.eid('main errand'))$$, 'P0001', null, 'cannot accept twice');
select throws_ok($$select public.rider_advance_errand(pg_temp.eid('main errand'), 'in_transit')$$, 'P0001', null, 'cannot skip shopping');
select is((select status from public.rider_advance_errand(pg_temp.eid('main errand'), 'purchasing')), 'purchasing', 'rider starts shopping');
select throws_ok(
  $$select public.rider_submit_receipt(pg_temp.eid('main errand'), 'somewhere-else/r.jpg', 'image/jpeg', 90000)$$,
  'P0001', null, 'receipt photo must belong to this errand');
select is(
  (select status from public.rider_submit_receipt(pg_temp.eid('main errand'), pg_temp.receipt_photo(pg_temp.eid('main errand')), 'image/jpeg', 90000)),
  'in_transit', 'receipt moves the errand to in transit');
select throws_ok($$select public.rider_advance_errand(pg_temp.eid('main errand'), 'delivered')$$, 'P0001', null, 'delivered only happens through settlement');
select pg_temp.dropoff_photo(pg_temp.eid('main errand'));
select throws_ok($$select public.rider_settle_errand(pg_temp.eid('main errand'), 95499)$$, 'P0001', null, 'short cash refused');
select is((select status from public.rider_settle_errand(pg_temp.eid('main errand'), 100000, 1000)), 'delivered', 'settlement delivers');
select is((select reserved_float_centavos from public.rider_presence), 0::bigint, 'settlement releases the float');
select results_eq(
  $$select goods_centavos, delivery_fee_centavos, tip_centavos, commission_centavos, change_centavos from public.errand_settlements$$,
  $$values (90000::bigint, 5500::bigint, 0::bigint, 660::bigint, 4500::bigint)$$,
  'settlement uses the receipt total and 12% of the fee only');
select throws_ok($$select public.rider_settle_errand(pg_temp.eid('main errand'), 100000)$$, 'P0001', null, 'cannot settle twice');

-- 9. Free again, then cancel after the rider accepts (before shopping) ----------------------------------------------------------
select pg_temp.act_as('00000000-0000-4000-8000-0000000000e2');
select is(
  (select status from public.customer_select_rider(pg_temp.eid('second errand'), '00000000-0000-4000-8000-0000000000d1')),
  'awaiting_confirm', 'a rider is free after delivering');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000d1');
select public.rider_accept_errand(pg_temp.eid('second errand'));
select pg_temp.act_as('00000000-0000-4000-8000-0000000000e1');
select throws_ok($$select public.cancel_active_errand(pg_temp.eid('second errand'))$$, 'P0001', null, 'a stranger cannot cancel');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000e2');
select is((select status from public.cancel_active_errand(pg_temp.eid('second errand'))), 'cancelled', 'customer cancels mid-trip');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000d1');
select is((select reserved_float_centavos from public.rider_presence), 0::bigint, 'cancel releases the float');
select is((select status from public.customer_cancel_errand(pg_temp.eid('own errand'))), 'cancelled', 'an unpicked errand can be cancelled');

-- 10. Audit trail and location -------------------------------------------------------------------
select is(
  (select array_agg(to_status order by created_at, id) @> array['awaiting_rider', 'awaiting_confirm', 'confirmed', 'purchasing', 'in_transit', 'delivered']
   from public.errand_status_events where errand_id = pg_temp.eid('main errand')),
  true, 'every step is in the audit trail');
select lives_ok($$select public.rider_update_location(124.01, 11.06)$$, 'online rider updates location');
select public.rider_set_online(false);
select throws_ok($$select public.rider_update_location(124.0, 11.05)$$, 'P0001', null, 'offline rider shares no location');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000e1');
select ok(
  not exists (
    select 1 from pg_temp.match_riders_nearby('bogo-city', 124.0, 11.05, 'pabili', 'rider_fronts_cod', 1000)
    where rider_id = '00000000-0000-4000-8000-0000000000d1'),
  'offline rider is not listed');

reset role;
select is(
  (select count(*)::int from cron.job where jobname = 'expire-stale-rider-confirms' and schedule = '* * * * *' and active),
  1, 'the stale-pick sweep runs every minute');

select * from finish();
rollback;
