-- F2.5 / F3.4 — riders remove their own leftover receipt and drop-off photos (20251224090000). A recorded photo is
-- never deletable, nor anyone else's file, nor anything once the job is done. Run with: pnpm test:db
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

-- create_errand is service_role only (ADR-031); this wrapper runs it as service_role for the acting customer.
create function pg_temp.create_errand(p_desc text) returns public.errands
language sql security definer as $w$
  select public.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 20000, 'Plaza', p_desc, null, null, null, false);
$w$;
alter function pg_temp.create_errand(text) owner to service_role;
grant execute on function pg_temp.create_errand(text) to public;

-- c1: customer · d1: the job's rider · d2: another rider
create function pg_temp.u(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000053' || p)::uuid
$$;
grant execute on function pg_temp.u(text) to public;
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at)
select pg_temp.u(x.k), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', x.phone, now()
from (values ('c1', '639990005301'), ('d1', '639990005302'), ('d2', '639990005303')) as x (k, phone);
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
-- Stands in for a Storage API upload by p_owner.
create function pg_temp.put(p_bucket text, p_name text, p_owner text) returns void language sql security definer as
  $$insert into storage.objects (bucket_id, name, owner_id, metadata) values (p_bucket, p_name, p_owner, '{"mimetype":"image/jpeg"}')$$;
grant execute on function pg_temp.put(text, text, text) to public;
create function pg_temp.obj(p_bucket text, p_name text) returns boolean language sql security definer as
  'select exists (select 1 from storage.objects where bucket_id = p_bucket and name = p_name)';
grant execute on function pg_temp.obj(text, text) to public;
-- The Storage API delete, as the signed-in user (RLS decides what goes).
create function pg_temp.remove(p_bucket text, p_name text) returns void language plpgsql as $$
begin
  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.objects where bucket_id = p_bucket and name = p_name;
end $$;
grant execute on function pg_temp.remove(text, text) to public;

set local role authenticated;
select pg_temp.as_('d1');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select public.rider_update_declared_cash(150000);
select pg_temp.as_('c1');
select pg_temp.create_errand('pl job');
select public.customer_select_rider(pg_temp.eid('pl job'), pg_temp.u('d1'));
select pg_temp.as_('d1');
select public.rider_accept_errand(pg_temp.eid('pl job'));
select public.rider_advance_errand(pg_temp.eid('pl job'), 'purchasing');

create temp table p as select pg_temp.eid('pl job')::text as f;
grant select on p to public;
-- Two receipt photos (a retake), a spare, and a drop-off photo taken too early.
select pg_temp.put('errand-receipts', (select f from p) || '/first.jpg', pg_temp.u('d1')::text);
select pg_temp.put('errand-receipts', (select f from p) || '/second.jpg', pg_temp.u('d1')::text);
select pg_temp.put('errand-receipts', (select f from p) || '/spare.jpg', pg_temp.u('d1')::text);
select pg_temp.put('job-proofs', (select f from p) || '/early.jpg', pg_temp.u('d1')::text);

-- 1. While shopping: a leftover goes, nobody else's ------------------------------------------------------
select pg_temp.as_('d2');
select pg_temp.remove('errand-receipts', (select f from p) || '/first.jpg');
select ok(pg_temp.obj('errand-receipts', (select f from p) || '/first.jpg'), 'another rider cannot remove the job''s photos');
select pg_temp.as_('c1');
select pg_temp.remove('errand-receipts', (select f from p) || '/first.jpg');
select ok(pg_temp.obj('errand-receipts', (select f from p) || '/first.jpg'), 'nor can the customer');
select pg_temp.as_('d1');
select pg_temp.remove('errand-receipts', (select f from p) || '/spare.jpg');
select ok(not pg_temp.obj('errand-receipts', (select f from p) || '/spare.jpg'), 'the job''s rider removes an unrecorded receipt photo while shopping');
select pg_temp.remove('job-proofs', (select f from p) || '/early.jpg');
select ok(pg_temp.obj('job-proofs', (select f from p) || '/early.jpg'), 'but no drop-off photo before the delivery leg');

