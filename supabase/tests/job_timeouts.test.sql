-- F2.3 / F5.2 — the server handles jobs and riders that stop moving (20251221090000, expire_stale_jobs): an accepted job
-- not started for 30 min is given back, a request nobody picked for 2 h is cancelled, a rider online with no location
-- and no job for 30 min goes offline. Jobs with goods or a parcel in hand are never touched. Run with: pnpm test:db
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();
-- These tests place several orders per customer: treat every customer as past the new-customer rules
-- (20251231090000 allows a new customer one open COD Pabili; customer_starter_cap covers that).
update public.payment_settings set new_customer_until_delivered = 0 where id;

create function pg_temp.create_errand(p_desc text) returns public.errands
language sql security definer as $w$
  select public.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 20000, 'Plaza', p_desc, null, null, null, false);
$w$;
alter function pg_temp.create_errand(text) owner to service_role;
grant execute on function pg_temp.create_errand(text) to public;

-- c1: customer · d1..d5: riders
create function pg_temp.u(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000041' || p)::uuid
$$;
grant execute on function pg_temp.u(text) to public;
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at)
select pg_temp.u(x.k), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', x.phone, now()
from (values ('c1', '639990004101'), ('d1', '639990004102'), ('d2', '639990004103'), ('d3', '639990004104'),
             ('d4', '639990004105'), ('d5', '639990004106')) as x (k, phone);
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status)
select pg_temp.u(k), 2, 'approved' from unnest(array['d1', 'd2', 'd3', 'd4', 'd5']) as k;
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason)
select pg_temp.u(k), 'adjustment', 100000, pg_temp.u(k), 'test fixture credit'
from unnest(array['d1', 'd2', 'd3', 'd4', 'd5']) as k;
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
create function pg_temp.e(p_desc text) returns public.errands language sql security definer as
  'select * from public.errands where description = p_desc';
grant execute on function pg_temp.e(text) to public;
create function pg_temp.credit(p text) returns bigint language sql security definer as
  'select coalesce(sum(amount_centavos), 0)::bigint from public.rider_credit_ledger where rider_id = pg_temp.u(p)';
grant execute on function pg_temp.credit(text) to public;
create function pg_temp.reserved(p text) returns bigint language sql security definer as
  'select reserved_float_centavos from public.rider_presence where rider_id = pg_temp.u(p)';
grant execute on function pg_temp.reserved(text) to public;
create function pg_temp.online(p text) returns boolean language sql security definer as
  'select online from public.rider_presence where rider_id = pg_temp.u(p)';
grant execute on function pg_temp.online(text) to public;

set local role authenticated;
select pg_temp.as_('d1');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select public.rider_update_declared_cash(150000);
select pg_temp.as_('d2');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select public.rider_update_declared_cash(150000);
select pg_temp.as_('d4');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select public.rider_update_declared_cash(150000);

select pg_temp.as_('c1');
select pg_temp.create_errand('to late');      -- accepted by d1, 31 min ago
select pg_temp.create_errand('to recent');    -- accepted by d2, 29 min ago
select pg_temp.create_errand('to shopping');  -- shopping with d4, 3 h ago
select pg_temp.create_errand('to unpicked');  -- nobody picked, 2 h ago
select pg_temp.create_errand('to waiting');   -- nobody picked, 119 min ago
select public.customer_select_rider(pg_temp.eid('to late'), pg_temp.u('d1'));
select public.customer_select_rider(pg_temp.eid('to recent'), pg_temp.u('d2'));
select public.customer_select_rider(pg_temp.eid('to shopping'), pg_temp.u('d4'));
select pg_temp.as_('d1');
select public.rider_accept_errand(pg_temp.eid('to late'));
select pg_temp.as_('d2');
select public.rider_accept_errand(pg_temp.eid('to recent'));
select pg_temp.as_('d4');
select public.rider_accept_errand(pg_temp.eid('to shopping'));
select public.rider_advance_errand(pg_temp.eid('to shopping'), 'purchasing');
reset role;

-- 1. The status clock -------------------------------------------------------------------------------------
select ok((pg_temp.e('to late')).status_changed_at > now() - interval '1 minute', 'a status change sets status_changed_at');
update public.errands set status_changed_at = now() - interval '1 hour' where id = pg_temp.eid('to waiting');
update public.errands set dropoff_landmark = 'Plaza, by the fountain' where id = pg_temp.eid('to waiting');
select ok((pg_temp.e('to waiting')).status_changed_at < now() - interval '59 minutes', 'other changes leave it alone');

update public.errands set status_changed_at = now() - interval '31 minutes' where id = pg_temp.eid('to late');
update public.errands set status_changed_at = now() - interval '29 minutes' where id = pg_temp.eid('to recent');
update public.errands set status_changed_at = now() - interval '3 hours' where id = pg_temp.eid('to shopping');
update public.errands set status_changed_at = now() - interval '121 minutes' where id = pg_temp.eid('to unpicked');
update public.errands set status_changed_at = now() - interval '119 minutes' where id = pg_temp.eid('to waiting');

-- Riders: d3 online, no job, silent for 31 min; d4 the same but shopping; d5 online and recently heard from.
-- The presence trigger stamps updated_at with now(); off while backdating (rolled back).
alter table public.rider_presence disable trigger rider_presence_set_updated_at;
insert into public.rider_presence (rider_id, online, zone_id, last_location, last_location_at, updated_at)
select pg_temp.u(k), true, (select id from public.service_zones where slug = 'bogo-city'),
  extensions.ST_SetSRID(extensions.ST_MakePoint(124.0, 11.05), 4326)::extensions.geography, at, at
