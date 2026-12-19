-- F5.2 — a rider gives a job back (20251217090000): float and credit come back, the customer picks someone else, the
-- next rider is held and charged on their own, and doesn't see the chat before them. Also checks rider_release_errand
-- by actor (permission_actors.test.sql lists the RPCs it covers). Run with: pnpm test:db
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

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

-- create_errand is service_role only (ADR-031); this wrapper runs it as service_role for the acting customer.
create function pg_temp.create_errand(p_kind text, p_mode text, p_goods bigint, p_desc text) returns public.errands
language sql security definer as $w$
  select public.create_errand('bogo-city', p_kind, p_mode, p_goods, 'Plaza', p_desc, null,
    case when p_kind = 'padeliver' then 'Shop on Rizal St.' end, null, false);
$w$;
alter function pg_temp.create_errand(text, text, bigint, text) owner to service_role;
grant execute on function pg_temp.create_errand(text, text, bigint, text) to public;

-- c1: customer · d1: rider A · d2: rider B · d3: rider C
create function pg_temp.u(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000019' || p)::uuid
$$;
grant execute on function pg_temp.u(text) to public;
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at)
select pg_temp.u(x.k), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', x.phone, now()
from (values ('c1', '639990001901'), ('d1', '639990001902'), ('d2', '639990001903'), ('d3', '639990001904'))
  as x (k, phone);
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values
  (pg_temp.u('d1'), 2, 'approved'), (pg_temp.u('d2'), 2, 'approved'), (pg_temp.u('d3'), 2, 'approved');
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason)
select pg_temp.u(k), 'adjustment', 100000, pg_temp.u(k), 'test fixture credit' from unnest(array['d1', 'd2', 'd3']) as k;
-- Only this test's riders are online (rolled back).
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
create function pg_temp.credit(p text) returns bigint language sql security definer as
  'select coalesce(sum(amount_centavos), 0)::bigint from public.rider_credit_ledger where rider_id = pg_temp.u(p)';
grant execute on function pg_temp.credit(text) to public;
create function pg_temp.entries(p_desc text, p text) returns text[] language sql security definer as
  $$select array_agg(entry order by entry) from public.rider_credit_ledger
    where job_kind = 'errand' and job_id = pg_temp.eid(p_desc) and rider_id = pg_temp.u(p)$$;
grant execute on function pg_temp.entries(text, text) to public;
create function pg_temp.reserved(p text) returns bigint language sql security definer as
  'select reserved_float_centavos from public.rider_presence where rider_id = pg_temp.u(p)';
grant execute on function pg_temp.reserved(text) to public;
create function pg_temp.dropoff_photo(p_errand uuid) returns void language sql security definer as
  $$insert into public.job_proofs (job_kind, job_id, kind, rider_id, storage_path, mime_type)
    select 'errand', e.id, 'dropoff', e.rider_id, e.id || '/d.jpg', 'image/jpeg' from public.errands as e where e.id = p_errand$$;
grant execute on function pg_temp.dropoff_photo(uuid) to public;

set local role authenticated;
select pg_temp.as_('d1');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select public.rider_update_declared_cash(150000);
select pg_temp.as_('d2');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select public.rider_update_declared_cash(150000);
select pg_temp.as_('d3');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select public.rider_update_declared_cash(150000);

-- 1. Rider A accepts, the two of them chat ---------------------------------------------------------
select pg_temp.as_('c1');
select pg_temp.create_errand('pabili', 'rider_fronts_cod', 20000, 'rl pabili');
reset role;
-- A known fee, so the job has a commission to hold.
update public.errands set delivery_fee_centavos = 6000 where id = pg_temp.eid('rl pabili');
create temp table hold as select public.commission_for_delivery_fee(6000) as amount;
grant select on hold to public;
select ok((select amount > 0 from hold), 'the job has a commission to hold');
set local role authenticated;
select pg_temp.as_('c1');
select public.customer_select_rider(pg_temp.eid('rl pabili'), pg_temp.u('d1'));
select pg_temp.as_('d1');
select public.rider_accept_errand(pg_temp.eid('rl pabili'));
select ok(pg_temp.reserved('d1') > 0, 'rider A has float reserved for the job');
select is(pg_temp.credit('d1'), 100000 - (select amount from hold), 'and the commission held');
select public.send_errand_message(pg_temp.eid('rl pabili'), gen_random_uuid(), 'A here, on my way');
select pg_temp.as_('c1');
select public.send_errand_message(pg_temp.eid('rl pabili'), gen_random_uuid(), 'Thanks A, gate is blue');

