-- F5.6 — live errand status and the customer's Activity list. Run with: pnpm test:db
-- Realtime delivers a change only to subscribers whose RLS lets them select the
-- row, so these checks pin who can see which errand.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();
-- These tests place several orders per customer: treat every customer as past the new-customer rules
-- (20251231090000 allows a new customer one open COD Pabili; customer_starter_cap covers that).
update public.payment_settings set new_customer_until_delivered = 0 where id;

-- Ops cancels for the rider (20251222090000: riders can't cancel a job). A dedicated admin, party to no errand.
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at)
values ('00000000-0000-4000-8000-00000000ad01', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  '639990009901', now());
update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-00000000ad01';
create function pg_temp.ops_cancel(p_errand uuid) returns public.errands language sql security definer as
  $o$select * from public.admin_cancel_errand('00000000-0000-4000-8000-00000000ad01', p_errand, 'Ops cancelled the job in this test')$o$;
grant execute on function pg_temp.ops_cancel(uuid) to public;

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
  ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000041', now()),
  ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000042', now()),
  ('00000000-0000-4000-8000-0000000000f3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000043', now()),
  ('00000000-0000-4000-8000-0000000000f4', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000044', now());
-- f1, f2: customers · f3: picked rider · f4: another rider
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values
  ('00000000-0000-4000-8000-0000000000f3', 2, 'approved'),
  ('00000000-0000-4000-8000-0000000000f4', 2, 'approved');
-- Fixture (ADR-028, 20251204170000): test riders get ₱1,000 of commission credit to go online and accept.
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason)
select rp.profile_id, 'adjustment', 100000, rp.profile_id, 'test fixture credit'
from public.rider_profiles as rp
where rp.profile_id::text like '00000000-0000-4000-8000-%'
  and not exists (select 1 from public.rider_credit_ledger as l where l.rider_id = rp.profile_id);

create function pg_temp.act_as(p_id text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.act_as(text) to public;
create function pg_temp.eid(p_desc text) returns uuid language sql security definer as
  'select id from public.errands where description = p_desc';
grant execute on function pg_temp.eid(text) to public;

-- 1. Published to Realtime ------------------------------------------------------------
select ok(
  exists (select 1 from pg_catalog.pg_publication_tables
          where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'errands'),
  'errands is published to Realtime');
select ok(
  not exists (select 1 from pg_catalog.pg_publication_tables
              where pubname = 'supabase_realtime' and schemaname = 'public'
                and tablename in ('rider_presence', 'rider_identities', 'errand_settlements')),
  'location, identity and money tables stay off Realtime');
-- What a payload can carry: the same columns as the select, and only `id` of an old row.
select is((select relreplident::text from pg_catalog.pg_class where oid = 'public.errands'::regclass), 'd',
  'errands keeps the default replica identity (old rows carry only the id)');
select ok(not has_table_privilege('anon', 'public.errands', 'select'), 'signed-out clients cannot read errands');
select ok(
  not exists (select 1 from information_schema.column_privileges
              where table_schema = 'public' and table_name = 'errands' and grantee = 'authenticated'
                and privilege_type = 'SELECT'
                and column_name not in (select column_name from information_schema.columns
                                        where table_schema = 'public' and table_name = 'errands'))
  and has_table_privilege('authenticated', 'public.errands', 'select'),
  'signed-in clients select errands as a whole table, so payloads match the select');
select ok(
  (select rowfilter is null from pg_catalog.pg_publication_tables
   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'errands'),
  'no publication row filter: RLS alone decides who gets an errand');

-- 2. Fixtures: f1 orders twice, f2 once; f1's first errand goes to rider f3 -------------
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000000f3');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select public.rider_update_declared_cash(150000);
select pg_temp.act_as('00000000-0000-4000-8000-0000000000f4');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select public.rider_update_declared_cash(150000);
select pg_temp.act_as('00000000-0000-4000-8000-0000000000f1');
select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 10000, 'Plaza', 'rt first');
select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 10000, 'Plaza', 'rt second');
select public.customer_select_rider(pg_temp.eid('rt first'), '00000000-0000-4000-8000-0000000000f3');
select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 10000, 'Plaza', 'rt declined');
select public.customer_select_rider(pg_temp.eid('rt declined'), '00000000-0000-4000-8000-0000000000f4');
-- The rider declines: rider_id goes back to null, so Realtime has no one to tell
-- (RLS checks the new row). The rider app polls a waiting pick for this reason.
select pg_temp.act_as('00000000-0000-4000-8000-0000000000f4');
select public.rider_decline_errand(pg_temp.eid('rt declined'));
select is(
  (select count(*)::int from public.errands where description = 'rt declined'),
  0, 'a rider loses sight of an errand once they are taken off it');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000f2');
