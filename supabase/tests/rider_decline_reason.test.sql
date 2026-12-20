-- F2.3 — a rider says why they decline a pick (20251227090000): the reason is required, trimmed and capped, and is
-- kept in errand_rider_declines, which the customer can't read (not in the status event's note); only the picked
-- rider can decline; the one-argument version still works.
-- Run with: pnpm test:db
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();
-- These tests place several orders per customer: treat every customer as past the new-customer rules
-- (20251231090000 allows a new customer one open COD Pabili; customer_starter_cap covers that).
update public.payment_settings set new_customer_until_delivered = 0 where id;

-- create_errand is service_role only (ADR-031); this wrapper runs it as service_role for the acting customer.
create function pg_temp.create_errand(p_desc text) returns public.errands
language sql security definer as $w$
  select public.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 20000, 'Plaza', p_desc, null, null, null, false);
$w$;
alter function pg_temp.create_errand(text) owner to service_role;
grant execute on function pg_temp.create_errand(text) to public;

-- c1: customer · d1: picked rider · d2: another rider
create function pg_temp.u(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000027' || p)::uuid
$$;
grant execute on function pg_temp.u(text) to public;
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at)
select pg_temp.u(x.k), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', x.phone, now()
from (values ('c1', '639990002701'), ('d1', '639990002702'), ('d2', '639990002703')) as x (k, phone);
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values
  (pg_temp.u('d1'), 2, 'approved'), (pg_temp.u('d2'), 2, 'approved');
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason)
select pg_temp.u(k), 'adjustment', 100000, pg_temp.u(k), 'test fixture credit' from unnest(array['d1', 'd2']) as k;
update public.rider_presence set online = false;

create function pg_temp.as_(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.as_(text) to public;
create function pg_temp.eid(p_desc text) returns uuid language sql security definer as
  'select id from public.errands where description = p_desc';
grant execute on function pg_temp.eid(text) to public;
create function pg_temp.last_note(p_desc text) returns text language sql security definer as
  $$select note from public.errand_status_events where errand_id = pg_temp.eid(p_desc)
    and from_status = 'awaiting_confirm' and to_status = 'awaiting_rider'$$;
grant execute on function pg_temp.last_note(text) to public;
create function pg_temp.kept_reason(p_desc text) returns text language sql security definer as
  'select reason from public.errand_rider_declines where errand_id = pg_temp.eid(p_desc)';
grant execute on function pg_temp.kept_reason(text) to public;

set local role authenticated;
select pg_temp.as_('d1');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select public.rider_update_declared_cash(150000);
select pg_temp.as_('d2');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select public.rider_update_declared_cash(150000);

-- A pick waiting for d1 ----------------------------------------------------------------------------
select pg_temp.as_('c1');
select pg_temp.create_errand('dr pick');
select public.customer_select_rider(pg_temp.eid('dr pick'), pg_temp.u('d1'));

-- Only the picked rider, and only with a reason -----------------------------------------------------
select pg_temp.as_('d2');
select throws_ok(
  format('select public.rider_decline_errand(%L::uuid, %L)', pg_temp.eid('dr pick'), 'Too far'),
  'P0002', 'errand not found', 'another rider cannot decline it');

select pg_temp.as_('d1');
select throws_ok(
  format('select public.rider_decline_errand(%L::uuid, %L)', pg_temp.eid('dr pick'), '   '),
  '22023', 'Say why you are declining.', 'a blank reason is refused');
select throws_ok(
  format('select public.rider_decline_errand(%L::uuid, null)', pg_temp.eid('dr pick')),
  '22023', 'Say why you are declining.', 'no reason is refused');
select throws_ok(
  format('select public.rider_decline_errand(%L::uuid, %L)', pg_temp.eid('dr pick'), repeat('x', 201)),
  '22023', 'Keep the reason under 200 characters.', 'a reason over 200 characters is refused');

-- Declined with a reason --------------------------------------------------------------------------
select is(
  (select status from public.rider_decline_errand(pg_temp.eid('dr pick'), '  Too far from me  ')),
  'awaiting_rider', 'declining sends it back to the customer');
reset role;
select is((select rider_id from public.errands where id = pg_temp.eid('dr pick')), null::uuid, 'the rider is unassigned');
select is(pg_temp.kept_reason('dr pick'), 'Too far from me', 'the trimmed reason is kept for ops');
select is(pg_temp.last_note('dr pick'), null, 'the status event carries no note (the customer can read events)');
set local role authenticated;

-- Who can read the reason: the rider their own, never the customer ----------------------------------
select pg_temp.as_('c1');
select is((select count(*)::int from public.errand_rider_declines), 0, 'the customer cannot read why the rider declined');
select is((select count(*)::int from public.errand_status_events
  where errand_id = pg_temp.eid('dr pick') and note is not null), 0, 'nor through their errand''s status events');
select pg_temp.as_('d2');
select is((select count(*)::int from public.errand_rider_declines), 0, 'another rider cannot read it');
select pg_temp.as_('d1');
select is((select reason from public.errand_rider_declines), 'Too far from me', 'the rider sees their own decline');
select throws_ok(
  format('insert into public.errand_rider_declines (errand_id, rider_id, reason) values (%L, %L, %L)',
    pg_temp.eid('dr pick'), pg_temp.u('d1'), 'forged'),
  '42501', null, 'a client cannot write a decline directly');

select pg_temp.as_('d1');
select throws_ok(
  format('select public.rider_decline_errand(%L::uuid, %L)', pg_temp.eid('dr pick'), 'Again'),
  'P0002', 'errand not found', 'it cannot be declined twice');

-- Older app builds: the one-argument version still declines, with no note ---------------------------
select pg_temp.as_('c1');
select pg_temp.create_errand('dr old app');
select public.customer_select_rider(pg_temp.eid('dr old app'), pg_temp.u('d1'));
select pg_temp.as_('d1');
select is((select status from public.rider_decline_errand(pg_temp.eid('dr old app'))), 'awaiting_rider',
  'the one-argument decline still works');
reset role;
select is(pg_temp.kept_reason('dr old app'), null, 'and keeps no reason');

-- Grants -------------------------------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.rider_decline_errand(uuid, text)', 'execute'),
  'anon cannot decline');
select ok(has_function_privilege('authenticated', 'public.rider_decline_errand(uuid, text)', 'execute'),
  'signed-in riders can decline');

select * from finish();
rollback;