from (values ('d3', now() - interval '31 minutes'), ('d5', now() - interval '29 minutes')) as x (k, at)
on conflict (rider_id) do update
  set online = true, zone_id = excluded.zone_id, last_location = excluded.last_location,
      last_location_at = excluded.last_location_at, updated_at = excluded.updated_at;
update public.rider_presence
set last_location_at = now() - interval '2 hours', updated_at = now() - interval '2 hours'
where rider_id = pg_temp.u('d4');
alter table public.rider_presence enable trigger rider_presence_set_updated_at;

create temp table before_ as select pg_temp.credit('d1') as credit_d1, pg_temp.reserved('d1') as reserved_d1;
select ok((select reserved_d1 > 0 from before_), 'd1 has float reserved for the late job');
delete from public.push_outbox;

-- 2. Who may run the sweep ------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_('d1');
select throws_ok('select public.expire_stale_jobs()', '42501', null, 'a rider cannot run the sweep');
reset role;
set local role service_role;
select throws_ok('select public.expire_stale_jobs()', '42501', null, 'nor can the service role: only cron runs it');
reset role;
select ok(exists (select 1 from cron.job where jobname = 'expire-stale-jobs' and schedule = '* * * * *'),
  'the sweep runs every minute');

-- Cron runs with no signed-in user (push_enqueue skips the acting user).
select set_config('request.jwt.claims', '', true);
select public.expire_stale_jobs();

-- 3. Accepted and not started for 30 minutes: given back ---------------------------------------------------
select ok((pg_temp.e('to late')).status = 'awaiting_rider' and (pg_temp.e('to late')).rider_id is null,
  'the late job waits for a rider again');
select ok((pg_temp.e('to late')).status_changed_at > now() - interval '1 minute', 'with its clock started again');
select is(pg_temp.reserved('d1'), 0::bigint, 'd1''s float is free again');
select is(pg_temp.credit('d1'), (select credit_d1 from before_) + public.commission_for_delivery_fee((pg_temp.e('to late')).delivery_fee_centavos),
  'and their commission hold is back');
select is((select reason from public.errand_rider_releases where errand_id = pg_temp.eid('to late')), 'timeout',
  'recorded as given back for a timeout');
select ok(exists (select 1 from public.errand_status_events where errand_id = pg_temp.eid('to late')
  and from_status = 'confirmed' and to_status = 'awaiting_rider' and note = 'timeout' and actor_id is null),
  'the status event says why');
select ok(exists (select 1 from public.push_outbox where recipient_id = pg_temp.u('d1') and kind = 'job_cancelled'),
  'd1 is told the job is gone');
select ok(exists (select 1 from public.push_outbox where recipient_id = pg_temp.u('c1') and kind = 'rider_unavailable'
  and data ->> 'errandId' = pg_temp.eid('to late')::text), 'the customer is told to pick another rider');
set local role authenticated;
select pg_temp.as_('c1');
select throws_like(format('select public.customer_select_rider(%L, %L)', pg_temp.eid('to late'), pg_temp.u('d1')),
  '%gave this errand back%', 'd1 cannot be picked for it again');
reset role;

select is((pg_temp.e('to recent')).status, 'confirmed', 'a job accepted 29 minutes ago is left alone');
select is((pg_temp.e('to shopping')).status, 'purchasing', 'a job with goods being bought is never changed');

-- 4. Nobody picked for 2 hours: cancelled ----------------------------------------------------------------
select is((pg_temp.e('to unpicked')).status, 'cancelled', 'a request nobody picked for 2 hours is cancelled');
select ok(exists (select 1 from public.push_outbox where recipient_id = pg_temp.u('c1') and kind = 'errand_cancelled'
  and data ->> 'errandId' = pg_temp.eid('to unpicked')::text), 'and the customer is told');
select is((pg_temp.e('to waiting')).status, 'awaiting_rider', 'one waiting 119 minutes is left alone');

-- 5. Riders online with no sign of life -------------------------------------------------------------------
select is(pg_temp.online('d3'), false, 'a rider silent for 31 minutes with no job goes offline');
select is(pg_temp.online('d4'), true, 'a rider in the middle of a job stays online');
select is(pg_temp.online('d5'), true, 'a rider heard from 29 minutes ago stays online');
select is(pg_temp.online('d2'), true, 'and so does one with an accepted job');

-- 6. Running it again changes nothing ---------------------------------------------------------------------
create temp table after_ as select pg_temp.credit('d1') as credit_d1;
select public.expire_stale_jobs();
select is(pg_temp.credit('d1'), (select credit_d1 from after_), 'a second run gives nothing back twice');
select is((pg_temp.e('to late')).status, 'awaiting_rider', 'and leaves the given-back job waiting');
select ok(exists (select 1 from public.rider_credit_ledger where job_kind = 'errand' and job_id = pg_temp.eid('to late')
  and entry = 'release' and actor_id is null), 'the credit release names no actor: the server did it');
select is((select count(*)::int from public.errand_rider_releases where errand_id = pg_temp.eid('to late')), 1,
  'the give-back is recorded once');

select * from finish();
rollback;