select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 10000, 'Plaza', 'rt other customer');

-- 3. Who sees which errand (what Realtime will deliver) ---------------------------------
select pg_temp.act_as('00000000-0000-4000-8000-0000000000f1');
select is(
  (select array_agg(description order by description) from public.errands where description like 'rt %'),
  array['rt declined', 'rt first', 'rt second'], 'a customer sees only their own errands (Activity list)');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000f3');
select is(
  (select array_agg(description) from public.errands where description like 'rt %'),
  array['rt first'], 'the picked rider sees only the errand assigned to them');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000f4');
select is(
  (select count(*)::int from public.errands where description like 'rt %'),
  0, 'another rider sees none of them');

-- 4. Cancel before shopping starts (the app's Cancel button) ----------------------------
select pg_temp.act_as('00000000-0000-4000-8000-0000000000f2');
select throws_ok($$select public.customer_cancel_errand(pg_temp.eid('rt first'))$$, 'P0001', null,
  'a customer cannot cancel someone else''s errand');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000f1');
select is((select status from public.customer_cancel_errand(pg_temp.eid('rt first'))), 'cancelled',
  'cancel while waiting for the rider to confirm');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000f3');
select is(
  (select count(*)::int from public.errands where description = 'rt first' and status = 'awaiting_confirm'),
  0, 'the rider no longer has the pick to confirm');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000f1');
select throws_ok($$select public.customer_cancel_errand(pg_temp.eid('rt first'))$$, 'P0001', null,
  'a cancelled errand cannot be cancelled again');

-- 5. Once the rider starts, only ops can cancel (admin_cancel_errand; 20251204130000, 20251222090000)
select public.customer_select_rider(pg_temp.eid('rt second'), '00000000-0000-4000-8000-0000000000f3');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000f3');
select public.rider_accept_errand(pg_temp.eid('rt second'));
select public.rider_advance_errand(pg_temp.eid('rt second'), 'purchasing');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000f1');
select throws_like($$select public.cancel_active_errand(pg_temp.eid('rt second'))$$,
  '%already started%', 'a customer cannot cancel once the rider is shopping');
select is((select status from public.errands where id = pg_temp.eid('rt second')), 'purchasing',
  'the errand carries on');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000f3');
select throws_ok($$select public.cancel_active_errand(pg_temp.eid('rt second'))$$, '42501', null,
  'the rider cannot drop it');
select is((select status from pg_temp.ops_cancel(pg_temp.eid('rt second'))), 'cancelled',
  'ops can cancel it');
select is((select reserved_float_centavos from public.rider_presence
           where rider_id = '00000000-0000-4000-8000-0000000000f3'), 0::bigint,
  'cancelling mid-shopping releases the rider''s float');
reset role;
select ok(
  exists (select 1 from public.errand_status_events
          where errand_id = pg_temp.eid('rt second') and from_status = 'purchasing'
            and to_status = 'cancelled' and actor_id = '00000000-0000-4000-8000-00000000ad01'),
  'the ops cancel is in the audit trail');

-- Padeliver: refused while picking up and while on the way.
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000000f2');
select pg_temp.create_errand('bogo-city', 'padeliver', 'customer_paid_seller', 0, 'Plaza', 'rt padeliver');
select public.customer_select_rider(pg_temp.eid('rt padeliver'), '00000000-0000-4000-8000-0000000000f4');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000f4');
select public.rider_accept_errand(pg_temp.eid('rt padeliver'));
select public.rider_advance_errand(pg_temp.eid('rt padeliver'), 'picking_up');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000f2');
select throws_like($$select public.cancel_active_errand(pg_temp.eid('rt padeliver'))$$,
  '%already started%', 'a customer cannot cancel while the rider is picking up');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000f4');
select public.rider_advance_errand(pg_temp.eid('rt padeliver'), 'in_transit');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000f2');
select throws_like($$select public.cancel_active_errand(pg_temp.eid('rt padeliver'))$$,
  '%already started%', 'a customer cannot cancel while the rider is on the way');
reset role;

select * from finish();
rollback;
