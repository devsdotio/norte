-- F1.11 — suspending a customer cancels their orders still waiting for a rider, and no rider can be picked for,
-- or accept, a suspended customer's order (20260118090000; audit 2026-12-28 §2 #4). Orders already under way
-- carry on: ops cancel those by hand. Run with: pnpm test:db
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();
-- Several orders for one customer: past the new-customer rules (customer_starter_cap covers those).
update public.payment_settings set new_customer_until_delivered = 0 where id;

-- create_errand is service_role only (ADR-031); this wrapper runs it as service_role, auth.uid() is the customer.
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
  ('00000000-0000-4000-8000-0000000118c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990011801', now()),
  ('00000000-0000-4000-8000-0000000118c2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990011802', now()),
  ('00000000-0000-4000-8000-0000000118a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990011803', now()),
  ('00000000-0000-4000-8000-0000000118a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990011804', now()),
  ('00000000-0000-4000-8000-0000000118ad', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990011805', now());
-- c1: the customer ops suspend · c2: another customer · a1, a2: riders · ad: admin
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values
  ('00000000-0000-4000-8000-0000000118a1', 2, 'approved'),
  ('00000000-0000-4000-8000-0000000118a2', 2, 'approved');
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason) values
  ('00000000-0000-4000-8000-0000000118a1', 'adjustment', 100000, '00000000-0000-4000-8000-0000000118a1', 'test fixture credit'),
  ('00000000-0000-4000-8000-0000000118a2', 'adjustment', 100000, '00000000-0000-4000-8000-0000000118a2', 'test fixture credit');
update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-0000000118ad';

create function pg_temp.act_as(p_id text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.act_as(text) to public;
create function pg_temp.eid(p_desc text) returns uuid language sql security definer as
  'select id from public.errands where description = p_desc';
grant execute on function pg_temp.eid(text) to public;
create function pg_temp.st(p_desc text) returns text language sql security definer as
  'select status::text from public.errands where description = p_desc';
grant execute on function pg_temp.st(text) to public;

-- Fixtures: two riders online; c1 has an order with no rider yet, one picked but not accepted, one accepted, one
-- being shopped; c2 has an order waiting for a rider.
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000118a1');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select public.rider_update_declared_cash(150000);
select pg_temp.act_as('00000000-0000-4000-8000-0000000118a2');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select public.rider_update_declared_cash(150000);
select pg_temp.act_as('00000000-0000-4000-8000-0000000118c2');
select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 10000, 'Plaza', 'sw other customer');
select pg_temp.act_as('00000000-0000-4000-8000-0000000118c1');
select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 10000, 'Plaza', 'sw no rider');
select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 10000, 'Plaza', 'sw picked');
select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 10000, 'Plaza', 'sw accepted');
select public.customer_select_rider(pg_temp.eid('sw picked'), '00000000-0000-4000-8000-0000000118a1');
select public.customer_select_rider(pg_temp.eid('sw accepted'), '00000000-0000-4000-8000-0000000118a2');
select pg_temp.act_as('00000000-0000-4000-8000-0000000118a2');
select public.rider_accept_errand(pg_temp.eid('sw accepted'));
reset role;

select is(array[pg_temp.st('sw no rider'), pg_temp.st('sw picked'), pg_temp.st('sw accepted')],
  array['awaiting_rider', 'awaiting_confirm', 'confirmed'], 'fixture: one order per stage');

delete from public.push_outbox where recipient_id::text like '00000000-0000-4000-8000-0000000118%';

-- 1. Suspending cancels what is still waiting for a rider --------------------------------
select public.admin_set_customer_status('00000000-0000-4000-8000-0000000118ad', '00000000-0000-4000-8000-0000000118c1',
  'suspended', 'Fake orders reported by two riders');

select is(pg_temp.st('sw no rider'), 'cancelled', 'an order with no rider yet is cancelled');
select is(pg_temp.st('sw picked'), 'cancelled', 'an order whose rider has not accepted yet is cancelled');
select is((select rider_id from public.errands where id = pg_temp.eid('sw picked')), null,
  'the picked rider is taken off the cancelled order');
select is(pg_temp.st('sw accepted'), 'confirmed', 'an order a rider already accepted carries on (ops decide)');
select is(pg_temp.st('sw other customer'), 'awaiting_rider', 'another customer''s order is untouched');

