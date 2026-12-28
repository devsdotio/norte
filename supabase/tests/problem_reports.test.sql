-- F7.4 — post-delivery problem reports (20260114090000): who can report, when (48 h after delivery), once, the
-- photos, retries, ops closing it, the push, photo retention, and that the errand stays delivered.
-- Run with: pnpm test:db
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

-- c1: the customer · c2: another customer · d1: the rider · a1: admin (party to no errand)
create function pg_temp.u(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000061' || p)::uuid
$$;
grant execute on function pg_temp.u(text) to public;
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at)
select pg_temp.u(x.k), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', x.phone, now()
from (values ('c1', '639990006101'), ('c2', '639990006102'), ('d1', '639990006103'), ('a1', '639990006105'))
  as x (k, phone);
update public.profiles set role = 'admin' where id = pg_temp.u('a1');
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values (pg_temp.u('d1'), 2, 'approved');
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason) values
  (pg_temp.u('d1'), 'adjustment', 100000, pg_temp.u('d1'), 'test fixture credit');
-- Bogo charges a known flat ₱55 (as in errand_ratings.test.sql).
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
create function pg_temp.create_errand(p_desc text) returns public.errands language sql security definer as $w$
  select public.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 10000, 'Plaza', p_desc, null, null, null, false);
$w$;
alter function pg_temp.create_errand(text) owner to service_role;
grant execute on function pg_temp.create_errand(text) to public;
create function pg_temp.eid(p_desc text) returns uuid language sql security definer as
  'select id from public.errands where description = p_desc';
grant execute on function pg_temp.eid(text) to public;
create function pg_temp.receipt_photo(p_errand uuid) returns text language plpgsql security definer as $rp$
begin
  insert into storage.objects (bucket_id, name, owner_id, metadata)
  select 'errand-receipts', p_errand || '/r.jpg', (select e.rider_id from public.errands as e where e.id = p_errand)::text,
         '{"mimetype":"image/jpeg"}'
  where not exists (select 1 from storage.objects as o where o.bucket_id = 'errand-receipts' and o.name = p_errand || '/r.jpg');
  return p_errand || '/r.jpg';
end $rp$;
grant execute on function pg_temp.receipt_photo(uuid) to public;
create function pg_temp.dropoff_photo(p_errand uuid) returns void language sql security definer as
  $$insert into public.job_proofs (job_kind, job_id, kind, rider_id, storage_path, mime_type)
    select 'errand', e.id, 'dropoff', e.rider_id, e.id || '/d.jpg', 'image/jpeg' from public.errands as e where e.id = p_errand$$;
grant execute on function pg_temp.dropoff_photo(uuid) to public;
-- Stands in for the customer's Storage upload of a problem photo.
create function pg_temp.problem_photo(p_owner text, p_name text, p_mime text default 'image/jpeg') returns text
language plpgsql security definer as $pp$
begin
  insert into storage.objects (bucket_id, name, owner_id, metadata)
  values ('errand-problem-photos', pg_temp.u(p_owner) || '/' || p_name, pg_temp.u(p_owner)::text,
          jsonb_build_object('mimetype', p_mime));
  return pg_temp.u(p_owner) || '/' || p_name;
end $pp$;
grant execute on function pg_temp.problem_photo(text, text, text) to public;
create function pg_temp.report_of(p_errand uuid) returns public.errand_problem_reports language sql security definer as
  'select * from public.errand_problem_reports where errand_id = p_errand';
grant execute on function pg_temp.report_of(uuid) to public;
create function pg_temp.resolve(p_report uuid, p_outcome text, p_refund bigint, p_fault boolean, p_note text)
returns public.errand_problem_reports language sql security definer as
  'select * from public.admin_resolve_problem_report(pg_temp.u(''a1''), p_report, p_outcome, p_refund, p_fault, p_note)';
grant execute on function pg_temp.resolve(uuid, text, bigint, boolean, text) to public;
create function pg_temp.pushes(p_kind text) returns int language sql security definer as
  'select count(*)::int from public.push_outbox where recipient_id = pg_temp.u(''c1'') and kind = p_kind';
