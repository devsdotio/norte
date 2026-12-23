-- Receipts over a new customer's goods cap (20251206110000, F1.2). Run with: pnpm test:db
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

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

-- Fixtures: a1 admin · c1..c4 new customers · d1 rider
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at) values
  ('00000000-0000-4000-8000-0000000013a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000131', now()),
  ('00000000-0000-4000-8000-0000000013c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000132', now()),
  ('00000000-0000-4000-8000-0000000013c2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000133', now()),
  ('00000000-0000-4000-8000-0000000013c3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000134', now()),
  ('00000000-0000-4000-8000-0000000013c4', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000135', now()),
  ('00000000-0000-4000-8000-0000000013d1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000136', now());
update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-0000000013a1';
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values
  ('00000000-0000-4000-8000-0000000013d1', 2, 'approved');
-- Fixture (ADR-028, 20251204170000): the test rider gets ₱1,000 of commission credit to go online and accept.
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason)
values ('00000000-0000-4000-8000-0000000013d1', 'adjustment', 100000, '00000000-0000-4000-8000-0000000013d1', 'test fixture credit');
-- Bogo charges a known flat ₱55: ops may have changed the live fare on a hosted project (rolled back).
-- F7.5: a change needs a reason, the current version and the zone name; a fare equal to the one
-- in force is refused, and on a fresh database this setup fare already is it, so that refusal is skipped.
do $fare$ begin
  perform public.admin_set_zone_fare('00000000-0000-4000-8000-0000000013a1', z.id,
    '{"pricing_model":"flat","base_fee_centavos":5500,"no_store_fee_centavos":5500}', 'test fare setup',
    (select c.id from public.zone_fare_config as c where c.zone_id = z.id order by c.created_at desc, c.id desc limit 1),
    z.name)
  from public.service_zones as z where z.slug = 'bogo-city';
exception when sqlstate 'P0001' then
  if sqlerrm <> 'This is the same as the current fare.' then raise; end if;
end $fare$;
-- Known settings: ops may have changed them on a hosted project (rolled back).
select public.admin_set_customer_trust_settings('00000000-0000-4000-8000-0000000013a1', 30000, 2, 2);

create function pg_temp.act_as(p_id text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.act_as(text) to public;
create function pg_temp.eid(p_desc text) returns uuid language sql security definer as
  'select id from public.errands where description = p_desc';
grant execute on function pg_temp.eid(text) to public;
-- F6.5 (20251218090000): a receipt above 110% of the budget needs an approved request first. The rider asks, the
-- customer approves, and the rider acts again.
create function pg_temp.approve_budget(p_errand uuid, p_total bigint) returns void language plpgsql as $f$
declare
  v_rider uuid := (select rider_id from public.errands where id = p_errand);
  v_customer uuid := (select customer_id from public.errands where id = p_errand);
  v_request uuid;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', v_rider, 'role', 'authenticated')::text, true);
  select id into v_request from public.rider_request_budget(p_errand, p_total);
  perform set_config('request.jwt.claims', json_build_object('sub', v_customer, 'role', 'authenticated')::text, true);
  perform public.customer_answer_budget(v_request, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_rider, 'role', 'authenticated')::text, true);
end $f$;
grant execute on function pg_temp.approve_budget(uuid, bigint) to public;
create function pg_temp.errand(p_desc text) returns public.errands language sql security definer as
  'select * from public.errands where description = p_desc';
grant execute on function pg_temp.errand(text) to public;
create function pg_temp.receipts(p_desc text) returns int language sql security definer as
  'select count(*)::int from public.errand_receipts where errand_id = pg_temp.eid(p_desc)';
grant execute on function pg_temp.receipts(text) to public;
-- ADR-031 (20251204190000): settling needs a drop-off photo; this stands in for the upload + RPC.
create function pg_temp.dropoff_photo(p_errand uuid) returns void language sql security definer as
  $$insert into public.job_proofs (job_kind, job_id, kind, rider_id, storage_path, mime_type)
    select 'errand', e.id, 'dropoff', e.rider_id, e.id || '/d.jpg', 'image/jpeg' from public.errands as e where e.id = p_errand$$;
