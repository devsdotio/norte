-- Audit fixes 2026-12-21: 20260103093000_audit_rider_safety_fixes.sql and 20260103100000_cancel_case_cash_restore.sql.
--   1. customer_match_riders never shows a rider's cash, nor the caller's own rider account.
--   2. Fastest rider never offers an order to its own customer, and rider_accept_offer refuses one.
--   3. A rider-fronts-COD Pabili can't skip the receipt (purchasing → in_transit only via rider_submit_receipt).
--   4. A "to settle" goods case caps "paid back" and gives back the rider's declared cash when it should.
-- Run with: pnpm test:db. Rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();
-- Customers here place several orders: treat them as past the new-customer rules (20251231090000).
update public.payment_settings set new_customer_until_delivered = 0 where id;

-- a1 admin · c1 customer who is also an approved rider · c2 customer · d1 rider
create function pg_temp.u(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000032' || p)::uuid
$$;
grant execute on function pg_temp.u(text) to public;
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at)
select pg_temp.u(x.k), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', x.phone, now()
from (values ('a1', '639990003201'), ('c1', '639990003202'), ('c2', '639990003203'), ('d1', '639990003204')) as x (k, phone);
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
  (pg_temp.u('c1'), 2, 'approved'), (pg_temp.u('d1'), 2, 'approved');
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason)
select pg_temp.u(k), 'adjustment', 100000, pg_temp.u(k), 'test fixture credit'
from unnest(array['c1', 'd1']) as k;
-- c1 (as a rider) is closest to the store pin, d1 next.
insert into public.rider_presence (rider_id)
select pg_temp.u(k) from unnest(array['c1', 'd1']) as k
on conflict (rider_id) do nothing;
update public.rider_presence set
  online = true,
  zone_id = (select id from public.service_zones where slug = 'bogo-city'),
  declared_cash_centavos = 150000,
  last_location = extensions.ST_SetSRID(extensions.ST_MakePoint(124.0, 11.05 + x.offset_deg), 4326)::extensions.geography,
  last_location_at = now()
from (values ('c1', 0.001), ('d1', 0.002)) as x (k, offset_deg)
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
create function pg_temp.status(p_desc text) returns text language sql security definer as
  'select status from public.errands where description = p_desc';
grant execute on function pg_temp.status(text) to public;
create function pg_temp.declared() returns bigint language sql security definer as
  $$select declared_cash_centavos from public.rider_presence where rider_id = pg_temp.u('d1')$$;
grant execute on function pg_temp.declared() to public;
create function pg_temp.case_for(p_desc text) returns public.errand_cancel_cases language sql security definer as
  'select * from public.errand_cancel_cases where errand_id = pg_temp.eid(p_desc)';
grant execute on function pg_temp.case_for(text) to public;
create function pg_temp.offered(p_desc text) returns uuid[] language sql security definer as
  $$select coalesce(array_agg(rider_id order by rider_id), '{}') from public.job_offers
    where job_kind = 'errand' and job_id = pg_temp.eid(p_desc)$$;
grant execute on function pg_temp.offered(text) to public;
-- Stands in for the rider's Storage upload of the receipt photo (rider_submit_receipt checks it).
create function pg_temp.receipt_photo(p_errand uuid) returns text language plpgsql security definer as $rp$
begin
  insert into storage.objects (bucket_id, name, owner_id, metadata)
  select 'errand-receipts', p_errand || '/r.jpg', (select e.rider_id from public.errands as e where e.id = p_errand)::text,
         '{"mimetype":"image/jpeg"}'
  where not exists (select 1 from storage.objects as o where o.bucket_id = 'errand-receipts' and o.name = p_errand || '/r.jpg');
  return p_errand || '/r.jpg';
end $rp$;
grant execute on function pg_temp.receipt_photo(uuid) to public;
-- An order with a ₱300 item budget; store pin at the riders' origin (124.0, 11.05).
create function pg_temp.order_(p_customer text, p_desc text, p_mode text) returns uuid language plpgsql as $$
declare v_q uuid;
begin
  perform pg_temp.as_(p_customer);
  select id into v_q from public.quote_delivery('bogo-city', 'pabili', 124.0, 11.059, 124.0, 11.05, 30000);
  return (public.create_errand_v2(v_q, p_mode, 30000, 'Plaza', p_desc)).id;
