-- F5.2 / F7.4 — riders can't cancel a job (20251222090000). Before buying or picking up they give it back
-- (rider_release_errand); after that ops cancels (admin_cancel_errand). cancel_active_errand is the customer's, while the
-- rider has only accepted. Run with: pnpm test:db
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();
-- These tests place several orders per customer: treat every customer as past the new-customer rules
-- (20251231090000 allows a new customer one open COD Pabili; customer_starter_cap covers that).
update public.payment_settings set new_customer_until_delivered = 0 where id;

create function pg_temp.create_errand(p_kind text, p_mode text, p_goods bigint, p_desc text) returns public.errands
language sql security definer as $w$
  select public.create_errand('bogo-city', p_kind, p_mode, p_goods, 'Plaza', p_desc, null,
    case when p_kind = 'padeliver' then 'Shop on Rizal St.' end, null, false);
$w$;
alter function pg_temp.create_errand(text, text, bigint, text) owner to service_role;
grant execute on function pg_temp.create_errand(text, text, bigint, text) to public;

-- c1: customer · d1, d2: riders · a1: ops
create function pg_temp.u(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000042' || p)::uuid
$$;
grant execute on function pg_temp.u(text) to public;
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at)
select pg_temp.u(x.k), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', x.phone, now()
from (values ('c1', '639990004201'), ('d1', '639990004202'), ('d2', '639990004203'), ('a1', '639990004204'))
  as x (k, phone);
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values
  (pg_temp.u('d1'), 2, 'approved'), (pg_temp.u('d2'), 2, 'approved');
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason)
select pg_temp.u(k), 'adjustment', 100000, pg_temp.u(k), 'test fixture credit' from unnest(array['d1', 'd2']) as k;
update public.profiles set role = 'admin' where id = pg_temp.u('a1');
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
create function pg_temp.st(p_desc text) returns text language sql security definer as
  'select status from public.errands where description = p_desc';
grant execute on function pg_temp.st(text) to public;
create function pg_temp.ops_cancel(p_desc text) returns public.errands language sql security definer as
  $o$select * from public.admin_cancel_errand(pg_temp.u('a1'), pg_temp.eid(p_desc), 'Rider asked ops to cancel the job')$o$;
grant execute on function pg_temp.ops_cancel(text) to public;
-- Puts p_desc with rider p at p_status, through the same RPCs the apps use.
create function pg_temp.job(p_kind text, p_desc text, p_rider text, p_status text) returns void language plpgsql as $$
begin
  perform pg_temp.as_('c1');
  perform pg_temp.create_errand(p_kind, case when p_kind = 'padeliver' then 'customer_paid_seller' else 'rider_fronts_cod' end,
    case when p_kind = 'padeliver' then 0 else 10000 end, p_desc);
  perform public.customer_select_rider(pg_temp.eid(p_desc), pg_temp.u(p_rider));
  perform pg_temp.as_(p_rider);
  perform public.rider_accept_errand(pg_temp.eid(p_desc));
  if p_status in ('purchasing', 'picking_up') then
    perform public.rider_advance_errand(pg_temp.eid(p_desc), p_status);
  end if;
end $$;
grant execute on function pg_temp.job(text, text, text, text) to public;

set local role authenticated;
select pg_temp.as_('d1');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select public.rider_update_declared_cash(150000);
select pg_temp.as_('d2');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select public.rider_update_declared_cash(150000);

-- 1. The rider is refused at every stage ------------------------------------------------------------
select pg_temp.job('pabili', 'rc accepted', 'd1', 'confirmed');
select throws_like($$select public.cancel_active_errand(pg_temp.eid('rc accepted'))$$, '%give it back%',
  'a rider cannot cancel an accepted job: they give it back instead');
select is(pg_temp.st('rc accepted'), 'confirmed', 'the job is unchanged');
select lives_ok($$select public.rider_release_errand(pg_temp.eid('rc accepted'), 'vehicle')$$,
  'giving it back still works');

select pg_temp.job('pabili', 'rc shopping', 'd1', 'purchasing');
select throws_ok($$select public.cancel_active_errand(pg_temp.eid('rc shopping'))$$, '42501', null,
  'a rider cannot cancel while shopping');
select is(pg_temp.st('rc shopping'), 'purchasing', 'the job carries on');
select is((select status from pg_temp.ops_cancel('rc shopping')), 'cancelled', 'ops can cancel it');
select pg_temp.as_('d1');
select is((select count(*)::int from public.errand_cancel_cases where errand_id = pg_temp.eid('rc shopping')), 1,
  'and the rider''s spent cash becomes a case to settle');
select public.rider_update_declared_cash(150000);

select pg_temp.job('padeliver', 'rc pickup', 'd2', 'picking_up');
select throws_ok($$select public.cancel_active_errand(pg_temp.eid('rc pickup'))$$, '42501', null,
  'a rider cannot cancel on the way to a pickup');
select pg_temp.as_('d2');
select public.rider_advance_errand(pg_temp.eid('rc pickup'), 'in_transit');
select throws_ok($$select public.cancel_active_errand(pg_temp.eid('rc pickup'))$$, '42501', null,
  'or with the parcel in hand');
select is(pg_temp.st('rc pickup'), 'in_transit', 'the delivery carries on');

-- 2. The customer, while the rider has only accepted ------------------------------------------------
select pg_temp.job('pabili', 'rc customer', 'd1', 'confirmed');
select pg_temp.as_('c1');
select is((select status from public.cancel_active_errand(pg_temp.eid('rc customer'))), 'cancelled',
  'the customer can cancel a job their rider has only accepted');
select pg_temp.as_('d1');
select is((select reserved_float_centavos from public.rider_presence where rider_id = pg_temp.u('d1')), 0::bigint,
  'and the rider''s float comes back');

select * from finish();
rollback;