-- 2. The receipt is recorded; the leftover goes, the recorded one stays -----------------------------------
select pg_temp.as_('d1');
select public.rider_submit_receipt(pg_temp.eid('pl job'), (select f from p) || '/second.jpg', 'image/jpeg', 15000);
select is((select status from public.errands where id = pg_temp.eid('pl job')), 'in_transit', 'the receipt moved the job on');
select pg_temp.remove('errand-receipts', (select f from p) || '/first.jpg');
select ok(not pg_temp.obj('errand-receipts', (select f from p) || '/first.jpg'),
  'the rider removes the receipt photo they retook, right after recording the new one');
select pg_temp.remove('errand-receipts', (select f from p) || '/second.jpg');
select ok(pg_temp.obj('errand-receipts', (select f from p) || '/second.jpg'), 'but never the recorded receipt');

-- 3. Drop-off: a retake orphans the first photo; it goes, the recorded one and the customer's file stay ------
select pg_temp.put('job-proofs', (select f from p) || '/dropoff-1.jpg', pg_temp.u('d1')::text);
select pg_temp.put('job-proofs', (select f from p) || '/dropoff-2.jpg', pg_temp.u('d1')::text);
select pg_temp.put('job-proofs', (select f from p) || '/seller-1.jpg', pg_temp.u('c1')::text);
select public.rider_submit_dropoff_proof(pg_temp.eid('pl job'), (select f from p) || '/dropoff-1.jpg', 'image/jpeg');
select public.rider_submit_dropoff_proof(pg_temp.eid('pl job'), (select f from p) || '/dropoff-2.jpg', 'image/jpeg');
select pg_temp.remove('job-proofs', (select f from p) || '/dropoff-1.jpg');
select ok(not pg_temp.obj('job-proofs', (select f from p) || '/dropoff-1.jpg'), 'the replaced drop-off photo can be removed');
select pg_temp.remove('job-proofs', (select f from p) || '/dropoff-2.jpg');
select ok(pg_temp.obj('job-proofs', (select f from p) || '/dropoff-2.jpg'), 'the recorded drop-off photo cannot');
select pg_temp.remove('job-proofs', (select f from p) || '/seller-1.jpg');
select ok(pg_temp.obj('job-proofs', (select f from p) || '/seller-1.jpg'), 'nor a file the customer uploaded');

-- 4. Once delivered nothing is removable -----------------------------------------------------------------------
select pg_temp.put('job-proofs', (select f from p) || '/dropoff-3.jpg', pg_temp.u('d1')::text);
select pg_temp.put('errand-receipts', (select f from p) || '/third.jpg', pg_temp.u('d1')::text);
select public.rider_settle_errand(pg_temp.eid('pl job'), 100000);
select is((select status from public.errands where id = pg_temp.eid('pl job')), 'delivered', 'the job is delivered');
select pg_temp.remove('job-proofs', (select f from p) || '/dropoff-3.jpg');
select pg_temp.remove('errand-receipts', (select f from p) || '/third.jpg');
select ok(pg_temp.obj('job-proofs', (select f from p) || '/dropoff-3.jpg')
          and pg_temp.obj('errand-receipts', (select f from p) || '/third.jpg'),
  'after delivery the rider can remove nothing');
reset role;

-- 5. A cancelled job: nothing is removable -------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_('c1');
select pg_temp.create_errand('pl cancelled');
select public.customer_select_rider(pg_temp.eid('pl cancelled'), pg_temp.u('d1'));
select pg_temp.as_('d1');
select public.rider_accept_errand(pg_temp.eid('pl cancelled'));
select pg_temp.put('errand-receipts', pg_temp.eid('pl cancelled')::text || '/left.jpg', pg_temp.u('d1')::text);
select pg_temp.as_('c1');
select public.cancel_active_errand(pg_temp.eid('pl cancelled'));
select pg_temp.as_('d1');
select pg_temp.remove('errand-receipts', pg_temp.eid('pl cancelled')::text || '/left.jpg');
select ok(pg_temp.obj('errand-receipts', pg_temp.eid('pl cancelled')::text || '/left.jpg'), 'after a cancellation the rider can remove nothing');
select pg_temp.as_('d2');
select ok(public.job_photo_is_recorded('errand-receipts', (select f from p) || '/x.jpg'),
  'for anyone but the job''s rider every photo counts as recorded');
reset role;

-- 6. The helper ------------------------------------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.job_photo_is_recorded(text, text)', 'execute'),
  'job_photo_is_recorded is not for anon');
select ok(public.job_photo_is_recorded('kyc-documents', 'x'), 'an unknown bucket counts as recorded (never deletable)');

select * from finish();
rollback;
