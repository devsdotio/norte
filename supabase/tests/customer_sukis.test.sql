-- F9.5 — suki riders (20251215090000, 20251216090000, ADR-045): unlocked after 3 delivered errands, at most 10,
-- short names only for riders the customer has had, availability as a word, the rider's "suki customer" flag.
-- Run with: pnpm test:db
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

create function pg_temp.create_errand(p_desc text) returns public.errands language sql security definer as $w$
  select public.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 10000, 'Plaza', p_desc, null, null, null, false);
$w$;
alter function pg_temp.create_errand(text) owner to service_role;
grant execute on function pg_temp.create_errand(text) to public;

-- c1: the customer · c2: another customer · d1: the rider · d2: another rider · a1: admin · f0..f9: fixture riders
create function pg_temp.u(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000020' || p)::uuid
$$;
grant execute on function pg_temp.u(text) to public;
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at)
select pg_temp.u(x.k), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', x.phone, now()
from (values ('c1', '639990002001'), ('c2', '639990002002'), ('d1', '639990002003'), ('d2', '639990002004'),
             ('a1', '639990002005'), ('f0', '639990002010'), ('f1', '639990002011'), ('f2', '639990002012'),
             ('f3', '639990002013'), ('f4', '639990002014'), ('f5', '639990002015'), ('f6', '639990002016'),
             ('f7', '639990002017'), ('f8', '639990002018'), ('f9', '639990002019')) as x (k, phone);
update public.profiles set role = 'admin' where id = pg_temp.u('a1');
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status)
select pg_temp.u(k), 2, 'approved'
from unnest(array['d1', 'd2', 'f0', 'f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8', 'f9']) as k;
insert into public.rider_identities (rider_id, first_name, last_name, birthdate, government_id_type, government_id_number)
values (pg_temp.u('d1'), 'Juan', 'dela Cruz', '1995-01-01', 'philsys', 'T-2001'),
       (pg_temp.u('d2'), 'Ana', 'Reyes', '1996-02-02', 'philsys', 'T-2002');
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason) values
  (pg_temp.u('d1'), 'adjustment', 100000, pg_temp.u('d1'), 'test fixture credit');
-- F7.5: a change needs a reason, the current version and the zone name; a fare equal to the one
-- in force is refused, and on a fresh database this setup fare already is it, so that refusal is skipped.
do $fare$ begin
  perform public.admin_set_zone_fare(pg_temp.u('a1'), z.id,
    '{"pricing_model":"flat","base_fee_centavos":5500,"no_store_fee_centavos":5500}', 'test fare setup',
    (select c.id from public.zone_fare_config as c where c.zone_id = z.id order by c.created_at desc, c.id desc limit 1),
    z.name)
  from public.service_zones as z where z.slug = 'bogo-city';
exception when sqlstate 'P0001' then
  if sqlerrm <> 'This is the same as the current fare.' then raise; end if;
end $fare$;

