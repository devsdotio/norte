-- No-shows and the customer track record (20251206120000, F1.2). Run with: pnpm test:db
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

-- Fixtures: a1 admin · c1 customer with a history · c2 customer with no errands · d1, d2 riders
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at) values
  ('00000000-0000-4000-8000-0000000015a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000151', now()),
  ('00000000-0000-4000-8000-0000000015c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000152', now()),
  ('00000000-0000-4000-8000-0000000015c2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000153', now()),
  ('00000000-0000-4000-8000-0000000015d1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000154', now()),
  ('00000000-0000-4000-8000-0000000015d2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000155', now());
update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-0000000015a1';
update public.profiles set display_name = 'Maria Santos' where id = '00000000-0000-4000-8000-0000000015c1';
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values
  ('00000000-0000-4000-8000-0000000015d1', 2, 'approved'),
  ('00000000-0000-4000-8000-0000000015d2', 2, 'approved');
-- Fixture (ADR-028, 20251204170000): test riders get ₱1,000 of commission credit to go online and accept.
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason) values
  ('00000000-0000-4000-8000-0000000015d1', 'adjustment', 100000, '00000000-0000-4000-8000-0000000015d1', 'test fixture credit'),
  ('00000000-0000-4000-8000-0000000015d2', 'adjustment', 100000, '00000000-0000-4000-8000-0000000015d2', 'test fixture credit');
-- Bogo charges a known flat ₱55: ops may have changed the live fare on a hosted project (rolled back).
-- F7.5: a change needs a reason, the current version and the zone name; a fare equal to the one
-- in force is refused, and on a fresh database this setup fare already is it, so that refusal is skipped.
do $fare$ begin
  perform public.admin_set_zone_fare('00000000-0000-4000-8000-0000000015a1', z.id,
    '{"pricing_model":"flat","base_fee_centavos":5500,"no_store_fee_centavos":5500}', 'test fare setup',
    (select c.id from public.zone_fare_config as c where c.zone_id = z.id order by c.created_at desc, c.id desc limit 1),
    z.name)
  from public.service_zones as z where z.slug = 'bogo-city';
exception when sqlstate 'P0001' then
  if sqlerrm <> 'This is the same as the current fare.' then raise; end if;
end $fare$;
-- Known settings: ops may have changed them on a hosted project (rolled back).
select public.admin_set_customer_trust_settings('00000000-0000-4000-8000-0000000015a1', 30000, 2, 2);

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
-- ADR-031 (20251204190000): settling needs a drop-off photo; this stands in for the upload + RPC.
create function pg_temp.dropoff_photo(p_errand uuid) returns void language sql security definer as
  $$insert into public.job_proofs (job_kind, job_id, kind, rider_id, storage_path, mime_type)
    select 'errand', e.id, 'dropoff', e.rider_id, e.id || '/d.jpg', 'image/jpeg' from public.errands as e where e.id = p_errand$$;
grant execute on function pg_temp.dropoff_photo(uuid) to public;
create function pg_temp.track(p_customer uuid)
  returns table (delivered_count int, at_fault_cancel_count int, wrong_pin_reports int)
  language sql security definer as 'select * from public.customer_track_record(p_customer)';

-- Customer c1's ₱100 COD Pabili, handed to rider d1, who starts shopping ('purchasing').
create function pg_temp.shopping(p_desc text) returns void
language plpgsql as $$
begin
  perform pg_temp.act_as('00000000-0000-4000-8000-0000000015c1');
  perform pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 10000, 'Plaza', p_desc);
  perform public.customer_select_rider(pg_temp.eid(p_desc), '00000000-0000-4000-8000-0000000015d1');
  perform pg_temp.act_as('00000000-0000-4000-8000-0000000015d1');
  perform public.rider_accept_errand(pg_temp.eid(p_desc));
  perform public.rider_advance_errand(pg_temp.eid(p_desc), 'purchasing');
end $$;
grant execute on function pg_temp.shopping(text) to public;

-- 0. Who can call what --------------------------------------------------------------------------
select is((select count(*)::int from pg_proc where proname = 'admin_resolve_cancel_case' and pronamespace = 'public'::regnamespace), 1,
  'the five-argument admin_resolve_cancel_case is gone');