select is(
  (select count(*)::int from public.errand_status_events as ev
   where ev.errand_id in (pg_temp.eid('sw no rider'), pg_temp.eid('sw picked'))
     and ev.to_status = 'cancelled' and ev.actor_id = '00000000-0000-4000-8000-0000000118ad'
     and ev.note = 'your account is on hold. Contact Norte support.'),
  2, 'each cancel is logged against the admin, with a note the customer can be shown');
select ok(
  not exists (select 1 from public.errand_status_events as ev
              where ev.errand_id in (pg_temp.eid('sw no rider'), pg_temp.eid('sw picked')) and ev.note like '%Fake orders%'),
  'the admin''s reason for suspending never reaches the order''s history');

select ok(
  exists (select 1 from public.push_outbox as o
          where o.recipient_id = '00000000-0000-4000-8000-0000000118a1' and o.kind = 'job_cancelled'
            and o.data ->> 'errandId' = pg_temp.eid('sw picked')::text),
  'the picked rider is told the job was called off');

-- 2. Nobody can pick or accept a rider for a suspended customer ---------------------------
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000118a1');
select throws_ok(format('select public.rider_accept_errand(%L)', pg_temp.eid('sw picked')), 'errand not found',
  'the picked rider cannot accept the cancelled order (they were taken off it)');

-- The accepted rider gives the job back: it returns to waiting, and c1 cannot pick anyone for it.
select pg_temp.act_as('00000000-0000-4000-8000-0000000118a2');
select is((select status::text from public.rider_release_errand(pg_temp.eid('sw accepted'), 'too_far')), 'awaiting_rider',
  'fixture: the rider gives the accepted order back');
select pg_temp.act_as('00000000-0000-4000-8000-0000000118c1');
select throws_ok(
  format('select public.customer_select_rider(%L, %L)', pg_temp.eid('sw accepted'), '00000000-0000-4000-8000-0000000118a1'),
  'Your account is on hold. Contact Norte support.',
  'a suspended customer cannot pick a rider for a waiting order');
reset role;
-- Anyone else (a rider, ops, a job): signed in as nobody here.
select set_config('request.jwt.claims', '', true);

select throws_ok(
  format($q$update public.errands set status = 'awaiting_confirm', rider_id = %L where id = %L$q$,
    '00000000-0000-4000-8000-0000000118a1', pg_temp.eid('sw accepted')),
  'This job is no longer available.',
  'no path can hand a suspended customer''s order to a rider');
select throws_ok(
  format($q$update public.errands set status = 'confirmed', rider_id = %L where id = %L$q$,
    '00000000-0000-4000-8000-0000000118a1', pg_temp.eid('sw accepted')),
  'This job is no longer available.',
  'no path can confirm a rider (Fastest rider accept) on a suspended customer''s order');

-- 3. The customer can still cancel it, and other customers are unaffected -----------------
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000118c2');
select lives_ok(
  format('select public.customer_select_rider(%L, %L)', pg_temp.eid('sw other customer'), '00000000-0000-4000-8000-0000000118a1'),
  'another customer still picks a rider');
select pg_temp.act_as('00000000-0000-4000-8000-0000000118c1');
select lives_ok(format('select public.customer_cancel_errand(%L)', pg_temp.eid('sw accepted')),
  'a suspended customer can still cancel their own waiting order');
reset role;

-- 4. Reinstating does not undo the cancels, and orders flow again -------------------------
select public.admin_set_customer_status('00000000-0000-4000-8000-0000000118ad', '00000000-0000-4000-8000-0000000118c1',
  'active', null);
select is(pg_temp.st('sw no rider'), 'cancelled', 'reinstating leaves the cancelled orders cancelled');
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000118c1');
select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 10000, 'Plaza', 'sw after reinstate');
select lives_ok(
  format('select public.customer_select_rider(%L, %L)', pg_temp.eid('sw after reinstate'), '00000000-0000-4000-8000-0000000118a2'),
  'a reinstated customer picks a rider again');
reset role;

-- 5. Suspending a customer whose picked rider has not accepted yet --------------------------------
select lives_ok(
  $$select public.admin_set_customer_status('00000000-0000-4000-8000-0000000118ad', '00000000-0000-4000-8000-0000000118c2',
    'suspended', 'Testing a suspension with an order in hand')$$,
  'suspending works whatever the customer has open');
select is(pg_temp.st('sw other customer'), 'cancelled',
  'c2''s picked-but-not-accepted order is cancelled by their suspension');

select * from finish();
rollback;
