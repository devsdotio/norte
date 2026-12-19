-- Goods the rider paid for on a cancelled errand (20251204150000). Run with: pnpm test:db
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

-- Ops cancels for the rider (20251222090000: riders can't cancel a job). A dedicated admin, party to no errand.
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at)
values ('00000000-0000-4000-8000-00000000ad01', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  '639990009901', now());
update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-00000000ad01';
create function pg_temp.ops_cancel(p_errand uuid) returns public.errands language sql security definer as
  $o$select * from public.admin_cancel_errand('00000000-0000-4000-8000-00000000ad01', p_errand, 'Ops cancelled the job in this test')$o$;
grant execute on function pg_temp.ops_cancel(uuid) to public;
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

insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at) values
  ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000061', now()),
  ('00000000-0000-4000-8000-0000000000b2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000062', now()),
  ('00000000-0000-4000-8000-0000000000b3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000063', now()),
  ('00000000-0000-4000-8000-0000000000b4', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000064', now()),
  ('00000000-0000-4000-8000-0000000000b5', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000065', now());
-- b1: customer · b2: rider · b3: admin · b4: admin who also orders · b5: another rider
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values
  ('00000000-0000-4000-8000-0000000000b2', 2, 'approved'),
  ('00000000-0000-4000-8000-0000000000b5', 2, 'approved');
-- Fixture (ADR-028, 20251204170000): test riders get ₱1,000 of commission credit to go online and accept.
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason)
select rp.profile_id, 'adjustment', 100000, rp.profile_id, 'test fixture credit'
from public.rider_profiles as rp
where rp.profile_id::text like '00000000-0000-4000-8000-%'
  and not exists (select 1 from public.rider_credit_ledger as l where l.rider_id = rp.profile_id);
update public.profiles set role = 'admin'
where id in ('00000000-0000-4000-8000-0000000000b3', '00000000-0000-4000-8000-0000000000b4');

create function pg_temp.act_as(p_id text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.act_as(text) to public;
create function pg_temp.eid(p_desc text) returns uuid language sql security definer as
  'select id from public.errands where description = p_desc';
grant execute on function pg_temp.eid(text) to public;
create function pg_temp.declared() returns bigint language sql security definer as
  $$select declared_cash_centavos from public.rider_presence where rider_id = '00000000-0000-4000-8000-0000000000b2'$$;
grant execute on function pg_temp.declared() to public;
create function pg_temp.case_for(p_desc text) returns public.errand_cancel_cases language sql security definer as
  'select * from public.errand_cancel_cases where errand_id = pg_temp.eid(p_desc)';
grant execute on function pg_temp.case_for(text) to public;

-- Order a Pabili with a ₱100 budget and hand it to rider b2 in the given status.
create function pg_temp.job(p_desc text, p_kind text, p_mode text, p_goods bigint, p_to text) returns void
language plpgsql as $$
begin
  perform pg_temp.act_as('00000000-0000-4000-8000-0000000000b1');
  perform pg_temp.create_errand('bogo-city', p_kind, p_mode, p_goods, 'Plaza', p_desc);
  perform public.customer_select_rider(pg_temp.eid(p_desc), '00000000-0000-4000-8000-0000000000b2');
  perform pg_temp.act_as('00000000-0000-4000-8000-0000000000b2');
  perform public.rider_accept_errand(pg_temp.eid(p_desc));
  if p_to in ('purchasing', 'in_transit') and p_kind = 'pabili' then
    perform public.rider_advance_errand(pg_temp.eid(p_desc), 'purchasing');
  end if;
  if p_to = 'in_transit' and p_kind = 'pabili' then
    perform public.rider_submit_receipt(pg_temp.eid(p_desc), pg_temp.receipt_photo(pg_temp.eid(p_desc)), 'image/jpeg', 8000);
  end if;
  if p_kind = 'padeliver' and p_to = 'in_transit' then
    perform public.rider_advance_errand(pg_temp.eid(p_desc), 'picking_up');
    perform public.rider_advance_errand(pg_temp.eid(p_desc), 'in_transit');
  end if;
end $$;
grant execute on function pg_temp.job(text, text, text, bigint, text) to public;

-- 1. Who can do what ----------------------------------------------------------------------
select ok(not has_function_privilege('authenticated', 'public.release_errand_float_on_cancel(uuid, uuid)', 'execute'),
  'apps cannot call the release helper');
select ok(not has_function_privilege('authenticated', 'public.admin_resolve_cancel_case(uuid, uuid, text, bigint, text, boolean)', 'execute'),
  'apps cannot settle a case');
select ok(has_function_privilege('service_role', 'public.admin_resolve_cancel_case(uuid, uuid, text, bigint, text, boolean)', 'execute'),
  'web-admin (service role) can settle a case');
select ok(not has_table_privilege('authenticated', 'public.errand_cancel_cases', 'insert')
          and not has_table_privilege('authenticated', 'public.errand_cancel_cases', 'update'),
  'apps cannot write cases');
select ok(not has_table_privilege('anon', 'public.errand_cancel_cases', 'select'), 'signed-out clients cannot read cases');
select ok(not has_function_privilege('service_role', 'public.release_errand_float_on_cancel(uuid, uuid)', 'execute'),
  'not even web-admin can call the release helper directly');
select ok(has_table_privilege('service_role', 'public.errand_cancel_cases', 'select')
          and not has_table_privilege('service_role', 'public.errand_cancel_cases', 'insert')
          and not has_table_privilege('service_role', 'public.errand_cancel_cases', 'update')
          and not has_table_privilege('service_role', 'public.errand_cancel_cases', 'delete'),
  'web-admin reads cases and changes them only through admin_resolve_cancel_case');

set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000000b2');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select public.rider_update_declared_cash(150000);

-- 2. Ops cancels while confirmed (riders can't cancel): nothing bought, no case --------------------------------
select pg_temp.job('gc confirmed', 'pabili', 'rider_fronts_cod', 10000, 'confirmed');
select pg_temp.ops_cancel(pg_temp.eid('gc confirmed'));
select is(pg_temp.declared(), 150000::bigint, 'a drop before shopping leaves declared cash alone');
select is((select count(*)::int from public.errand_cancel_cases where errand_id = pg_temp.eid('gc confirmed')), 0,
  'and opens no case');

-- 3. Ops cancels mid-shopping, no receipt yet: budget counted as spent --------------------
select pg_temp.job('gc shopping', 'pabili', 'rider_fronts_cod', 10000, 'purchasing');
select pg_temp.ops_cancel(pg_temp.eid('gc shopping'));
select is(pg_temp.declared(), 140000::bigint, 'the goods budget comes off the rider''s declared cash');
select is((select reserved_float_centavos from public.rider_presence
           where rider_id = '00000000-0000-4000-8000-0000000000b2'), 0::bigint, 'nothing stays reserved');
select is((pg_temp.case_for('gc shopping')).status, 'open', 'a case is opened');
select is((pg_temp.case_for('gc shopping')).assumed_spent_centavos, 10000::bigint, 'it records what was taken off');
select is((pg_temp.case_for('gc shopping')).receipt_goods_centavos, null::bigint, 'with no receipt total');
select is((pg_temp.case_for('gc shopping')).cancelled_by, '00000000-0000-4000-8000-00000000ad01'::uuid,
  'and who cancelled');
select is((select count(*)::int from public.errand_cancel_cases), 1, 'the rider sees their own case');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000b1');
select is((select count(*)::int from public.errand_cancel_cases), 0, 'the customer does not see it');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000b5');
select is((select count(*)::int from public.errand_cancel_cases), 0, 'another rider does not see it');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000b2');
select lives_ok($$select public.rider_update_declared_cash(150000)$$, 'the rider can re-declare their cash');

-- 4. Ops cancels on the way, after the receipt: the receipt total counts -----------------
select pg_temp.job('gc on the way', 'pabili', 'rider_fronts_cod', 10000, 'in_transit');
reset role;
select public.admin_cancel_errand('00000000-0000-4000-8000-0000000000b3', pg_temp.eid('gc on the way'),
  'Rider stopped answering on the way');
select is(pg_temp.declared(), 142000::bigint, 'the receipt total (₱80) comes off declared cash');
select is((pg_temp.case_for('gc on the way')).receipt_goods_centavos, 8000::bigint, 'the case keeps the receipt total');
select is((pg_temp.case_for('gc on the way')).budget_goods_centavos, 10000::bigint, 'and the budget, to compare');
select is((pg_temp.case_for('gc on the way')).cancelled_from, 'in_transit', 'and the status it was cancelled from');
select is((pg_temp.case_for('gc on the way')).cancelled_by, '00000000-0000-4000-8000-0000000000b3'::uuid,
  'and that ops cancelled it');

-- 5. Padeliver: no rider cash, a parcel case only (20251225090000) ------------------------
set local role authenticated;
select pg_temp.job('gc padeliver', 'padeliver', 'customer_paid_seller', 0, 'in_transit');
select pg_temp.ops_cancel(pg_temp.eid('gc padeliver'));
reset role;
select is((select kind from public.errand_cancel_cases where errand_id = pg_temp.eid('gc padeliver')), 'parcel',
  'a Padeliver cancel opens a parcel case, not a goods case');
select is(pg_temp.declared(), 142000::bigint, 'and leaves declared cash alone');

-- Ops cancels a pick still waiting for the rider: no case.
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000000b1');
select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 10000, 'Plaza', 'gc waiting');
select public.customer_select_rider(pg_temp.eid('gc waiting'), '00000000-0000-4000-8000-0000000000b2');
reset role;
select public.admin_cancel_errand('00000000-0000-4000-8000-0000000000b3', pg_temp.eid('gc waiting'),
  'Customer asked ops by phone');
select is((select count(*)::int from public.errand_cancel_cases where errand_id = pg_temp.eid('gc waiting')), 0,
  'cancelling a pick the rider never accepted opens no case');

-- Ops cancels mid-shopping (no receipt) with only just enough declared cash.
set local role authenticated;
select pg_temp.job('gc low cash', 'pabili', 'rider_fronts_cod', 10000, 'purchasing');
reset role;
update public.rider_presence set declared_cash_centavos = 11000
where rider_id = '00000000-0000-4000-8000-0000000000b2';
select public.admin_cancel_errand('00000000-0000-4000-8000-0000000000b3', pg_temp.eid('gc low cash'),
  'Rider went silent while shopping');
select is(pg_temp.declared(), 1000::bigint, 'ops cancel mid-shopping takes the budget off');
select is((pg_temp.case_for('gc low cash')).cancelled_from, 'purchasing', 'and opens a case');
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000000b2');
select public.rider_update_declared_cash(150000);
reset role;

-- An admin who ordered the errand cannot settle its case.
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000000b4');
select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 10000, 'Plaza', 'gc admin order');
select public.customer_select_rider(pg_temp.eid('gc admin order'), '00000000-0000-4000-8000-0000000000b2');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000b2');
select public.rider_accept_errand(pg_temp.eid('gc admin order'));
select public.rider_advance_errand(pg_temp.eid('gc admin order'), 'purchasing');
select pg_temp.ops_cancel(pg_temp.eid('gc admin order'));
reset role;
select throws_ok(
  $$select public.admin_resolve_cancel_case('00000000-0000-4000-8000-0000000000b4', (pg_temp.case_for('gc admin order')).id, 'nothing_bought', null, null, false)$$,
  '42501', 'You cannot settle an errand you are part of.', 'an admin cannot settle a case they are part of');

-- The table refuses a half-settled row even from a privileged writer.
select throws_ok(
  $$update public.errand_cancel_cases set status = 'resolved' where id = (pg_temp.case_for('gc admin order')).id$$,
  '23514', null, 'a case cannot be marked resolved without an outcome');

-- 6. Ops settles a case -----------------------------------------------------------------------
select throws_ok(
  $$select public.admin_resolve_cancel_case('00000000-0000-4000-8000-0000000000b1', (pg_temp.case_for('gc shopping')).id, 'nothing_bought', null, null, false)$$,
  '42501', 'admin required', 'a non-admin cannot settle');
select throws_ok(
  $$select public.admin_resolve_cancel_case('00000000-0000-4000-8000-0000000000b3', (pg_temp.case_for('gc shopping')).id, 'lost', null, null, false)$$,
  '22023', null, 'an unknown outcome is refused');
select throws_ok(
  $$select public.admin_resolve_cancel_case('00000000-0000-4000-8000-0000000000b3', (pg_temp.case_for('gc shopping')).id, 'rider_paid_back', null, null, false)$$,
  '22023', null, '"Rider paid back" needs an amount');
select throws_ok(
  $$select public.admin_resolve_cancel_case('00000000-0000-4000-8000-0000000000b3', (pg_temp.case_for('gc shopping')).id, 'rider_kept_goods', 5000, null, false)$$,
  '22023', null, 'other outcomes take no amount');
select throws_ok(
  $$select public.admin_resolve_cancel_case('00000000-0000-4000-8000-0000000000b3', gen_random_uuid(), 'nothing_bought', null, null, false)$$,
  'P0001', 'case not found', 'an unknown case is refused');
select is((pg_temp.case_for('gc shopping')).status, 'open', 'refusals leave the case open');

select is(
  (select status from public.admin_resolve_cancel_case('00000000-0000-4000-8000-0000000000b3',
     (pg_temp.case_for('gc on the way')).id, 'rider_paid_back', 8000, '  Paid in cash at the office  ', false)),
  'resolved', 'ops settles: rider paid back ₱80');
select is((pg_temp.case_for('gc on the way')).paid_back_centavos, 8000::bigint, 'the amount is kept');
select is((pg_temp.case_for('gc on the way')).resolution_note, 'Paid in cash at the office', 'the note is trimmed');
select is((pg_temp.case_for('gc on the way')).resolved_by, '00000000-0000-4000-8000-0000000000b3'::uuid,
  'and who settled it');
select throws_like(
  $$select public.admin_resolve_cancel_case('00000000-0000-4000-8000-0000000000b3', (pg_temp.case_for('gc on the way')).id, 'nothing_bought', null, null, false)$$,
  '%already settled%', 'a settled case cannot be settled again');
select is(
  (select outcome from public.admin_resolve_cancel_case('00000000-0000-4000-8000-0000000000b3',
     (pg_temp.case_for('gc shopping')).id, 'rider_kept_goods', null, null, false)),
  'rider_kept_goods', 'a case can be settled with no note');
select is(pg_temp.declared(), 140000::bigint, 'settling does not change declared cash (the rider re-declares)');

select * from finish();
rollback;
