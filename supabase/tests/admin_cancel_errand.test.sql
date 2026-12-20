-- F7.4 — ops cancels an open errand (20251204140000). Run with: pnpm test:db
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();
-- These tests place several orders per customer: treat every customer as past the new-customer rules
-- (20251231090000 allows a new customer one open COD Pabili; customer_starter_cap covers that).
update public.payment_settings set new_customer_until_delivered = 0 where id;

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
  ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000051', now()),
  ('00000000-0000-4000-8000-0000000000d2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000052', now()),
  ('00000000-0000-4000-8000-0000000000d3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000053', now()),
  ('00000000-0000-4000-8000-0000000000d4', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000054', now());
-- d1: customer · d2: rider · d3: admin · d4: another rider
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values
  ('00000000-0000-4000-8000-0000000000d2', 2, 'approved'),
  ('00000000-0000-4000-8000-0000000000d4', 2, 'approved');
-- Fixture (ADR-028, 20251204170000): test riders get ₱1,000 of commission credit to go online and accept.
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason)
select rp.profile_id, 'adjustment', 100000, rp.profile_id, 'test fixture credit'
from public.rider_profiles as rp
where rp.profile_id::text like '00000000-0000-4000-8000-%'
  and not exists (select 1 from public.rider_credit_ledger as l where l.rider_id = rp.profile_id);
update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-0000000000d3';

create function pg_temp.act_as(p_id text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.act_as(text) to public;
create function pg_temp.eid(p_desc text) returns uuid language sql security definer as
  'select id from public.errands where description = p_desc';
grant execute on function pg_temp.eid(text) to public;

-- 1. Only the service role can call it ------------------------------------------------
select ok(not has_function_privilege('authenticated', 'public.admin_cancel_errand(uuid, uuid, text)', 'execute'),
  'apps cannot call admin_cancel_errand');
select ok(not has_function_privilege('anon', 'public.admin_cancel_errand(uuid, uuid, text)', 'execute'),
  'signed-out clients cannot call admin_cancel_errand');
select ok(has_function_privilege('service_role', 'public.admin_cancel_errand(uuid, uuid, text)', 'execute'),
  'web-admin (service role) can call admin_cancel_errand');

-- Fixtures: rider online with cash; customer orders, picks d2, rider starts shopping.
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000000d2');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select public.rider_update_declared_cash(150000);
select pg_temp.act_as('00000000-0000-4000-8000-0000000000d4');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select public.rider_update_declared_cash(150000);
select pg_temp.act_as('00000000-0000-4000-8000-0000000000d1');
select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 10000, 'Plaza', 'ac shopping');
select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 10000, 'Plaza', 'ac waiting');
select public.customer_select_rider(pg_temp.eid('ac shopping'), '00000000-0000-4000-8000-0000000000d2');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000d2');
select public.rider_accept_errand(pg_temp.eid('ac shopping'));
select public.rider_advance_errand(pg_temp.eid('ac shopping'), 'purchasing');
reset role;

select ok((select reserved_float_centavos from public.rider_presence
           where rider_id = '00000000-0000-4000-8000-0000000000d2') > 0,
  'fixture: the rider has float reserved for the job');

-- 2. Refusals --------------------------------------------------------------------------
select throws_ok(
  $$select public.admin_cancel_errand('00000000-0000-4000-8000-0000000000d1', pg_temp.eid('ac shopping'), 'Rider not answering calls')$$,
  '42501', 'admin required', 'a non-admin cannot cancel');
select throws_ok(
  $$select public.admin_cancel_errand('00000000-0000-4000-8000-0000000000d3', pg_temp.eid('ac shopping'), '  short  ')$$,
  '22023', null, 'a reason under 10 characters is refused');
select throws_ok(
  $$select public.admin_cancel_errand('00000000-0000-4000-8000-0000000000d3', pg_temp.eid('ac shopping'), null)$$,
  '22023', null, 'a missing reason is refused');
select throws_ok(
  $$select public.admin_cancel_errand('00000000-0000-4000-8000-0000000000d3', gen_random_uuid(), 'Rider not answering calls')$$,
  'P0001', 'errand not found', 'an unknown errand is refused');
select throws_ok(
  $$select public.admin_cancel_errand('00000000-0000-4000-8000-0000000000d2', pg_temp.eid('ac shopping'), 'Rider not answering calls')$$,
  '42501', null, 'fixture check: a non-admin rider is refused');
select set_config('request.jwt.claims', '', true);
update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-0000000000d1';
select throws_ok(
  $$select public.admin_cancel_errand('00000000-0000-4000-8000-0000000000d1', pg_temp.eid('ac shopping'), 'Cancel my own errand')$$,
  '42501', 'You cannot cancel an errand you are part of.', 'an admin cannot cancel an errand they are part of');
update public.profiles set role = 'customer' where id = '00000000-0000-4000-8000-0000000000d1';
select is((select status from public.errands where id = pg_temp.eid('ac shopping')), 'purchasing',
  'refused calls leave the errand alone');

-- 3. Cancel mid-shopping: float released, rider kept, reason logged ---------------------
select is(
  (select status from public.admin_cancel_errand('00000000-0000-4000-8000-0000000000d3',
     pg_temp.eid('ac shopping'), '  Rider not answering calls for 40 min  ')),
  'cancelled', 'an admin can cancel while the rider is shopping');
