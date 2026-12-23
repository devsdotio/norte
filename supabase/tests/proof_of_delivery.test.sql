-- P7 — proof of delivery + "Pin was wrong" reports (ADR-031, F3.4) — run with: pnpm test:db
-- Rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();
-- These tests place several orders per customer: treat every customer as past the new-customer rules
-- (20251231090000 allows a new customer one open COD Pabili; customer_starter_cap covers that).
update public.payment_settings set new_customer_until_delivered = 0 where id;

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

-- Fixtures: a1 admin, c1 customer, c2 other customer, r1 rider, r2 other rider -----------------
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at) values
  ('00000000-0000-4000-8000-0000000009a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000091', now()),
  ('00000000-0000-4000-8000-0000000009c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000092', now()),
  ('00000000-0000-4000-8000-0000000009c2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000093', now()),
  ('00000000-0000-4000-8000-0000000009d1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000094', now()),
  ('00000000-0000-4000-8000-0000000009d2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000095', now());
update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-0000000009a1';
-- F7.5: a change needs a reason, the current version and the zone name; a fare equal to the one
-- in force is refused, and on a fresh database this setup fare already is it, so that refusal is skipped.
do $fare$ begin
  perform public.admin_set_zone_fare('00000000-0000-4000-8000-0000000009a1', z.id,
    '{"pricing_model":"flat","base_fee_centavos":5500,"no_store_fee_centavos":5500}', 'test fare setup',
    (select c.id from public.zone_fare_config as c where c.zone_id = z.id order by c.created_at desc, c.id desc limit 1),
    z.name)
  from public.service_zones as z where z.slug = 'bogo-city';
exception when sqlstate 'P0001' then
  if sqlerrm <> 'This is the same as the current fare.' then raise; end if;
end $fare$;
update public.rider_presence set online = false;
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values
  ('00000000-0000-4000-8000-0000000009d1', 2, 'approved'),
  ('00000000-0000-4000-8000-0000000009d2', 2, 'approved');
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason) values
  ('00000000-0000-4000-8000-0000000009d1', 'adjustment', 100000, '00000000-0000-4000-8000-0000000009d1', 'test fixture credit'),
  ('00000000-0000-4000-8000-0000000009d2', 'adjustment', 100000, '00000000-0000-4000-8000-0000000009d2', 'test fixture credit');
update public.rider_presence set
  online = true,
  zone_id = (select id from public.service_zones where slug = 'bogo-city'),
  declared_cash_centavos = 150000,
  last_location = extensions.ST_SetSRID(extensions.ST_MakePoint(124.0, 11.051), 4326)::extensions.geography,
  last_location_at = now()
where rider_id in ('00000000-0000-4000-8000-0000000009d1', '00000000-0000-4000-8000-0000000009d2');