create function pg_temp.as_(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.as_(text) to public;
create function pg_temp.eid(p_desc text) returns uuid language sql security definer as
  'select id from public.errands where description = p_desc';
grant execute on function pg_temp.eid(text) to public;
create function pg_temp.dropoff_photo(p_errand uuid) returns void language sql security definer as
  $$insert into public.job_proofs (job_kind, job_id, kind, rider_id, storage_path, mime_type)
    select 'errand', e.id, 'dropoff', e.rider_id, e.id || '/d.jpg', 'image/jpeg' from public.errands as e where e.id = p_errand$$;
grant execute on function pg_temp.dropoff_photo(uuid) to public;
create function pg_temp.suki_rows(p_customer text) returns int language sql security definer as
  'select count(*)::int from public.customer_sukis where customer_id = pg_temp.u(p_customer)';
grant execute on function pg_temp.suki_rows(text) to public;

-- p_customer's Pabili taken by d1 up to shopping, then delivered.
create function pg_temp.shopping(p_customer text, p_desc text) returns void language plpgsql as $$
begin
  perform pg_temp.as_('d1');
  perform public.rider_update_declared_cash(150000);
  perform pg_temp.as_(p_customer);
  perform pg_temp.create_errand(p_desc);
  perform public.customer_select_rider(pg_temp.eid(p_desc), pg_temp.u('d1'));
  perform pg_temp.as_('d1');
  perform public.rider_accept_errand(pg_temp.eid(p_desc));
  perform public.rider_advance_errand(pg_temp.eid(p_desc), 'purchasing');
end $$;
grant execute on function pg_temp.shopping(text, text) to public;
create function pg_temp.deliver(p_customer text, p_desc text) returns void language plpgsql as $$
begin
  perform pg_temp.shopping(p_customer, p_desc);
  perform public.rider_submit_receipt(pg_temp.eid(p_desc), pg_temp.receipt_photo(pg_temp.eid(p_desc)), 'image/jpeg', 8000);
  perform pg_temp.dropoff_photo(pg_temp.eid(p_desc));
  perform public.rider_settle_errand(pg_temp.eid(p_desc), 200000);
end $$;
grant execute on function pg_temp.deliver(text, text) to public;

-- 0. Grants -------------------------------------------------------------------------------------
select ok(has_function_privilege('authenticated', 'public.set_suki(uuid, boolean)', 'execute')
          and not has_function_privilege('anon', 'public.set_suki(uuid, boolean)', 'execute'),
  'signed-in apps save a suki; anonymous callers cannot');
select ok(not has_function_privilege('authenticated', 'public.suki_errands_together(uuid, uuid)', 'execute')
          and not has_function_privilege('authenticated', 'public.rider_short_name(uuid)', 'execute')
          and not has_function_privilege('authenticated', 'public.rider_availability_word(uuid)', 'execute'),
  'the helpers are internal');
select ok(not has_table_privilege('authenticated', 'public.customer_sukis', 'insert')
          and not has_table_privilege('authenticated', 'public.customer_sukis', 'update')
          and not has_table_privilege('authenticated', 'public.customer_sukis', 'delete'),
  'no client writes to customer_sukis (ADR-016)');

set local role authenticated;
select pg_temp.as_('d1');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);

-- 1. Strangers ---------------------------------------------------------------------------------
select pg_temp.as_('c1');
select throws_like($$select public.set_suki(pg_temp.u('d1'), true)$$, '%3 errands together%',
  'a rider never had cannot be saved');
select is((select count(*)::int from public.suki_states(array[pg_temp.u('d1'), pg_temp.u('d2')])), 0,
  'no state, and no name, for riders the customer never had');

-- 2. Picked but not accepted: no name yet --------------------------------------------------------
select pg_temp.as_('d1');
select public.rider_update_declared_cash(150000);
select pg_temp.as_('c1');
select pg_temp.create_errand('suki picked');
select public.customer_select_rider(pg_temp.eid('suki picked'), pg_temp.u('d1'));
select is((select count(*)::int from public.suki_states(array[pg_temp.u('d1')])), 0,
  'a rider who was picked but hasn''t accepted is not named');
select pg_temp.as_('d1');
select public.rider_decline_errand(pg_temp.eid('suki picked'));

-- 3. Under way, then 1 and 2 delivered errands: not yet --------------------------------------------
select pg_temp.shopping('c1', 'suki 1');
select pg_temp.as_('c1');
select is((select row(short_name, errands_together, is_suki, can_add)::text
           from public.suki_states(array[pg_temp.u('d1')])),
  '("Juan D.",0,f,f)', 'the rider doing the errand shows by short name; nothing delivered yet');
select pg_temp.as_('d1');
select public.rider_submit_receipt(pg_temp.eid('suki 1'), pg_temp.receipt_photo(pg_temp.eid('suki 1')), 'image/jpeg', 8000);
select pg_temp.dropoff_photo(pg_temp.eid('suki 1'));
select public.rider_settle_errand(pg_temp.eid('suki 1'), 200000);
select pg_temp.as_('c1');
select throws_like($$select public.set_suki(pg_temp.u('d1'), true)$$, '%3 errands together%', 'one errand is not enough');

select pg_temp.deliver('c1', 'suki 2');
-- A cancelled errand does not count.
select pg_temp.shopping('c1', 'suki cancelled');
select pg_temp.as_('d1');
select pg_temp.ops_cancel(pg_temp.eid('suki cancelled'));
select pg_temp.as_('c1');
select is((select errands_together from public.suki_states(array[pg_temp.u('d1')])), 2,
  'two delivered; the cancelled one is not counted');
select throws_like($$select public.set_suki(pg_temp.u('d1'), true)$$, '%3 errands together%', 'two errands are not enough');

-- 4. Third delivered: the customer may save, and decides ------------------------------------------
select pg_temp.deliver('c1', 'suki 3');
select pg_temp.as_('c1');
select is((select row(errands_together, is_suki, can_add)::text from public.suki_states(array[pg_temp.u('d1')])),
  '(3,f,t)', 'three delivered: can add, not saved by itself');
