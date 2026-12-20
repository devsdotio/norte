-- F5.2 — only riders with a location from the last 10 minutes are offered and can be picked (20251217090000,
-- PHASE1_BOGO.riderLocationMaxAgeMinutes). No background GPS (F5.3): a rider with Norte closed stops being offered.
-- Run with: pnpm test:db
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();
-- These tests place several orders per customer: treat every customer as past the new-customer rules
-- (20251231090000 allows a new customer one open COD Pabili; customer_starter_cap covers that).
update public.payment_settings set new_customer_until_delivered = 0 where id;

create function pg_temp.create_errand(p_desc text) returns public.errands language sql security definer as $w$
  select public.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 10000, 'Plaza', p_desc, null, null, null, false);
$w$;
alter function pg_temp.create_errand(text) owner to service_role;
grant execute on function pg_temp.create_errand(text) to public;

-- c1: customer · f1: rider
create function pg_temp.u(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000020' || p)::uuid
$$;
grant execute on function pg_temp.u(text) to public;
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at)
select pg_temp.u(x.k), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', x.phone, now()
from (values ('c1', '639990002001'), ('f1', '639990002002')) as x (k, phone);
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values (pg_temp.u('f1'), 2, 'approved');
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason)
values (pg_temp.u('f1'), 'adjustment', 100000, pg_temp.u('f1'), 'test fixture credit');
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
create function pg_temp.located(p_age interval) returns void language sql security definer as
  $$update public.rider_presence set last_location_at = now() - p_age where rider_id = pg_temp.u('f1')$$;
grant execute on function pg_temp.located(interval) to public;
create function pg_temp.listed() returns boolean language sql security definer as
  $$select exists (select 1 from public.match_riders_nearby('bogo-city', 124.0, 11.05, 'pabili', 'rider_fronts_cod', 10000)
                   where rider_id = pg_temp.u('f1'))$$;
grant execute on function pg_temp.listed() to public;

set local role authenticated;
select pg_temp.as_('f1');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select public.rider_update_declared_cash(150000);
select pg_temp.as_('c1');
select pg_temp.create_errand('fr nine');
select pg_temp.create_errand('fr eleven');
select pg_temp.create_errand('fr none');
select pg_temp.create_errand('fr back');

select ok(pg_temp.listed(), 'a rider who just went online is listed');

select pg_temp.located(interval '9 minutes');
select ok(pg_temp.listed(), 'a location 9 minutes old is still listed');
select is((select status from public.customer_select_rider(pg_temp.eid('fr nine'), pg_temp.u('f1'))), 'awaiting_confirm',
  'and the rider can be picked');
select public.customer_cancel_errand(pg_temp.eid('fr nine'));

select pg_temp.located(interval '11 minutes');
select ok(not pg_temp.listed(), 'a location 11 minutes old is not listed');
select throws_like(format('select public.customer_select_rider(%L, %L)', pg_temp.eid('fr eleven'), pg_temp.u('f1')),
  '%location is out of date%', 'and a pick made from an older list is refused');
select is((select status from public.errands where id = pg_temp.eid('fr eleven')), 'awaiting_rider', 'the errand still waits');

reset role;
update public.rider_presence set last_location_at = null where rider_id = pg_temp.u('f1');
set local role authenticated;
select pg_temp.as_('c1');
select ok(not pg_temp.listed(), 'no location time: not listed');
select throws_like(format('select public.customer_select_rider(%L, %L)', pg_temp.eid('fr none'), pg_temp.u('f1')),
  '%location is out of date%', 'and not picked');

select pg_temp.as_('f1');
select public.rider_update_location(124.0, 11.05);
select pg_temp.as_('c1');
select ok(pg_temp.listed(), 'once the app sends a location again, the rider is listed');
select is((select status from public.customer_select_rider(pg_temp.eid('fr back'), pg_temp.u('f1'))), 'awaiting_confirm',
  'and can be picked');

reset role;
select ok(public.rider_location_is_fresh(now() - interval '599 seconds')
          and not public.rider_location_is_fresh(now() - interval '601 seconds')
          and not public.rider_location_is_fresh(null),
  'the limit is 10 minutes');

select * from finish();
rollback;