grant execute on function pg_temp.pushes(text) to public;

create function pg_temp.shopping(p_desc text) returns void language plpgsql as $$
begin
  perform pg_temp.as_('c1');
  perform pg_temp.create_errand(p_desc);
  perform public.customer_select_rider(pg_temp.eid(p_desc), pg_temp.u('d1'));
  perform pg_temp.as_('d1');
  perform public.rider_accept_errand(pg_temp.eid(p_desc));
  perform public.rider_advance_errand(pg_temp.eid(p_desc), 'purchasing');
end $$;
grant execute on function pg_temp.shopping(text) to public;
create function pg_temp.finish(p_desc text) returns void language plpgsql as $$
begin
  perform pg_temp.as_('d1');
  perform public.rider_submit_receipt(pg_temp.eid(p_desc), pg_temp.receipt_photo(pg_temp.eid(p_desc)), 'image/jpeg', 8000);
  perform pg_temp.dropoff_photo(pg_temp.eid(p_desc));
  perform public.rider_settle_errand(pg_temp.eid(p_desc), 200000);
end $$;
grant execute on function pg_temp.finish(text) to public;
create function pg_temp.deliver(p_desc text) returns void language plpgsql as $$
begin
  perform pg_temp.shopping(p_desc);
  perform public.rider_submit_receipt(pg_temp.eid(p_desc), pg_temp.receipt_photo(pg_temp.eid(p_desc)), 'image/jpeg', 8000);
  perform pg_temp.dropoff_photo(pg_temp.eid(p_desc));
  perform public.rider_settle_errand(pg_temp.eid(p_desc), 200000);
end $$;
grant execute on function pg_temp.deliver(text) to public;

-- 0. Grants and RLS ------------------------------------------------------------------------------
select ok(has_function_privilege('authenticated', 'public.customer_report_problem(uuid, text, text, bigint, text[])', 'execute')
          and not has_function_privilege('anon', 'public.customer_report_problem(uuid, text, text, bigint, text[])', 'execute'),
  'signed-in customers report; anonymous callers cannot');
select ok(not has_function_privilege('authenticated', 'public.admin_resolve_problem_report(uuid, uuid, text, bigint, boolean, text)', 'execute')
          and has_function_privilege('service_role', 'public.admin_resolve_problem_report(uuid, uuid, text, bigint, boolean, text)', 'execute'),
  'only the service role (web-admin) closes reports');
select ok(not has_table_privilege('authenticated', 'public.errand_problem_reports', 'insert')
          and not has_table_privilege('authenticated', 'public.errand_problem_reports', 'update')
          and not has_table_privilege('authenticated', 'public.errand_problem_reports', 'delete'),
  'no client writes to errand_problem_reports (ADR-016)');
select ok((select relrowsecurity from pg_class where oid = 'public.errand_problem_reports'::regclass), 'RLS is on');
select is((select public from storage.buckets where id = 'errand-problem-photos'), false, 'the photo bucket is private');

set local role authenticated;
select pg_temp.as_('d1');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select public.rider_update_declared_cash(150000);

-- 1. Not before delivery -------------------------------------------------------------------------
select pg_temp.shopping('report main');
select pg_temp.as_('c1');
select throws_ok($$select public.customer_report_problem(pg_temp.eid('report main'), 'missing_item', 'No rice in the bag')$$,
  'P0001', 'You can report a problem once your errand is delivered.', 'refused while the rider is still shopping');

-- 2. Delivered: only the customer, with checked input -----------------------------------------
select pg_temp.finish('report main');
select pg_temp.as_('d1');
select throws_ok($$select public.customer_report_problem(pg_temp.eid('report main'), 'missing_item', 'No rice in the bag')$$,
  null, 'errand not found', 'the rider cannot report as the customer');
select pg_temp.as_('c2');
select throws_ok($$select public.customer_report_problem(pg_temp.eid('report main'), 'missing_item', 'No rice in the bag')$$,
  null, 'errand not found', 'another customer cannot report it');