end $$;
grant execute on function pg_temp.order_(text, text, text) to public;
-- c2 orders, picks d1, d1 accepts and starts shopping.
create function pg_temp.shopping(p_desc text, p_mode text) returns void language plpgsql as $$
begin
  perform pg_temp.order_('c2', p_desc, p_mode);
  perform public.customer_select_rider(pg_temp.eid(p_desc), pg_temp.u('d1'));
  perform pg_temp.as_('d1');
  perform public.rider_accept_errand(pg_temp.eid(p_desc));
  perform public.rider_advance_errand(pg_temp.eid(p_desc), 'purchasing');
end $$;
grant execute on function pg_temp.shopping(text, text) to public;
create function pg_temp.ops_cancel(p_desc text) returns void language sql security definer as
  $$select public.admin_cancel_errand(pg_temp.u('a1'), pg_temp.eid(p_desc), 'Ops cancelled the job in this test')$$;
grant execute on function pg_temp.ops_cancel(text) to public;
create function pg_temp.resolve(p_desc text, p_outcome text, p_paid bigint) returns public.errand_cancel_cases
language sql security definer as
  $$select * from public.admin_resolve_cancel_case(pg_temp.u('a1'), (pg_temp.case_for(p_desc)).id, p_outcome, p_paid, null, false)$$;
grant execute on function pg_temp.resolve(text, text, bigint) to public;

-- 1. The rider list shows no rider cash and not the caller's own rider account ----------------------------
set local role authenticated;
select pg_temp.order_('c1', 'af cod', 'rider_fronts_cod');
select pg_temp.order_('c1', 'af store', 'customer_paid_seller');
select pg_temp.as_('c1');
select ok(pg_temp.u('d1') in (select rider_id from public.customer_match_riders(pg_temp.eid('af cod'))),
  'the customer sees nearby rider d1');
select ok(pg_temp.u('c1') not in (select rider_id from public.customer_match_riders(pg_temp.eid('af cod'))),
  'but never their own rider account');
select is((select array_agg(distinct available_float_centavos) from public.customer_match_riders(pg_temp.eid('af cod'))),
  array[30000::bigint], 'a cash order shows only the ₱300 the errand needs, not the rider''s ₱1,500');
select is((select array_agg(distinct available_float_centavos) from public.customer_match_riders(pg_temp.eid('af store'))),
  array[0::bigint], 'a pay-the-store order shows 0');

-- 2. Fastest rider never offers the order to its own customer ---------------------------------------------
select public.customer_request_fastest_rider(pg_temp.eid('af cod'));
select ok(pg_temp.u('d1') = any (pg_temp.offered('af cod')), 'd1 gets an offer');
select ok(not (pg_temp.u('c1') = any (pg_temp.offered('af cod'))),
  'the customer''s own rider account gets none, though it is closer');
reset role;
-- Even an offer row that somehow exists can't be accepted by the order's own customer.
insert into public.job_offers (job_kind, job_id, rider_id, round, status, expires_at)
values ('errand', pg_temp.eid('af cod'), pg_temp.u('c1'), 2, 'open', now() + interval '45 seconds');
set local role authenticated;
select pg_temp.as_('c1');
select throws_ok(
  format('select public.rider_accept_offer(%L)',
    (select id from public.job_offers where job_id = pg_temp.eid('af cod') and rider_id = pg_temp.u('c1'))),
  '42501', 'You can''t take your own order.', 'a rider can''t accept an offer on their own order');
select is(pg_temp.status('af cod'), 'awaiting_rider', 'and the order still waits for a rider');
select public.customer_cancel_errand(pg_temp.eid('af cod'));
select public.customer_cancel_errand(pg_temp.eid('af store'));
reset role;

-- 3. A rider-fronts-COD Pabili can't skip the receipt -------------------------------------------------------
set local role authenticated;
select pg_temp.shopping('af skip', 'rider_fronts_cod');
select throws_ok($$select public.rider_advance_errand(pg_temp.eid('af skip'), 'in_transit')$$,
  '22023', 'Take the receipt photo first, then head to the drop-off.',
  'a rider who paid for the items can''t head to the drop-off without the receipt');