grant execute on function pg_temp.dropoff_photo(uuid) to public;

-- A customer's COD Pabili handed to rider d1, who starts shopping ('purchasing').
create function pg_temp.shopping(p_customer text, p_desc text, p_goods bigint) returns void
language plpgsql as $$
begin
  perform pg_temp.act_as(p_customer);
  perform pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', p_goods, 'Plaza', p_desc);
  perform public.customer_select_rider(pg_temp.eid(p_desc), '00000000-0000-4000-8000-0000000013d1');
  perform pg_temp.act_as('00000000-0000-4000-8000-0000000013d1');
  perform public.rider_accept_errand(pg_temp.eid(p_desc));
  perform public.rider_advance_errand(pg_temp.eid(p_desc), 'purchasing');
end $$;
grant execute on function pg_temp.shopping(text, text, bigint) to public;
-- Rider d1 delivers and settles an errand in transit, freeing them for the next one.
create function pg_temp.settle(p_desc text) returns public.errands
language plpgsql as $$
begin
  perform pg_temp.act_as('00000000-0000-4000-8000-0000000013d1');
  perform pg_temp.dropoff_photo(pg_temp.eid(p_desc));
  return public.rider_settle_errand(pg_temp.eid(p_desc), 200000);
end $$;
grant execute on function pg_temp.settle(text) to public;

-- 0. Signature -------------------------------------------------------------------------------
select ok(has_function_privilege('authenticated', 'public.rider_submit_receipt(uuid, text, text, bigint, boolean, double precision, double precision)', 'execute')
          and not has_function_privilege('anon', 'public.rider_submit_receipt(uuid, text, text, bigint, boolean, double precision, double precision)', 'execute'),
  'riders can submit receipts; anonymous callers cannot');
select is((select count(*)::int from pg_proc where proname = 'rider_submit_receipt' and pronamespace = 'public'::regnamespace), 1,
  'the four-argument rider_submit_receipt is gone');

set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000013d1');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select public.rider_update_declared_cash(150000);

-- 1. receipt_under_cap_ok ------------------------------------------------------------------
select pg_temp.shopping('00000000-0000-4000-8000-0000000013c1', 'oc under', 10000);
select is((pg_temp.errand('oc under')).goods_cap_centavos, 30000::bigint, 'the errand records the ₱300 cap');
select pg_temp.approve_budget(pg_temp.eid('oc under'), 30000);
select is((select status from public.rider_submit_receipt(pg_temp.eid('oc under'), pg_temp.receipt_photo(pg_temp.eid('oc under')), 'image/jpeg', 30000)),
  'in_transit', 'receipt_under_cap_ok: a receipt at the cap needs no confirmation');
select is((pg_temp.errand('oc under')).receipt_over_cap_confirmed_at, null::timestamptz,
  'receipt_under_cap_ok: nothing is stamped');
select is((pg_temp.settle('oc under')).status, 'delivered', 'the under-cap errand is delivered');

-- 2. receipt_over_cap_needs_confirm / receipt_over_cap_confirmed_is_stamped -----------------
select pg_temp.shopping('00000000-0000-4000-8000-0000000013c2', 'oc over', 10000);
select pg_temp.act_as('00000000-0000-4000-8000-0000000013d1');
select throws_ok($$select public.rider_submit_receipt(pg_temp.eid('oc over'), pg_temp.receipt_photo(pg_temp.eid('oc over')), 'image/jpeg', 30001)$$,
  'P0001', 'over_new_customer_cap', 'receipt_over_cap_needs_confirm: one centavo over is refused without the flag');