select pg_temp.as_('c1');
select throws_ok($$select public.customer_report_problem(pg_temp.eid('report main'), 'bad_kind', 'No rice in the bag')$$,
  '22023', 'Choose what went wrong.', 'an unknown kind is refused');
select throws_ok($$select public.customer_report_problem(pg_temp.eid('report main'), 'missing_item', ' no ')$$,
  '22023', 'Tell us a little about what happened.', 'a near-empty note is refused');
select throws_ok($$select public.customer_report_problem(pg_temp.eid('report main'), 'overcharged', 'Paid too much here')$$,
  '22023', 'Enter how much too much you paid.', 'an overcharge needs its amount');
select throws_ok($$select public.customer_report_problem(pg_temp.eid('report main'), 'overcharged', 'Paid too much here', 0)$$,
  '22023', 'Enter how much too much you paid.', 'a zero amount is refused');
select throws_ok($$select public.customer_report_problem(pg_temp.eid('report main'), 'missing_item', 'No rice in the bag', 5000)$$,
  '22023', 'Only an overcharge has an amount.', 'an amount on another kind is refused');

-- Photos: own folder, uploaded, an image, at most 3, no repeats.
select pg_temp.as_('c2');
select pg_temp.problem_photo('c2', 'other.jpg');
select pg_temp.as_('c1');
select throws_ok(format($$select public.customer_report_problem(pg_temp.eid('report main'), 'missing_item', 'No rice in the bag', null, array[%L])$$,
  pg_temp.u('c2') || '/other.jpg'), '22023', 'photo path must live under your own folder', 'someone else''s photo is refused');
select throws_ok(format($$select public.customer_report_problem(pg_temp.eid('report main'), 'missing_item', 'No rice in the bag', null, array[%L])$$,
  pg_temp.u('c1') || '/never-uploaded.jpg'), null, 'A photo didn''t upload. Please add it again.', 'a missing upload is refused');
select pg_temp.problem_photo('c1', 'doc.pdf', 'application/pdf');
select throws_ok(format($$select public.customer_report_problem(pg_temp.eid('report main'), 'missing_item', 'No rice in the bag', null, array[%L])$$,
  pg_temp.u('c1') || '/doc.pdf'), null, 'That photo type isn''t supported. Please use a JPG or PNG.', 'a non-image is refused');
select pg_temp.problem_photo('c1', 'a.jpg');
select pg_temp.problem_photo('c1', 'b.jpg');
select pg_temp.problem_photo('c1', 'c.jpg');
select pg_temp.problem_photo('c1', 'd.jpg');
select throws_ok(format($$select public.customer_report_problem(pg_temp.eid('report main'), 'missing_item', 'No rice in the bag', null, array[%L, %L])$$,
  pg_temp.u('c1') || '/a.jpg', pg_temp.u('c1') || '/a.jpg'), '22023', 'The same photo was added twice.', 'a repeated photo is refused');
select throws_ok(format($$select public.customer_report_problem(pg_temp.eid('report main'), 'missing_item', 'No rice in the bag', null, array[%L, %L, %L, %L])$$,
  pg_temp.u('c1') || '/a.jpg', pg_temp.u('c1') || '/b.jpg', pg_temp.u('c1') || '/c.jpg', pg_temp.u('c1') || '/d.jpg'),
  '22023', 'Add up to 3 photos.', 'a fourth photo is refused');
select ok((pg_temp.report_of(pg_temp.eid('report main'))).id is null, 'every refusal left no report');

-- Filed, with two photos; the errand stays delivered.
select lives_ok(format($$select public.customer_report_problem(pg_temp.eid('report main'), 'missing_item', '  No rice in the bag ', null, array[%L, %L])$$,
  pg_temp.u('c1') || '/a.jpg', pg_temp.u('c1') || '/b.jpg'), 'the customer reports a missing item with two photos');