select ok(has_function_privilege('service_role', 'public.admin_resolve_cancel_case(uuid, uuid, text, bigint, text, boolean)', 'execute')
          and not has_function_privilege('authenticated', 'public.admin_resolve_cancel_case(uuid, uuid, text, bigint, text, boolean)', 'execute')
          and not has_function_privilege('anon', 'public.admin_resolve_cancel_case(uuid, uuid, text, bigint, text, boolean)', 'execute'),
  'only web-admin (service role) settles cases');
select ok(not has_function_privilege('authenticated', 'public.customer_track_record(uuid)', 'execute')
          and not has_function_privilege('anon', 'public.customer_track_record(uuid)', 'execute')
          and not has_function_privilege('service_role', 'public.customer_track_record(uuid)', 'execute'),
  'customer_cannot_call_track_record: the track record helper is internal');
select ok(has_function_privilege('authenticated', 'public.rider_errand_customer(uuid)', 'execute')
          and not has_function_privilege('anon', 'public.rider_errand_customer(uuid)', 'execute'),
  'signed-in apps can ask for an errand''s customer; anonymous callers cannot');
select ok(has_function_privilege('service_role', 'public.admin_customers(uuid)', 'execute')
          and not has_function_privilege('authenticated', 'public.admin_customers(uuid)', 'execute')
          and not has_function_privilege('anon', 'public.admin_customers(uuid)', 'execute'),
  'only web-admin (service role) lists customers');

set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000015d1');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select public.rider_update_declared_cash(150000);

-- 1. History: one delivered (with a wrong-pin report), two ops cancels mid-shopping -----------
select pg_temp.shopping('tr delivered');
select public.rider_submit_receipt(pg_temp.eid('tr delivered'), pg_temp.receipt_photo(pg_temp.eid('tr delivered')), 'image/jpeg', 8000);
select public.rider_report_wrong_pin(pg_temp.eid('tr delivered'), 'dropoff', 'House is two streets over');
select pg_temp.dropoff_photo(pg_temp.eid('tr delivered'));
select is((select status from public.rider_settle_errand(pg_temp.eid('tr delivered'), 200000)), 'delivered',
  'the first errand is delivered');

select pg_temp.shopping('tr fault');
select pg_temp.ops_cancel(pg_temp.eid('tr fault'));
select public.rider_update_declared_cash(150000);
select pg_temp.shopping('tr drop');
select pg_temp.ops_cancel(pg_temp.eid('tr drop'));
select public.rider_update_declared_cash(150000);
reset role;

select is((pg_temp.case_for('tr drop')).customer_at_fault, null::boolean, 'an open case has no fault answer');

-- 2. resolve_requires_fault_answer ---------------------------------------------------------------
select throws_ok(
  $$select public.admin_resolve_cancel_case('00000000-0000-4000-8000-0000000015a1', (pg_temp.case_for('tr drop')).id, 'rider_kept_goods', null, null, null)$$,
  '22023', null, 'resolve_requires_fault_answer: settling without saying whose fault it was is refused');
select is((pg_temp.case_for('tr drop')).status, 'open', 'resolve_requires_fault_answer: the case stays open');
select throws_ok(
  $$update public.errand_cancel_cases set customer_at_fault = true where id = (pg_temp.case_for('tr drop')).id$$,
  '23514', null, 'an open case cannot carry a fault answer');

-- 3. only_at_fault_cases_count / rider_drop_not_counted_by_default ---------------------------
select is((pg_temp.track('00000000-0000-4000-8000-0000000015c1')).at_fault_cancel_count, 0,
  'open cases count as nothing');
select is(
  (select customer_at_fault from public.admin_resolve_cancel_case('00000000-0000-4000-8000-0000000015a1',
     (pg_temp.case_for('tr fault')).id, 'rider_kept_goods', null, 'Customer did not answer at the door', true)),
  true, 'ops marks a no-show as the customer''s fault');
select is(
  (select customer_at_fault from public.admin_resolve_cancel_case('00000000-0000-4000-8000-0000000015a1',
     (pg_temp.case_for('tr drop')).id, 'rider_kept_goods', null, null, false)),
  false, 'ops marks a rider drop as not the customer''s fault');
select is((pg_temp.track('00000000-0000-4000-8000-0000000015c1')).at_fault_cancel_count, 1,
  'only_at_fault_cases_count: only the case marked as the customer''s fault counts');
select is((pg_temp.track('00000000-0000-4000-8000-0000000015c1')).delivered_count, 1,
  'only delivered errands count as delivered (cancelled ones never do)');