select throws_ok($$select public.rider_submit_receipt(pg_temp.eid('oc over'), pg_temp.receipt_photo(pg_temp.eid('oc over')), 'image/jpeg', 45000, false)$$,
  'P0001', 'over_new_customer_cap', 'receipt_over_cap_needs_confirm: an explicit false is refused too');
select is((pg_temp.errand('oc over')).status, 'purchasing', 'receipt_over_cap_needs_confirm: the errand stays in purchasing');
select is(pg_temp.receipts('oc over'), 0, 'receipt_over_cap_needs_confirm: no receipt is recorded');
select pg_temp.approve_budget(pg_temp.eid('oc over'), 45000);
select is((select status from public.rider_submit_receipt(pg_temp.eid('oc over'), pg_temp.receipt_photo(pg_temp.eid('oc over')), 'image/jpeg', 45000, true)),
  'in_transit', 'receipt_over_cap_confirmed_is_stamped: a confirmed over-cap receipt is accepted');
select is((pg_temp.errand('oc over')).receipt_over_cap_confirmed_at, now(),
  'receipt_over_cap_confirmed_is_stamped: the confirmation time is stored');
select is((select goods_total_centavos from public.errand_receipts where errand_id = pg_temp.eid('oc over')), 45000::bigint,
  'receipt_over_cap_confirmed_is_stamped: the real total is recorded');
select is((pg_temp.settle('oc over')).status, 'delivered', 'the over-cap errand is delivered');

-- 3. receipt_no_cap_errand_unchanged -------------------------------------------------------
reset role;
select public.admin_set_customer_trust_settings('00000000-0000-4000-8000-0000000013a1', 30000, 0, 2);
set local role authenticated;
select pg_temp.shopping('00000000-0000-4000-8000-0000000013c3', 'oc no cap', 10000);
select is((pg_temp.errand('oc no cap')).goods_cap_centavos, null::bigint, 'the errand has no cap');
select pg_temp.act_as('00000000-0000-4000-8000-0000000013d1');
select pg_temp.approve_budget(pg_temp.eid('oc no cap'), 90000);
select is((select status from public.rider_submit_receipt(pg_temp.eid('oc no cap'), pg_temp.receipt_photo(pg_temp.eid('oc no cap')), 'image/jpeg', 90000)),
  'in_transit', 'receipt_no_cap_errand_unchanged: a large receipt needs no confirmation');
select is((pg_temp.errand('oc no cap')).receipt_over_cap_confirmed_at, null::timestamptz,
  'receipt_no_cap_errand_unchanged: nothing is stamped');
select is((pg_temp.settle('oc no cap')).status, 'delivered', 'the uncapped errand is delivered');

-- 4. receipt_uses_cap_recorded_on_errand ---------------------------------------------------
reset role;
select public.admin_set_customer_trust_settings('00000000-0000-4000-8000-0000000013a1', 30000, 2, 2);
set local role authenticated;
select pg_temp.shopping('00000000-0000-4000-8000-0000000013c4', 'oc recorded', 10000);
reset role;
select public.admin_set_customer_trust_settings('00000000-0000-4000-8000-0000000013a1', 100000, 2, 2);
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000013d1');
select throws_ok($$select public.rider_submit_receipt(pg_temp.eid('oc recorded'), pg_temp.receipt_photo(pg_temp.eid('oc recorded')), 'image/jpeg', 50000)$$,
  'P0001', 'over_new_customer_cap', 'receipt_uses_cap_recorded_on_errand: raising the setting later does not lift the errand''s cap');
reset role;
select public.admin_set_customer_trust_settings('00000000-0000-4000-8000-0000000013a1', 30000, 0, 2);
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000013d1');
select throws_ok($$select public.rider_submit_receipt(pg_temp.eid('oc recorded'), pg_temp.receipt_photo(pg_temp.eid('oc recorded')), 'image/jpeg', 50000)$$,
  'P0001', 'over_new_customer_cap', 'receipt_uses_cap_recorded_on_errand: switching the cap off later does not lift it either');
reset role;

select * from finish();
rollback;