select is(pg_temp.status('af skip'), 'purchasing', 'the errand stays in shopping');
select lives_ok(
  $$select public.rider_submit_receipt(pg_temp.eid('af skip'), pg_temp.receipt_photo(pg_temp.eid('af skip')), 'image/jpeg', 8000)$$,
  'the receipt moves it on');
select is(pg_temp.status('af skip'), 'in_transit', 'to on the way');
reset role;
select pg_temp.ops_cancel('af skip');
set local role authenticated;
select pg_temp.as_('d1');
select public.rider_update_declared_cash(150000);

select pg_temp.shopping('af paystore', 'customer_paid_seller');
select is((select status from public.rider_advance_errand(pg_temp.eid('af paystore'), 'in_transit')), 'in_transit',
  'a pay-the-store Pabili still heads to the drop-off without a receipt');
reset role;
select pg_temp.ops_cancel('af paystore');

-- 4. "To settle" goods cases ---------------------------------------------------------------------------------
-- 4a. Nothing bought: the cash the cancel took off comes back.
set local role authenticated;
select pg_temp.shopping('af nothing', 'rider_fronts_cod');
reset role;
select pg_temp.ops_cancel('af nothing');
select is(pg_temp.declared(), 120000::bigint, 'the cancel takes the ₱300 budget off');
select is((pg_temp.case_for('af nothing')).declared_cash_reduced_centavos, 30000::bigint, 'the case records what came off');
select is((pg_temp.case_for('af nothing')).declared_cash_after_cancel_centavos, 120000::bigint, 'and what was left');
select throws_ok($$select pg_temp.resolve('af nothing', 'rider_paid_back', 30001)$$,
  '22023', 'The amount paid back can''t be more than ₱300.00, what the rider spent on this errand.',
  '"paid back" can''t be more than the rider spent');
select is((pg_temp.case_for('af nothing')).status, 'open', 'the refusal leaves the case open');
select is((pg_temp.resolve('af nothing', 'nothing_bought', null)).cash_restored_centavos, 30000::bigint,
  'settling as nothing bought gives the ₱300 back');
select is(pg_temp.declared(), 150000::bigint, 'and the rider''s declared cash is whole again');

-- 4b. Paid back part of it: only that part comes back.
set local role authenticated;
select pg_temp.shopping('af paid part', 'rider_fronts_cod');
reset role;
select pg_temp.ops_cancel('af paid part');
select is((pg_temp.resolve('af paid part', 'rider_paid_back', 10000)).cash_restored_centavos, 10000::bigint,
  'paid back ₱100 gives ₱100 back');
select is(pg_temp.declared(), 130000::bigint, 'declared cash goes 120,000 → 130,000');

-- 4c. Kept the goods: nothing comes back.
set local role authenticated;
select pg_temp.as_('d1');
select public.rider_update_declared_cash(150000);
select pg_temp.shopping('af kept', 'rider_fronts_cod');
reset role;
select pg_temp.ops_cancel('af kept');
select is((pg_temp.resolve('af kept', 'rider_kept_goods', null)).cash_restored_centavos, 0::bigint,
  'kept goods gives nothing back');
select is(pg_temp.declared(), 120000::bigint, 'declared cash stays down');

-- 4d. The rider re-declared after the cancel: nothing is added on top.
set local role authenticated;
select pg_temp.as_('d1');
select public.rider_update_declared_cash(150000);
select pg_temp.shopping('af redeclared', 'rider_fronts_cod');
reset role;
select pg_temp.ops_cancel('af redeclared');
set local role authenticated;
select pg_temp.as_('d1');
select public.rider_update_declared_cash(90000);
reset role;
select is((pg_temp.resolve('af redeclared', 'goods_returned', null)).cash_restored_centavos, 0::bigint,
  'a rider who re-declared since gets nothing added');
select is(pg_temp.declared(), 90000::bigint, 'their own figure stands');

select * from finish();
rollback;