select is((pg_temp.report_of(pg_temp.eid('report main'))).note, 'No rice in the bag', 'the note is trimmed');
select is((pg_temp.report_of(pg_temp.eid('report main'))).status, 'open', 'the report is open');
select is((pg_temp.report_of(pg_temp.eid('report main'))).rider_id, pg_temp.u('d1'), 'the report names the errand''s rider');
select is((select status from public.errands where id = pg_temp.eid('report main')), 'delivered', 'the errand stays delivered');

-- A retry with the same input returns the same row; anything else is refused.
select is((public.customer_report_problem(pg_temp.eid('report main'), 'missing_item', 'No rice in the bag', null,
  array[pg_temp.u('c1') || '/a.jpg', pg_temp.u('c1') || '/b.jpg'])).id, (pg_temp.report_of(pg_temp.eid('report main'))).id,
  'a retry returns the same report');
select throws_ok($$select public.customer_report_problem(pg_temp.eid('report main'), 'wrong_item', 'Got the wrong brand')$$,
  'P0001', 'You already reported a problem with this errand.', 'a second report on the errand is refused');

-- RLS: the customer reads their own report; the rider and another customer see nothing.
select is((select count(*)::int from public.errand_problem_reports where errand_id = pg_temp.eid('report main')), 1,
  'the customer reads their own report');
select pg_temp.as_('d1');
select is((select count(*)::int from public.errand_problem_reports), 0, 'the rider sees no reports (v1)');
select is((select count(*)::int from storage.objects where bucket_id = 'errand-problem-photos'), 0, 'the rider sees no report photos');
select pg_temp.as_('c2');
select is((select count(*)::int from public.errand_problem_reports), 0, 'another customer sees no reports');

-- A photo in a report can't be reused, and can't be deleted by the customer any more.
select pg_temp.deliver('report other');
select pg_temp.as_('c1');
select throws_ok(format($$select public.customer_report_problem(pg_temp.eid('report other'), 'missing_item', 'No eggs in the bag', null, array[%L])$$,
  pg_temp.u('c1') || '/a.jpg'), 'P0001', 'That photo is already in another report. Please add it again.', 'a reported photo is used once');

-- 3. The 48-hour window --------------------------------------------------------------------------
reset role;
update public.errand_settlements set created_at = now() - interval '47 hours' where errand_id = pg_temp.eid('report other');
set local role authenticated;
select pg_temp.as_('c1');
select lives_ok($$select public.customer_report_problem(pg_temp.eid('report other'), 'damaged', 'The eggs were broken')$$,
  'inside 48 hours a report is accepted');
select pg_temp.deliver('report late');
reset role;
update public.errand_settlements set created_at = now() - interval '49 hours' where errand_id = pg_temp.eid('report late');
set local role authenticated;
select pg_temp.as_('c1');
select throws_ok($$select public.customer_report_problem(pg_temp.eid('report late'), 'missing_item', 'No rice in the bag')$$,
  'P0001', 'It''s too late to report a problem with this errand. Please contact Norte.', 'after 48 hours it is refused');

-- 4. Ops closes it -------------------------------------------------------------------------------
reset role;
-- web-admin calls with the service key: no signed-in user (push_enqueue skips a push to the caller).
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
create temp table t_ledger as select count(*)::int as n from public.rider_credit_ledger where rider_id = pg_temp.u('d1');
create temp table t_ids as select (pg_temp.report_of(pg_temp.eid('report main'))).id as main,
  (pg_temp.report_of(pg_temp.eid('report other'))).id as other;
grant select on t_ids to public;

select throws_ok($$select public.admin_resolve_problem_report(pg_temp.u('c2'), (select main from t_ids), 'no_fault_found', null, false, 'Checked the receipt photo')$$,
  '42501', 'admin required', 'a non-admin cannot close a report');
select throws_ok($$select public.admin_resolve_problem_report(pg_temp.u('a1'), (select main from t_ids), 'rider_refunded', null, true, 'Rider paid back the rice')$$,
  '22023', 'Enter how much the rider paid back.', 'a refund needs its amount');
