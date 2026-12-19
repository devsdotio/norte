-- F3.1 / F5.2 — a Padeliver can't be given back once the rider heads to the pickup (20251223090000, decided
-- 2026-12-19): the parcel may already be in hand. Before that the rider can still give it back. The sweep gives back
-- only jobs not started (confirmed); a pickup that stops moving is left for ops. Run with: pnpm test:db
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

-- create_errand is service_role only (ADR-031); this wrapper runs it as service_role for the acting customer.
create function pg_temp.create_parcel(p_desc text) returns public.errands
language sql security definer as $w$
  select public.create_errand('bogo-city', 'padeliver', 'customer_paid_seller', 0, 'Plaza', p_desc, null,
    'Shop on Rizal St.', null, false);
$w$;
alter function pg_temp.create_parcel(text) owner to service_role;
grant execute on function pg_temp.create_parcel(text) to public;

-- c1: customer · d1, d2: riders
create function pg_temp.u(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000052' || p)::uuid
$$;
grant execute on function pg_temp.u(text) to public;
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at)
select pg_temp.u(x.k), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', x.phone, now()
from (values ('c1', '639990005201'), ('d1', '639990005202'), ('d2', '639990005203')) as x (k, phone);
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values
  (pg_temp.u('d1'), 2, 'approved'), (pg_temp.u('d2'), 2, 'approved');
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason)
select pg_temp.u(k), 'adjustment', 100000, pg_temp.u(k), 'test fixture credit' from unnest(array['d1', 'd2']) as k;
-- Only this test's riders are online (rolled back).
update public.rider_presence set online = false;

create function pg_temp.as_(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.as_(text) to public;
create function pg_temp.e(p_desc text) returns public.errands language sql security definer as
  'select * from public.errands where description = p_desc';
grant execute on function pg_temp.e(text) to public;

set local role authenticated;
select pg_temp.as_('d1');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select public.rider_update_declared_cash(150000);
select pg_temp.as_('d2');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select public.rider_update_declared_cash(150000);

select pg_temp.as_('c1');
select pg_temp.create_parcel('pp before');   -- d1 gives it back before heading out
select pg_temp.create_parcel('pp heading');  -- d2 heads to the pickup
select public.customer_select_rider((pg_temp.e('pp before')).id, pg_temp.u('d1'));
select public.customer_select_rider((pg_temp.e('pp heading')).id, pg_temp.u('d2'));

-- 1. The rider gives back before heading to the pickup, not after -------------------------------------------
select pg_temp.as_('d1');
select public.rider_accept_errand((pg_temp.e('pp before')).id);
select is((select status from public.rider_release_errand((pg_temp.e('pp before')).id, 'too_far')), 'awaiting_rider',
  'a Padeliver can be given back before the rider heads to the pickup');

select pg_temp.as_('d2');
select public.rider_accept_errand((pg_temp.e('pp heading')).id);
select public.rider_advance_errand((pg_temp.e('pp heading')).id, 'picking_up');
select throws_like(format('select public.rider_release_errand(%L, %L)', (pg_temp.e('pp heading')).id, 'vehicle'),
  '%can''t be given back%', 'once heading to the pickup it can''t be given back: the parcel may be in hand');
reset role;
select is((pg_temp.e('pp heading')).status, 'picking_up', 'the errand stays with the rider');
select is((pg_temp.e('pp heading')).rider_id, pg_temp.u('d2'), 'and with the same rider');

-- 2. The sweep leaves a stalled pickup for ops ----------------------------------------------------------------
update public.errands set status_changed_at = now() - interval '3 hours' where id = (pg_temp.e('pp heading')).id;
select set_config('request.jwt.claims', '', true);
select public.expire_stale_jobs();
select is((pg_temp.e('pp heading')).status, 'picking_up', 'a pickup idle for 3 hours is not given back by the server');
select is((select count(*)::int from public.errand_rider_releases where errand_id = (pg_temp.e('pp heading')).id), 0,
  'and no give-back is recorded for it');

select * from finish();
rollback;