-- 2. Who may give it back ----------------------------------------------------------------------------
select pg_temp.as_('d2');
select throws_ok(format('select public.rider_release_errand(%L, %L)', pg_temp.eid('rl pabili'), 'vehicle'),
  'P0002', null, 'rider_release_errand refuses another rider');
select pg_temp.as_('c1');
select throws_ok(format('select public.rider_release_errand(%L, %L)', pg_temp.eid('rl pabili'), 'vehicle'),
  'P0002', null, 'rider_release_errand refuses the customer');
select pg_temp.as_('d1');
select throws_ok(format('select public.rider_release_errand(%L, %L)', pg_temp.eid('rl pabili'), 'bored'),
  '22023', null, 'an unknown reason is refused');
reset role;
set local role anon;
select throws_ok(format('select public.rider_release_errand(%L, %L)', pg_temp.eid('rl pabili'), 'vehicle'),
  '42501', null, 'rider_release_errand refuses anon');
reset role;
select is((select status from public.errands where id = pg_temp.eid('rl pabili')), 'confirmed',
  'after the refusals the errand is unchanged');

-- 3. Rider A gives it back ---------------------------------------------------------------------------
delete from public.push_outbox;
set local role authenticated;
select pg_temp.as_('d1');
create temp table rel as select * from public.rider_release_errand(pg_temp.eid('rl pabili'), 'vehicle');
select ok((select status = 'awaiting_rider' and rider_id is null and reserved_float_centavos = 0 from rel),
  'the errand waits for a rider again, with nothing reserved');
select is(pg_temp.reserved('d1'), 0::bigint, 'rider A''s float is free again');
select is(pg_temp.credit('d1'), 100000::bigint, 'and their credit is back');
select is(pg_temp.entries('rl pabili', 'd1'), array['hold', 'release'], 'a hold and its release for rider A');
select is((select count(*)::int from public.errand_rider_releases), 1, 'rider A sees their release');
select throws_ok(format('select public.rider_release_errand(%L, %L)', pg_temp.eid('rl pabili'), 'vehicle'),
  'P0002', null, 'and cannot give it back twice');
reset role;
select is((select reason || ' from ' || from_status from public.errand_rider_releases where errand_id = pg_temp.eid('rl pabili')),
  'vehicle from confirmed', 'ops sees why and when');
select is((select note from public.errand_status_events where errand_id = pg_temp.eid('rl pabili')
           and from_status = 'confirmed' and to_status = 'awaiting_rider'), 'vehicle', 'the status history keeps the reason');
select is((select array_agg(kind) from public.push_outbox where recipient_id = pg_temp.u('c1')), array['rider_unavailable'],
  'the customer is told to pick someone else');
select is((select count(*)::int from public.push_outbox where recipient_id = pg_temp.u('d1')), 0, 'rider A gets no push');

-- 4. The customer picks again --------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_('c1');
select throws_like(format('select public.customer_select_rider(%L, %L)', pg_temp.eid('rl pabili'), pg_temp.u('d1')),
  '%gave this errand back%', 'rider A cannot be picked again for this errand');
select is((select status from public.customer_select_rider(pg_temp.eid('rl pabili'), pg_temp.u('d2'))), 'awaiting_confirm',
  'rider B can');
select pg_temp.as_('d2');
select is((select status from public.rider_accept_errand(pg_temp.eid('rl pabili'))), 'confirmed', 'rider B accepts');
select is((select held_centavos from public.rider_credit_summary()), (select amount from hold),
  'rider B sees their own hold as held');

-- 5. Rider B doesn't see the chat before them -------------------------------------------------------------
select is((select count(*)::int from public.errand_messages where errand_id = pg_temp.eid('rl pabili')), 0,
  'rider B cannot read the messages with rider A');
select ok((select last_body is null and unread = 0 from public.errand_threads('rider') where errand_id = pg_temp.eid('rl pabili')),
  'and their Messages list shows no preview from them');
select pg_temp.as_('c1');
select is((select last_body from public.errand_threads('customer') where errand_id = pg_temp.eid('rl pabili')),
  'Thanks A, gate is blue', 'the customer still sees their last message');