select is((select reserved_float_centavos from public.rider_presence
           where rider_id = '00000000-0000-4000-8000-0000000000d2'), 0::bigint,
  'the rider''s reserved float is released');
select is((select reserved_float_centavos from public.errands where id = pg_temp.eid('ac shopping')), 0::bigint,
  'the errand holds no float');
select is((select rider_id from public.errands where id = pg_temp.eid('ac shopping')),
  '00000000-0000-4000-8000-0000000000d2'::uuid, 'an accepted job keeps its rider on record');
select ok(
  exists (select 1 from public.errand_status_events
          where errand_id = pg_temp.eid('ac shopping') and from_status = 'purchasing'
            and to_status = 'cancelled' and actor_id = '00000000-0000-4000-8000-0000000000d3'
            and note = 'Rider not answering calls for 40 min'),
  'the audit trail records the admin and the trimmed reason');
select throws_like(
  $$select public.admin_cancel_errand('00000000-0000-4000-8000-0000000000d3', pg_temp.eid('ac shopping'), 'Cancel it again please')$$,
  '%already cancelled%', 'a cancelled errand cannot be cancelled again');

-- The customer and rider can read the reason (existing participant policy).
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000000d1');
select is((select note from public.errand_status_events
           where errand_id = pg_temp.eid('ac shopping') and to_status = 'cancelled'),
  'Rider not answering calls for 40 min', 'the customer sees why ops cancelled');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000d2');
select is((select note from public.errand_status_events
           where errand_id = pg_temp.eid('ac shopping') and to_status = 'cancelled'),
  'Rider not answering calls for 40 min', 'the rider sees why ops cancelled');
select throws_ok(
  $$insert into public.errand_status_events (errand_id, to_status, note) values (pg_temp.eid('ac shopping'), 'cancelled', 'forged reason here')$$,
  '42501', null, 'apps cannot write status events or notes');
select throws_ok(
  $$update public.errand_status_events set note = 'changed by the app' where errand_id = pg_temp.eid('ac shopping')$$,
  '42501', null, 'apps cannot change a note');
-- The rider is free for another job.
select pg_temp.act_as('00000000-0000-4000-8000-0000000000d1');
select public.customer_select_rider(pg_temp.eid('ac waiting'), '00000000-0000-4000-8000-0000000000d2');
reset role;

-- 4. Cancel a pick that is waiting for the rider: the pick is cleared --------------------
select is(
  (select status from public.admin_cancel_errand('00000000-0000-4000-8000-0000000000d3',
     pg_temp.eid('ac waiting'), 'Customer asked ops by phone')),
  'cancelled', 'an admin can cancel a pick waiting for the rider');
select is((select rider_id from public.errands where id = pg_temp.eid('ac waiting')), null::uuid,
  'the unaccepted pick is cleared');
select is((select confirm_expires_at from public.errands where id = pg_temp.eid('ac waiting')), null::timestamptz,
  'the confirm window is cleared');

-- 5. Other open statuses: confirmed (Pabili) and in_transit (Padeliver) ---------------------
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000000d1');
select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 10000, 'Plaza', 'ac confirmed');
select public.customer_select_rider(pg_temp.eid('ac confirmed'), '00000000-0000-4000-8000-0000000000d2');
select pg_temp.create_errand('bogo-city', 'padeliver', 'customer_paid_seller', 0, 'Plaza', 'ac on the way');
select public.customer_select_rider(pg_temp.eid('ac on the way'), '00000000-0000-4000-8000-0000000000d4');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000d2');
select public.rider_accept_errand(pg_temp.eid('ac confirmed'));
select pg_temp.act_as('00000000-0000-4000-8000-0000000000d4');
select public.rider_accept_errand(pg_temp.eid('ac on the way'));
select public.rider_advance_errand(pg_temp.eid('ac on the way'), 'picking_up');
select public.rider_advance_errand(pg_temp.eid('ac on the way'), 'in_transit');
reset role;
select is(
  (select status from public.admin_cancel_errand('00000000-0000-4000-8000-0000000000d3',
     pg_temp.eid('ac confirmed'), 'Customer changed their mind')),
  'cancelled', 'an admin can cancel a confirmed errand');
select is(
  (select status from public.admin_cancel_errand('00000000-0000-4000-8000-0000000000d3',
     pg_temp.eid('ac on the way'), 'Rider phone off while on the way')),
  'cancelled', 'an admin can cancel while the rider is on the way');
select is((select coalesce(sum(reserved_float_centavos), 0) from public.rider_presence
           where rider_id in ('00000000-0000-4000-8000-0000000000d2', '00000000-0000-4000-8000-0000000000d4')),
  0::numeric, 'no float stays reserved for cancelled jobs');

-- 6. The note column is bounded ------------------------------------------------------------
select throws_ok(
  $$insert into public.errand_status_events (errand_id, to_status, note)
    values (pg_temp.eid('ac waiting'), 'cancelled', repeat('x', 501))$$,
  '23514', null, 'a note over 500 characters is refused');

select * from finish();
rollback;