select throws_ok($$select public.admin_resolve_problem_report(pg_temp.u('a1'), (select main from t_ids), 'rider_fixed', 5000, true, 'Rider brought the rice')$$,
  '22023', 'Only a refund has an amount.', 'an amount on another outcome is refused');
select throws_ok($$select public.admin_resolve_problem_report(pg_temp.u('a1'), (select main from t_ids), 'no_fault_found', null, true, 'Checked the receipt photo')$$,
  '22023', 'A rider at fault means they refunded or brought the right item.', 'no fault found can''t blame the rider');
select throws_ok($$select public.admin_resolve_problem_report(pg_temp.u('a1'), (select main from t_ids), 'no_fault_found', null, null, 'Checked the receipt photo')$$,
  '22023', 'Say whether the rider was at fault.', 'rider fault must be stated');
select throws_ok($$select public.admin_resolve_problem_report(pg_temp.u('a1'), (select main from t_ids), 'no_fault_found', null, false, 'short')$$,
  '22023', 'Give a reason of at least 10 characters.', 'a reason is required');
select is((select status from public.errand_problem_reports where id = (select main from t_ids)), 'open', 'every refusal left it open');

select is((pg_temp.resolve((select main from t_ids), 'rider_refunded', 4500, true, 'Rider paid back the missing rice')).status,
  'resolved', 'ops closes it as a refund');
select is((select refunded_centavos from public.errand_problem_reports where id = (select main from t_ids)), 4500::bigint,
  'the refunded amount is recorded');
select is(pg_temp.pushes('problem_resolved'), 1, 'the customer gets one problem_resolved push');
select throws_ok($$select pg_temp.resolve((select main from t_ids), 'no_fault_found', null, false, 'Second close attempt here')$$,
  null, 'This report is already closed. Refresh the page to see the latest.', 'a closed report can''t be closed again');
select is(pg_temp.pushes('problem_resolved'), 1, 'and no second push');
select is((select status from public.errands where id = pg_temp.eid('report main')), 'delivered', 'the errand is still delivered');
select is((select count(*)::int from public.rider_credit_ledger where rider_id = pg_temp.u('d1')), (select n from t_ledger),
  'closing a report moves no money');

-- An admin who was part of the errand can't close it.
update public.profiles set role = 'admin' where id = pg_temp.u('c1');
select throws_ok($$select public.admin_resolve_problem_report(pg_temp.u('c1'), (select other from t_ids), 'no_fault_found', null, false, 'Checked my own errand')$$,
  '42501', 'You cannot review an errand you are part of.', 'an admin party to the errand is refused');
update public.profiles set role = 'customer' where id = pg_temp.u('c1');

-- 5. Photo retention: an open report holds the errand's photos ----------------------------------
update public.errands set status_changed_at = now() - interval '100 days' where id = pg_temp.eid('report other');
update storage.objects set created_at = now() - interval '100 days'
where bucket_id = 'errand-receipts' and name = pg_temp.eid('report other') || '/r.jpg';
select ok(not exists (select 1 from public.photo_purge_candidates(1000) as c
                      where c.bucket = 'errand-receipts' and c.path = pg_temp.eid('report other') || '/r.jpg'),
  'an open report keeps the errand''s receipt photo past 90 days');
select pg_temp.resolve((select other from t_ids), 'no_fault_found', null, false, 'Eggs were fine when checked');
select ok(exists (select 1 from public.photo_purge_candidates(1000) as c
                  where c.bucket = 'errand-receipts' and c.path = pg_temp.eid('report other') || '/r.jpg'),
  'once closed, the photo goes as usual');

update public.errands set status_changed_at = now() - interval '100 days' where id = pg_temp.eid('report main');
update storage.objects set created_at = now() - interval '100 days'
where bucket_id = 'errand-problem-photos' and name = pg_temp.u('c1') || '/a.jpg';
select ok(exists (select 1 from public.photo_purge_candidates(1000) as c
                  where c.bucket = 'errand-problem-photos' and c.path = pg_temp.u('c1') || '/a.jpg'),
  'report photos are order photos: removed 90 days after the errand ends');

select * from finish();
rollback;