-- 6. Rider B delivers: each rider's credit ends right ------------------------------------------------------
-- A stray unreleased hold by another rider, newer than B's (a past bug or a manual fix): delivery must release
-- the delivering rider's hold, never someone else's.
reset role;
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, job_kind, job_id, created_at)
values (pg_temp.u('d3'), 'hold', -100, 'errand', pg_temp.eid('rl pabili'), now() + interval '1 minute');
select pg_temp.as_('d2');
select public.rider_advance_errand(pg_temp.eid('rl pabili'), 'purchasing');
select public.rider_submit_receipt(pg_temp.eid('rl pabili'), pg_temp.receipt_photo(pg_temp.eid('rl pabili')), 'image/jpeg', 15000);
select pg_temp.dropoff_photo(pg_temp.eid('rl pabili'));
select is((select status from public.rider_settle_errand(pg_temp.eid('rl pabili'), 100000)), 'delivered', 'rider B delivers');
select is((select held_centavos from public.rider_credit_summary()), 0::bigint, 'nothing is held for rider B any more');
select is(pg_temp.entries('rl pabili', 'd2'), array['commission', 'hold', 'release'], 'rider B is held, released and charged');
select is(pg_temp.credit('d2'), 100000 - (select amount from hold), 'rider B paid the commission');
select is(pg_temp.reserved('d2'), 0::bigint, 'rider B''s float is free after delivery');
reset role;
select is(pg_temp.entries('rl pabili', 'd1'), array['hold', 'release'], 'rider A was not charged');
select is(pg_temp.entries('rl pabili', 'd3'), array['hold'], 'another rider''s stray hold is left alone');
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, job_kind, job_id)
values (pg_temp.u('d3'), 'release', 100, 'errand', pg_temp.eid('rl pabili'));
select is(pg_temp.credit('d1'), 100000::bigint, 'and keeps all their credit');
select ok((select bool_and(held_centavos = 0) from public.admin_rider_credit_balances(array[pg_temp.u('d1'), pg_temp.u('d2')])),
  'ops sees nothing held for either rider');

-- 7. Only while nothing is in hand ----------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_('c1');
select pg_temp.create_errand('pabili', 'rider_fronts_cod', 20000, 'rl shopping');
select public.customer_select_rider(pg_temp.eid('rl shopping'), pg_temp.u('d3'));
select pg_temp.as_('d3');
select public.rider_accept_errand(pg_temp.eid('rl shopping'));
select public.rider_advance_errand(pg_temp.eid('rl shopping'), 'purchasing');
select throws_like(format('select public.rider_release_errand(%L, %L)', pg_temp.eid('rl shopping'), 'emergency'),
  '%can''t be given back%', 'while shopping the rider cannot give it back');
select public.rider_submit_receipt(pg_temp.eid('rl shopping'), pg_temp.receipt_photo(pg_temp.eid('rl shopping')), 'image/jpeg', 15000);
-- The receipt moved it to in_transit.
select throws_like(format('select public.rider_release_errand(%L, %L)', pg_temp.eid('rl shopping'), 'emergency'),
  '%can''t be given back%', 'or while delivering');
select is((select status from public.errands where id = pg_temp.eid('rl shopping')), 'in_transit', 'the errand is unchanged');

select pg_temp.as_('c1');
select pg_temp.create_errand('padeliver', 'customer_paid_seller', 0, 'rl parcel');
select public.customer_select_rider(pg_temp.eid('rl parcel'), pg_temp.u('d1'));
select pg_temp.as_('d1');
select public.rider_accept_errand(pg_temp.eid('rl parcel'));
select public.rider_advance_errand(pg_temp.eid('rl parcel'), 'picking_up');
-- 20251223090000: once heading to the pickup the parcel may be in hand, so only ops can take the job back.
select throws_like(format('select public.rider_release_errand(%L, %L)', pg_temp.eid('rl parcel'), 'too_far'),
  '%can''t be given back%', 'a Padeliver can''t be given back once heading to the pickup');
reset role;
select is((select status from public.errands where id = pg_temp.eid('rl parcel')), 'picking_up',
  'it stays picking up');

-- 8. Nobody writes releases directly ------------------------------------------------------------------
select ok(not has_table_privilege('authenticated', 'public.errand_rider_releases', 'insert')
          and not has_table_privilege('service_role', 'public.errand_rider_releases', 'insert')
          and not has_table_privilege('anon', 'public.errand_rider_releases', 'select'),
  'releases are written only by rider_release_errand');

select * from finish();
rollback;
