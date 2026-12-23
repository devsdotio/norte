-- Audit fixes 2026-12-21, part 2: 20260103110000_audit_pins_dates_settlements.sql.
--   1. Wrong-pin reports are one per pin per rider: the next rider after a give-back can report the same pin.
--   2. Age and licence checks use the Bogo (Asia/Manila) day, not the server's UTC current_date.
--   3. errand_settlements is append-only, for service_role too.
-- Run with: pnpm test:db. Rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();
update public.payment_settings set new_customer_until_delivered = 0 where id;

-- c1 customer · d1, d2 riders
create function pg_temp.u(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000033' || p)::uuid
$$;
grant execute on function pg_temp.u(text) to public;
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at)
select pg_temp.u(x.k), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', x.phone, now()
from (values ('c1', '639990003301'), ('d1', '639990003302'), ('d2', '639990003303')) as x (k, phone);
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values
  (pg_temp.u('d1'), 2, 'approved'), (pg_temp.u('d2'), 2, 'approved');
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason)
select pg_temp.u(k), 'adjustment', 100000, pg_temp.u(k), 'test fixture credit'
from unnest(array['d1', 'd2']) as k;
update public.rider_presence set online = false;
insert into public.rider_presence (rider_id)
select pg_temp.u(k) from unnest(array['d1', 'd2']) as k
on conflict (rider_id) do nothing;
update public.rider_presence set
  online = true,
  zone_id = (select id from public.service_zones where slug = 'bogo-city'),
  declared_cash_centavos = 150000,
  last_location = extensions.ST_SetSRID(extensions.ST_MakePoint(124.0, 11.051), 4326)::extensions.geography,
  last_location_at = now()
where rider_id in (pg_temp.u('d1'), pg_temp.u('d2'));

create function pg_temp.as_(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.as_(text) to public;
create function pg_temp.eid(p_desc text) returns uuid language sql security definer as
  'select id from public.errands where description = p_desc';
grant execute on function pg_temp.eid(text) to public;
create function pg_temp.reports(p_desc text) returns int language sql security definer as
  $$select count(*)::int from public.job_pin_reports where job_kind = 'errand' and job_id = pg_temp.eid(p_desc)$$;
grant execute on function pg_temp.reports(text) to public;

-- 1. A second rider can report the pin the first rider reported -------------------------------------------
set local role authenticated;
select pg_temp.as_('c1');
select public.create_errand_v2(
  (select id from public.quote_delivery('bogo-city', 'padeliver', 124.0, 11.059, 124.0, 11.05, null)),
  'customer_paid_seller', null, 'Plaza', 'p2 pin');
select public.customer_select_rider(pg_temp.eid('p2 pin'), pg_temp.u('d1'));
select pg_temp.as_('d1');
select public.rider_accept_errand(pg_temp.eid('p2 pin'));
select public.rider_report_wrong_pin(pg_temp.eid('p2 pin'), 'dropoff', 'House is two streets over');
reset role;
-- Stands in for the give-back: the job moves to d2, d1's report stays.
update public.errands set rider_id = pg_temp.u('d2') where id = pg_temp.eid('p2 pin');
set local role authenticated;
select pg_temp.as_('d2');
select lives_ok(
  $$select public.rider_report_wrong_pin(pg_temp.eid('p2 pin'), 'dropoff', 'Pin is in the sea')$$,
  'the next rider can report the drop-off pin the first rider already reported');
select is(pg_temp.reports('p2 pin'), 2, 'both riders'' reports are kept');
reset role;
select is((select wrong_pin_reports from public.customer_track_record(pg_temp.u('c1'))), 1,
  'one bad pin reported by two riders counts once against the customer');
set local role authenticated;
select pg_temp.as_('d2');
select throws_ok(
  $$select public.rider_report_wrong_pin(pg_temp.eid('p2 pin'), 'dropoff', null)$$,
  'P0001', 'You already reported this pin. Norte will look into it.',
  'the same rider still reports a pin only once');
reset role;

-- 2. Date checks use the Bogo day -------------------------------------------------------------------------
select ok(
  not exists (
    select 1 from pg_proc as p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('rider_save_identity', 'rider_save_vehicle', 'rider_assert_kyc_complete')
      and p.prosrc ilike '%current_date%'),
  'no rider KYC check uses the server''s UTC current_date');
select is(
  (select count(*)::int from pg_proc as p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('rider_save_identity', 'rider_save_vehicle', 'rider_assert_kyc_complete')
     and p.prosrc like '%Asia/Manila%'),
  3, 'the three KYC checks use the Asia/Manila day');

-- 3. errand_settlements is append-only --------------------------------------------------------------------
select ok(not has_table_privilege('service_role', 'public.errand_settlements', 'UPDATE'),
  'service_role can''t update a settlement');
select ok(not has_table_privilege('service_role', 'public.errand_settlements', 'DELETE'),
  'service_role can''t delete a settlement');
select ok(not has_table_privilege('authenticated', 'public.errand_settlements', 'UPDATE'),
  'apps can''t update a settlement');
select ok(not has_table_privilege('service_role', 'public.errand_settlements', 'INSERT'),
  'service_role can''t write a settlement directly (the settle RPCs do)');
select ok(not has_table_privilege('authenticated', 'public.errand_settlements', 'DELETE'),
  'apps can''t delete a settlement');
select ok(has_table_privilege('service_role', 'public.errand_settlements', 'SELECT'),
  'service_role still reads settlements (admin dashboard)');

select * from finish();
rollback;