create function pg_temp.act_as(p_id text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.act_as(text) to public;
-- Quote with a store pin (or none) and order it, as the acting customer.
create function pg_temp.order_errand(p_desc text, p_with_store boolean default true) returns uuid language plpgsql as $$
declare v_q uuid;
begin
  if p_with_store then
    select id into v_q from public.quote_delivery('bogo-city', 'pabili', 124.0, 11.059, 124.0, 11.05, 30000);
  else
    select id into v_q from public.quote_delivery('bogo-city', 'pabili', 124.0, 11.059, null, null, 30000);
  end if;
  return (select id from public.create_errand_v2(v_q, 'rider_fronts_cod', 30000, 'Plaza', p_desc));
end $$;
grant execute on function pg_temp.order_errand(text, boolean) to public;
create function pg_temp.eid(p_desc text) returns uuid language sql security definer as
  'select id from public.errands where description = p_desc';
grant execute on function pg_temp.eid(text) to public;
-- Stands in for a Storage API upload by p_owner (the RPC checks the object is the rider's own).
create function pg_temp.upload(p_path text, p_owner text default '00000000-0000-4000-8000-0000000009d1')
returns void language sql security definer as
  $$insert into storage.objects (bucket_id, name, owner_id, metadata)
    values ('job-proofs', p_path, p_owner, '{"mimetype":"image/jpeg"}')$$;
grant execute on function pg_temp.upload(text, text) to public;

create function pg_temp.report(p_errand uuid, p_pin text) returns public.job_pin_reports language sql security definer as
  'select * from public.job_pin_reports where job_id = p_errand and pin = p_pin';
grant execute on function pg_temp.report(uuid, text) to public;

-- 1. Privileges ----------------------------------------------------------------------------------
select ok(has_function_privilege('authenticated', 'public.rider_submit_dropoff_proof(uuid, text, text)', 'execute')
          and has_function_privilege('authenticated', 'public.rider_report_wrong_pin(uuid, text, text)', 'execute'),
  'riders can record a photo and report a pin');
select ok(not has_function_privilege('anon', 'public.rider_submit_dropoff_proof(uuid, text, text)', 'execute')
          and not has_function_privilege('anon', 'public.rider_report_wrong_pin(uuid, text, text)', 'execute'),
  'signed-out users cannot');
select ok(not has_function_privilege('authenticated', 'public.admin_review_pin_report(uuid, uuid, text)', 'execute')
          and has_function_privilege('service_role', 'public.admin_review_pin_report(uuid, uuid, text)', 'execute'),
  'only the service role reviews reports');
select ok(not has_table_privilege('authenticated', 'public.job_proofs', 'insert')
          and not has_table_privilege('authenticated', 'public.job_pin_reports', 'insert')
          and not has_table_privilege('authenticated', 'public.job_pin_reports', 'update')
          and not has_table_privilege('service_role', 'public.job_proofs', 'insert'),
  'no direct writes to proofs or reports');
select is((select public from storage.buckets where id = 'job-proofs'), false, 'the photo bucket is private');
select ok(has_column_privilege('authenticated', 'public.job_pin_reports', 'pin', 'select')
          and not has_column_privilege('authenticated', 'public.job_pin_reports', 'review_note', 'select')
          and not has_column_privilege('authenticated', 'public.job_pin_reports', 'reviewed_by', 'select'),
  'riders cannot read ops'' review note or reviewer');

-- 2. An errand on its way ------------------------------------------------------------------------
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000009c1');
select pg_temp.order_errand('pod main');
select pg_temp.order_errand('pod no store', false);
select public.customer_select_rider(pg_temp.eid('pod main'), '00000000-0000-4000-8000-0000000009d1');
select pg_temp.act_as('00000000-0000-4000-8000-0000000009d1');
select public.rider_accept_errand(pg_temp.eid('pod main'));

-- 3. Wrong-pin reports ------------------------------------------------------------------------------
select throws_like($$select public.rider_report_wrong_pin(pg_temp.eid('pod main'), 'store')$$,
  '%which pin%', 'the pin must be pickup or dropoff');
select throws_like(format('select public.rider_report_wrong_pin(%L, %L, %L)', pg_temp.eid('pod main'), 'dropoff', repeat('x', 301)),
  '%300 characters%', 'the note is short');
select is((select status from public.rider_report_wrong_pin(pg_temp.eid('pod main'), 'pickup', '  Store is across the bridge  ')),
  'open', 'the rider reports the store pin');
select is((select note from public.job_pin_reports where job_id = pg_temp.eid('pod main') and pin = 'pickup'),
  'Store is across the bridge', 'the note is trimmed');
select ok((select rider_location is not null and job_status = 'confirmed'
           from pg_temp.report(pg_temp.eid('pod main'), 'pickup')),
  'the rider''s last location and the step are kept');
select is((select customer_id from pg_temp.report(pg_temp.eid('pod main'), 'pickup')),
  '00000000-0000-4000-8000-0000000009c1'::uuid, 'the report names the customer (for the flag)');
select throws_like($$select public.rider_report_wrong_pin(pg_temp.eid('pod main'), 'pickup')$$,
  '%already reported%', 'one report per pin');
select is((select delivery_fee_centavos from public.errands where id = pg_temp.eid('pod main')), 5500::bigint,
  'the fee stays locked');
select pg_temp.act_as('00000000-0000-4000-8000-0000000009d2');
select throws_like($$select public.rider_report_wrong_pin(pg_temp.eid('pod main'), 'dropoff')$$,
  '%errand not found%', 'another rider cannot report on it');
select is((select count(*) from public.job_pin_reports where job_id = pg_temp.eid('pod main')), 0::bigint,
  'and cannot see its reports');
select pg_temp.act_as('00000000-0000-4000-8000-0000000009c1');
select is((select count(*) from public.job_pin_reports where job_id = pg_temp.eid('pod main')), 0::bigint,
  'the customer does not see reports (ops only)');
select public.customer_select_rider(pg_temp.eid('pod no store'), '00000000-0000-4000-8000-0000000009d2');
select pg_temp.act_as('00000000-0000-4000-8000-0000000009d2');
select public.rider_accept_errand(pg_temp.eid('pod no store'));
select throws_like($$select public.rider_report_wrong_pin(pg_temp.eid('pod no store'), 'pickup')$$,
  '%no store pin%', '"any nearby store" has no store pin to report');
select is((select pin from public.rider_report_wrong_pin(pg_temp.eid('pod no store'), 'dropoff')), 'dropoff',
  'its drop-off pin can be reported');

-- 4. Drop-off photo ---------------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-4000-8000-0000000009d1');
select public.rider_advance_errand(pg_temp.eid('pod main'), 'purchasing');
select throws_like(format('select public.rider_submit_dropoff_proof(%L, %L, %L)', pg_temp.eid('pod main'),
    pg_temp.eid('pod main') || '/d.jpg', 'image/jpeg'),
  '%not in transit%', 'no drop-off photo while still shopping');
select throws_ok(format($f$insert into storage.objects (bucket_id, name) values ('job-proofs', %L)$f$,
    pg_temp.eid('pod main') || '/early.jpg'), '42501', null, 'no photo upload while still shopping');
select public.rider_submit_receipt(pg_temp.eid('pod main'), pg_temp.receipt_photo(pg_temp.eid('pod main')), 'image/jpeg', 30000);
select lives_ok(format($f$insert into storage.objects (bucket_id, name) values ('job-proofs', %L)$f$,
    pg_temp.eid('pod main') || '/direct.jpg'), 'the rider can upload into the errand folder in transit');
select pg_temp.act_as('00000000-0000-4000-8000-0000000009d2');
select throws_ok(format($f$insert into storage.objects (bucket_id, name) values ('job-proofs', %L)$f$,
    pg_temp.eid('pod main') || '/other.jpg'), '42501', null, 'another rider cannot upload into it');
select pg_temp.act_as('00000000-0000-4000-8000-0000000009c2');
select is((select count(*) from storage.objects where bucket_id = 'job-proofs'
            and name like pg_temp.eid('pod main') || '/%'), 0::bigint, 'an unrelated customer cannot see its photos');
select pg_temp.act_as('00000000-0000-4000-8000-0000000009c1');
select ok((select count(*) from storage.objects where bucket_id = 'job-proofs'
            and name like pg_temp.eid('pod main') || '/%') > 0, 'the errand''s customer can');
select pg_temp.act_as('00000000-0000-4000-8000-0000000009d1');
select throws_like(format('select public.rider_settle_errand(%L, %s)', pg_temp.eid('pod main'), 100000),
  '%drop-off photo%', 'settling needs the drop-off photo');
select throws_like(format('select public.rider_submit_dropoff_proof(%L, %L, %L)', pg_temp.eid('pod main'),
    pg_temp.eid('pod no store') || '/d.jpg', 'image/jpeg'),
  '%errand folder%', 'the photo must be in this errand''s folder');
select throws_like(format('select public.rider_submit_dropoff_proof(%L, %L, %L)', pg_temp.eid('pod main'),
    pg_temp.eid('pod main') || '/d.gif', 'image/gif'),
  '%JPG or PNG%', 'only photo types');
select throws_like(format('select public.rider_submit_dropoff_proof(%L, %L, %L)', pg_temp.eid('pod main'),
    pg_temp.eid('pod main') || '/missing.jpg', 'image/jpeg'),
  '%didn''t upload%', 'the photo must have been uploaded');
select pg_temp.upload(pg_temp.eid('pod main') || '/not-mine.jpg', '00000000-0000-4000-8000-0000000009d2');
select throws_like(format('select public.rider_submit_dropoff_proof(%L, %L, %L)', pg_temp.eid('pod main'),
    pg_temp.eid('pod main') || '/not-mine.jpg', 'image/jpeg'),
  '%didn''t upload%', 'the photo must be the rider''s own upload');
select pg_temp.upload(pg_temp.eid('pod main') || '/d1.jpg');
select pg_temp.upload(pg_temp.eid('pod main') || '/d2.jpg');
select is((select kind from public.rider_submit_dropoff_proof(pg_temp.eid('pod main'), pg_temp.eid('pod main') || '/d1.jpg', 'image/jpeg')),
  'dropoff', 'the rider records the drop-off photo');
select is((select storage_path from public.rider_submit_dropoff_proof(pg_temp.eid('pod main'), pg_temp.eid('pod main') || '/d2.jpg', 'image/jpeg')),
  pg_temp.eid('pod main') || '/d2.jpg', 'a retake replaces it');
select is((select count(*) from public.job_proofs where job_id = pg_temp.eid('pod main')), 1::bigint, 'still one drop-off photo');
select pg_temp.act_as('00000000-0000-4000-8000-0000000009d2');
select throws_like(format('select public.rider_submit_dropoff_proof(%L, %L, %L)', pg_temp.eid('pod main'),
    pg_temp.eid('pod main') || '/d1.jpg', 'image/jpeg'),
  '%errand not found%', 'another rider cannot add a photo');
select is((select count(*) from public.job_proofs where job_id = pg_temp.eid('pod main')), 0::bigint,
  'or see it');
select pg_temp.act_as('00000000-0000-4000-8000-0000000009c1');
select is((select count(*) from public.job_proofs where job_id = pg_temp.eid('pod main')), 1::bigint,
  'the customer sees the photo');
select pg_temp.act_as('00000000-0000-4000-8000-0000000009d1');
select is((select status from public.rider_settle_errand(pg_temp.eid('pod main'), 100000)), 'delivered',
  'with the photo, the rider settles');
select throws_like(format('select public.rider_report_wrong_pin(%L, %L)', pg_temp.eid('pod main'), 'dropoff'),
  '%already ended%', 'no reports after delivery');
select throws_like(format('select public.rider_submit_dropoff_proof(%L, %L, %L)', pg_temp.eid('pod main'),
    pg_temp.eid('pod main') || '/d1.jpg', 'image/jpeg'),
  '%not in transit%', 'no retake after settling');
reset role;

-- 5. Ops review and the customer flag ----------------------------------------------------------------
select is((select count(*) from public.job_pin_reports where customer_id = '00000000-0000-4000-8000-0000000009c1'),
  2::bigint, 'two reports on this customer''s errands (flag threshold: PHASE1_BOGO.wrongPinFlagReports)');
select throws_like(format('select public.admin_review_pin_report(%L, %L)', '00000000-0000-4000-8000-0000000009c1',
    (select id from public.job_pin_reports where job_id = pg_temp.eid('pod main'))),
  '%admin required%', 'a non-admin cannot review');
select throws_like(format('select public.admin_review_pin_report(%L, %L, %L)', '00000000-0000-4000-8000-0000000009a1',
    (select id from public.job_pin_reports where job_id = pg_temp.eid('pod main')), repeat('x', 501)),
  '%500 characters%', 'the review note is short');
select is((select status from public.admin_review_pin_report('00000000-0000-4000-8000-0000000009a1',
    (select id from public.job_pin_reports where job_id = pg_temp.eid('pod main')), 'Called the customer')),
  'reviewed', 'ops marks it reviewed');
select ok((select reviewed_by = '00000000-0000-4000-8000-0000000009a1' and reviewed_at is not null
                  and review_note = 'Called the customer'
           from public.job_pin_reports where job_id = pg_temp.eid('pod main')),
  'who, when and the note are kept');
select throws_like(format('select public.admin_review_pin_report(%L, %L)', '00000000-0000-4000-8000-0000000009a1',
    (select id from public.job_pin_reports where job_id = pg_temp.eid('pod main'))),
  '%already reviewed%', 'a report is reviewed once');

select * from finish();
rollback;
