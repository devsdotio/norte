-- A Padeliver cancelled after "Head to pickup" opens a parcel case (20251225090000, ADR-048 gap).
-- Run with: pnpm test:db (or node scripts/test-db-hosted.mjs). Rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

-- Fixtures: e1 customer · e2 rider · e3 admin (party to no errand) · e4 another rider ----------
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at) values
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000711', now()),
  ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000712', now()),
  ('00000000-0000-4000-8000-0000000000e3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000713', now()),
  ('00000000-0000-4000-8000-0000000000e4', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000714', now());
update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-0000000000e3';
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values
  ('00000000-0000-4000-8000-0000000000e2', 2, 'approved'),
  ('00000000-0000-4000-8000-0000000000e4', 2, 'approved');
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason) values
  ('00000000-0000-4000-8000-0000000000e2', 'adjustment', 100000, '00000000-0000-4000-8000-0000000000e2', 'test fixture credit'),
  ('00000000-0000-4000-8000-0000000000e4', 'adjustment', 100000, '00000000-0000-4000-8000-0000000000e4', 'test fixture credit');

create function pg_temp.act_as(p_id text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.act_as(text) to public;
create function pg_temp.eid(p_desc text) returns uuid language sql security definer as
  'select id from public.errands where description = p_desc';
grant execute on function pg_temp.eid(text) to public;
create function pg_temp.case_for(p_desc text) returns public.errand_cancel_cases language sql security definer as
  'select * from public.errand_cancel_cases where errand_id = pg_temp.eid(p_desc)';
grant execute on function pg_temp.case_for(text) to public;
create function pg_temp.declared() returns bigint language sql security definer as
  $$select declared_cash_centavos from public.rider_presence where rider_id = '00000000-0000-4000-8000-0000000000e2'$$;
grant execute on function pg_temp.declared() to public;
create function pg_temp.ops_cancel(p_errand uuid) returns public.errands language sql security definer as
  $o$select * from public.admin_cancel_errand('00000000-0000-4000-8000-0000000000e3', p_errand, 'Ops cancelled the job in this test')$o$;
grant execute on function pg_temp.ops_cancel(uuid) to public;
create function pg_temp.resolve(p_desc text, p_outcome text, p_amount bigint default null)
returns public.errand_cancel_cases language sql security definer as
  $r$select * from public.admin_resolve_cancel_case('00000000-0000-4000-8000-0000000000e3',
       (pg_temp.case_for(p_desc)).id, p_outcome, p_amount, null, false)$r$;
grant execute on function pg_temp.resolve(text, text, bigint) to public;
-- create_errand is service_role only (ADR-031): run it as service_role; auth.uid() stays the customer.
create function pg_temp.create_errand(p_kind text, p_mode text, p_goods bigint, p_desc text)
returns public.errands language sql security definer as $w$
  select public.create_errand('bogo-city', p_kind, p_mode, p_goods, 'Plaza', p_desc, null, null, null, false);
$w$;
alter function pg_temp.create_errand(text, text, bigint, text) owner to service_role;
grant execute on function pg_temp.create_errand(text, text, bigint, text) to public;

-- Order an errand and hand it to rider e2 in the given status.
create function pg_temp.job(p_desc text, p_kind text, p_to text) returns void language plpgsql as $$
begin
  perform pg_temp.act_as('00000000-0000-4000-8000-0000000000e1');
  if p_kind = 'padeliver' then
    perform pg_temp.create_errand('padeliver', 'customer_paid_seller', 0, p_desc);
  else
    perform pg_temp.create_errand('pabili', 'rider_fronts_cod', 10000, p_desc);
  end if;
  perform public.customer_select_rider(pg_temp.eid(p_desc), '00000000-0000-4000-8000-0000000000e2');
  perform pg_temp.act_as('00000000-0000-4000-8000-0000000000e2');
  perform public.rider_accept_errand(pg_temp.eid(p_desc));
  if p_kind = 'pabili' and p_to = 'purchasing' then
    perform public.rider_advance_errand(pg_temp.eid(p_desc), 'purchasing');
  end if;
  if p_kind = 'padeliver' and p_to in ('picking_up', 'in_transit') then
    perform public.rider_advance_errand(pg_temp.eid(p_desc), 'picking_up');
  end if;
  if p_kind = 'padeliver' and p_to = 'in_transit' then
    perform public.rider_advance_errand(pg_temp.eid(p_desc), 'in_transit');
  end if;
end $$;
grant execute on function pg_temp.job(text, text, text) to public;

set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000000e2');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select public.rider_update_declared_cash(50000);

-- 1. Cancelled while confirmed (before "Head to pickup"): no case ---------------------------------
select pg_temp.job('pc confirmed', 'padeliver', 'confirmed');
select pg_temp.ops_cancel(pg_temp.eid('pc confirmed'));
select is((select status from public.errands where id = pg_temp.eid('pc confirmed')), 'cancelled',
  'ops cancels a confirmed Padeliver');
reset role;
select is((select count(*)::int from public.errand_cancel_cases where errand_id = pg_temp.eid('pc confirmed')), 0,
  'cancelling a confirmed Padeliver opens no case');

-- 2. Cancelled while heading to the pickup: a parcel case -----------------------------------------
set local role authenticated;
select pg_temp.job('pc pickup', 'padeliver', 'picking_up');
select pg_temp.ops_cancel(pg_temp.eid('pc pickup'));
reset role;
select is((pg_temp.case_for('pc pickup')).kind, 'parcel', 'cancelling in picking_up opens a parcel case');
select is((pg_temp.case_for('pc pickup')).status, 'open', 'the case is open');
select is((pg_temp.case_for('pc pickup')).cancelled_from, 'picking_up', 'it records the status it was cancelled from');
select is((pg_temp.case_for('pc pickup')).rider_id, '00000000-0000-4000-8000-0000000000e2'::uuid, 'and the rider');
select is((pg_temp.case_for('pc pickup')).cancelled_by, '00000000-0000-4000-8000-0000000000e3'::uuid, 'and who cancelled');
select is((pg_temp.case_for('pc pickup')).assumed_spent_centavos, 0::bigint, 'a parcel case holds no amount');
select is((pg_temp.case_for('pc pickup')).receipt_goods_centavos, null::bigint, 'and no receipt total');
select is(pg_temp.declared(), 50000::bigint, 'the rider''s declared cash is not touched');

-- 3. Cancelled on the way to the customer: a parcel case ------------------------------------------
set local role authenticated;
select pg_temp.job('pc transit', 'padeliver', 'in_transit');
select pg_temp.ops_cancel(pg_temp.eid('pc transit'));
reset role;
select is((pg_temp.case_for('pc transit')).kind, 'parcel', 'cancelling in in_transit opens a parcel case');
select is((pg_temp.case_for('pc transit')).cancelled_from, 'in_transit', 'from in_transit');
select is(pg_temp.declared(), 50000::bigint, 'declared cash still untouched');

-- 4. Who sees it ------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000000e2');
select is((select count(*)::int from public.errand_cancel_cases), 2, 'the rider sees their parcel cases');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000e1');
select is((select count(*)::int from public.errand_cancel_cases), 0, 'the customer does not');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000e4');
select is((select count(*)::int from public.errand_cancel_cases), 0, 'another rider does not');
reset role;

-- 5. The table keeps a parcel case free of amounts --------------------------------------------------
select throws_ok(
  $$update public.errand_cancel_cases set assumed_spent_centavos = 500 where id = (pg_temp.case_for('pc pickup')).id$$,
  '23514', null, 'a parcel case cannot carry an amount');
select throws_ok(
  $$update public.errand_cancel_cases set cancelled_from = 'purchasing' where id = (pg_temp.case_for('pc pickup')).id$$,
  '23514', null, 'a parcel case cannot come from purchasing');

-- 6. Ops closes a parcel case with where the parcel ended up ----------------------------------------
select throws_ok($$select pg_temp.resolve('pc pickup', 'goods_returned')$$,
  '22023', 'Choose what happened to the parcel.', 'a goods outcome is refused on a parcel case');
select throws_ok($$select pg_temp.resolve('pc pickup', 'rider_paid_back', 5000)$$,
  '22023', null, 'a parcel case takes no pay-back');
select throws_ok($$select pg_temp.resolve('pc pickup', 'parcel_lost')$$,
  '22023', null, 'an unknown outcome is refused');
select is((pg_temp.case_for('pc pickup')).status, 'open', 'refusals leave it open');
select is((pg_temp.resolve('pc pickup', 'parcel_not_picked_up')).outcome, 'parcel_not_picked_up',
  'ops records the parcel was never picked up');
select is((pg_temp.resolve('pc transit', 'parcel_returned_to_seller')).status, 'resolved',
  'ops records the parcel went back to the seller');
select is((pg_temp.case_for('pc transit')).resolved_by, '00000000-0000-4000-8000-0000000000e3'::uuid, 'and who settled it');

-- 7. A Pabili goods case still refuses a parcel outcome --------------------------------------------
set local role authenticated;
select pg_temp.job('pc pabili', 'pabili', 'purchasing');
select pg_temp.ops_cancel(pg_temp.eid('pc pabili'));
reset role;
select is((pg_temp.case_for('pc pabili')).kind, 'goods', 'a Pabili cancelled mid-shopping still opens a goods case');
select throws_ok($$select pg_temp.resolve('pc pabili', 'parcel_delivered')$$,
  '22023', 'Choose what happened to the goods.', 'a parcel outcome is refused on a goods case');
select is((pg_temp.resolve('pc pabili', 'nothing_bought')).status, 'resolved', 'goods outcomes still work');

select * from finish();
rollback;