select is((pg_temp.track('00000000-0000-4000-8000-0000000015c1')).wrong_pin_reports, 1,
  'wrong-pin reports about the customer are counted');
select is(
  (select row(t.delivered_count, t.at_fault_cancel_count, t.wrong_pin_reports)::text
   from pg_temp.track('00000000-0000-4000-8000-0000000015c2') as t),
  '(0,0,0)', 'a customer with no errands has zero delivered, zero no-shows and zero wrong-pin reports');
select is(
  (select count(*)::int from public.errand_cancel_cases
   where customer_id = '00000000-0000-4000-8000-0000000015c1' and customer_at_fault is false),
  1, 'rider_drop_not_counted_by_default: the rider drop is stored as not the customer''s fault');

-- 4. rider_sees_customer_when_picked / other_rider_sees_nothing -------------------------------
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000015c1');
select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 10000, 'Plaza', 'tr picked');
select public.customer_select_rider(pg_temp.eid('tr picked'), '00000000-0000-4000-8000-0000000015d1');
select is((select count(*)::int from public.rider_errand_customer(pg_temp.eid('tr picked'))), 0,
  'the customer gets nothing from the rider view');

select pg_temp.act_as('00000000-0000-4000-8000-0000000015d1');
select is(
  (select row(c.display_name, c.delivered_count, c.at_fault_cancel_count)::text
   from public.rider_errand_customer(pg_temp.eid('tr picked')) as c),
  '("Maria Santos",1,1)', 'rider_sees_customer_when_picked: the picked rider sees name, delivered and no-shows');
select public.rider_accept_errand(pg_temp.eid('tr picked'));
select is((select count(*)::int from public.rider_errand_customer(pg_temp.eid('tr picked'))), 1,
  'rider_sees_customer_when_picked: and still sees it once confirmed');

select pg_temp.act_as('00000000-0000-4000-8000-0000000015d2');
select is((select count(*)::int from public.rider_errand_customer(pg_temp.eid('tr picked'))), 0,
  'other_rider_sees_nothing: another rider gets no row');
select is((select count(*)::int from public.rider_errand_customer(gen_random_uuid())), 0,
  'other_rider_sees_nothing: an unknown errand gives no row, not an error');

select pg_temp.act_as('00000000-0000-4000-8000-0000000015c1');
select throws_ok(
  $$select * from public.customer_track_record('00000000-0000-4000-8000-0000000015c1')$$,
  '42501', null, 'customer_cannot_call_track_record: a signed-in customer is refused');
reset role;

-- 5. admin_customers_lists_counts --------------------------------------------------------------
select throws_ok(
  $$select * from public.admin_customers('00000000-0000-4000-8000-0000000015c1')$$,
  '42501', 'admin required', 'a non-admin cannot list customers');
select is(
  (select row(c.display_name, c.phone, c.customer_status, c.delivered_count, c.at_fault_cancel_count, c.wrong_pin_reports)::text
   from public.admin_customers('00000000-0000-4000-8000-0000000015a1') as c
   where c.id = '00000000-0000-4000-8000-0000000015c1'),
  '("Maria Santos",639990000152,active,1,1,1)', 'admin_customers_lists_counts: counts for the customer with a history');
select is(
  (select row(c.delivered_count, c.at_fault_cancel_count, c.wrong_pin_reports)::text
   from public.admin_customers('00000000-0000-4000-8000-0000000015a1') as c
   where c.id = '00000000-0000-4000-8000-0000000015c2'),
  '(0,0,0)', 'admin_customers_lists_counts: a customer with no errands is listed with zeros');
select is(
  (select count(*)::int from public.admin_customers('00000000-0000-4000-8000-0000000015a1') as c
   where c.id = '00000000-0000-4000-8000-0000000015a1'),
  0, 'admin_customers_lists_counts: an admin with no errands is not a customer');
select is(
  (select count(*)::int from public.admin_customers('00000000-0000-4000-8000-0000000015a1') as c
   where c.id = '00000000-0000-4000-8000-0000000015d2'),
  0, 'admin_customers_lists_counts: a rider who has never ordered is not listed (riders keep role customer)');
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000015d2');
select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 10000, 'Plaza', 'tr rider orders');
reset role;
select is(
  (select count(*)::int from public.admin_customers('00000000-0000-4000-8000-0000000015a1') as c
   where c.id = '00000000-0000-4000-8000-0000000015d2'),
  1, 'admin_customers_lists_counts: a rider who has ordered an errand is listed');

select * from finish();
rollback;