select is((select count(*)::int from public.my_sukis()), 0, 'nothing is saved automatically');

-- The 10 cap (fixture rows for riders f0..f9).
reset role;
insert into public.customer_sukis (customer_id, rider_id)
select pg_temp.u('c1'), pg_temp.u(k) from unnest(array['f0', 'f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8', 'f9']) as k;
set local role authenticated;
select pg_temp.as_('c1');
select throws_like($$select public.set_suki(pg_temp.u('d1'), true)$$, '%suki list is full%', 'at most 10 sukis');
select is(public.set_suki(pg_temp.u('f0'), false), false, 'removing one');
select is(public.set_suki(pg_temp.u('d1'), true), true, 'then saving the rider works');
select is(public.set_suki(pg_temp.u('d1'), true), true, 'saving twice is harmless');
select is(pg_temp.suki_rows('c1'), 10, 'one row per pair');

-- 5. The list -----------------------------------------------------------------------------------
select is((select row(short_name, errands_together, availability)::text
           from public.my_sukis() where rider_id = pg_temp.u('d1')),
  '("Juan D.",3,available)', 'my_sukis: short name, errands together, available');
select ok(not exists (select 1 from information_schema.columns
                      where table_schema = 'public' and table_name = 'customer_sukis' and column_name = 'nickname'),
  'no nickname column (20251216090000)');
select ok(not exists (select 1 from pg_proc where proname = 'set_suki_nickname'), 'no nickname function');

-- 6. Availability is a word -----------------------------------------------------------------------
select pg_temp.shopping('c2', 'suki busy');
select pg_temp.as_('c1');
select is((select availability from public.my_sukis() where rider_id = pg_temp.u('d1')), 'busy',
  'on a job: busy');
select pg_temp.as_('d1');
select pg_temp.ops_cancel(pg_temp.eid('suki busy'));
select public.rider_set_online(false);
select pg_temp.as_('c1');
select is((select availability from public.my_sukis() where rider_id = pg_temp.u('d1')), 'offline',
  'offline: offline');
select pg_temp.as_('d1');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
reset role;
update public.rider_presence set last_location_at = now() - interval '11 minutes' where rider_id = pg_temp.u('d1');
set local role authenticated;
select pg_temp.as_('c1');
select is((select availability from public.my_sukis() where rider_id = pg_temp.u('d1')), 'offline',
  'online but no location for 10 minutes: offline');

-- 7. Privacy ------------------------------------------------------------------------------------
select pg_temp.as_('c2');
select is((select count(*)::int from public.customer_sukis), 0, 'another customer reads no one else''s list');
select is((select count(*)::int from public.my_sukis()), 0, 'nor through my_sukis');
select pg_temp.as_('d1');
select is((select count(*)::int from public.customer_sukis), 0, 'the rider cannot read customers'' lists');

-- 8. The rider sees "suki customer" on that customer's errand only -------------------------------
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select pg_temp.shopping('c1', 'suki job');
select pg_temp.as_('d1');
select is(public.rider_errand_is_suki(pg_temp.eid('suki job')), true, 'the rider sees a suki customer''s errand');
select is(public.rider_errand_is_suki(pg_temp.eid('suki busy')), false, 'not on another customer''s errand');
select pg_temp.as_('d2');
select is(public.rider_errand_is_suki(pg_temp.eid('suki job')), false, 'another rider learns nothing');
select pg_temp.as_('d1');
select is(public.rider_errand_is_suki(pg_temp.eid('suki 3')), false,
  'not on a finished errand, so removing the suki later can''t show who did');

-- 9. Removing ----------------------------------------------------------------------------------
select pg_temp.as_('c1');
select is(public.set_suki(pg_temp.u('d1'), false), false, 'the customer removes the suki');
select is((select is_suki from public.suki_states(array[pg_temp.u('d1')])), false, 'and the state says so');
select pg_temp.as_('d1');
select is(public.rider_errand_is_suki(pg_temp.eid('suki job')), false, 'the open errand no longer shows suki');

-- 10. Signed out -------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_like($$select public.set_suki(pg_temp.u('d1'), true)$$, '%not authenticated%', 'no user, no write');
select is((select count(*)::int from public.my_sukis()), 0, 'no user, no list');

select * from finish();
rollback;
