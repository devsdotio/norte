-- F7.7 — order photo retention (20260107090000). Run with: pnpm test:db
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

-- c: customer · r: rider
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at) values
  ('00000000-0000-4000-8000-0000000177c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990017701', now()),
  ('00000000-0000-4000-8000-0000000177b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990017702', now());
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status)
values ('00000000-0000-4000-8000-0000000177b1', 2, 'approved');

-- e1: delivered 100 days ago · e2: cancelled 100 days ago, to-settle case still open · e3: still in transit
-- e4: delivered 10 days ago · e5: delivered 100 days ago, handoff review still open
-- e6: delivered 100 days ago, chat report still open · e7: delivered 100 days ago, wrong-pin report still open
insert into public.errands (id, zone_id, customer_id, rider_id, kind, status, settlement_mode, description,
  dropoff_landmark, status_changed_at)
select v.id, z.id, '00000000-0000-4000-8000-0000000177c1', '00000000-0000-4000-8000-0000000177b1', 'pabili', v.status,
  'rider_fronts_cod', 'photo retention test', 'Plaza', now() - v.age
from public.service_zones as z,
  (values
    ('00000000-0000-4000-8000-0000000177e1'::uuid, 'delivered', interval '100 days'),
    ('00000000-0000-4000-8000-0000000177e2'::uuid, 'cancelled', interval '100 days'),
    ('00000000-0000-4000-8000-0000000177e3'::uuid, 'in_transit', interval '100 days'),
    ('00000000-0000-4000-8000-0000000177e4'::uuid, 'delivered', interval '10 days'),
    ('00000000-0000-4000-8000-0000000177e5'::uuid, 'delivered', interval '100 days'),
    ('00000000-0000-4000-8000-0000000177e6'::uuid, 'delivered', interval '100 days'),
    ('00000000-0000-4000-8000-0000000177e7'::uuid, 'delivered', interval '100 days')
  ) as v (id, status, age)
where z.slug = 'bogo-city';

insert into public.errand_cancel_cases (errand_id, rider_id, customer_id, cancelled_from, budget_goods_centavos,
  assumed_spent_centavos)
values ('00000000-0000-4000-8000-0000000177e2', '00000000-0000-4000-8000-0000000177b1',
  '00000000-0000-4000-8000-0000000177c1', 'in_transit', 20000, 20000);
insert into public.errand_handoff_reviews (errand_id, rider_id, customer_id, kind, note)
values ('00000000-0000-4000-8000-0000000177e5', '00000000-0000-4000-8000-0000000177b1',
  '00000000-0000-4000-8000-0000000177c1', 'customer_refused', 'Refused at the door in a test');
with m as (
  insert into public.errand_messages (errand_id, sender_id, recipient_id, client_id, photo_path)
  values ('00000000-0000-4000-8000-0000000177e6', '00000000-0000-4000-8000-0000000177b1',
    '00000000-0000-4000-8000-0000000177c1', '00000000-0000-4000-8000-0000000177d6',
    '00000000-0000-4000-8000-0000000177e6/f77-e6-chat.jpg')
  returning id
)
insert into public.errand_message_reports (message_id, errand_id, reporter_id, reported_id, reason)
select m.id, '00000000-0000-4000-8000-0000000177e6', '00000000-0000-4000-8000-0000000177c1',
  '00000000-0000-4000-8000-0000000177b1', 'harassment'
from m;
insert into public.job_pin_reports (job_kind, job_id, pin, rider_id, customer_id, job_status)
values ('errand', '00000000-0000-4000-8000-0000000177e7', 'dropoff', '00000000-0000-4000-8000-0000000177b1',
  '00000000-0000-4000-8000-0000000177c1', 'delivered');

insert into public.errand_item_photos (errand_id, position, path) values
  ('00000000-0000-4000-8000-0000000177e1', 1, '00000000-0000-4000-8000-0000000177c1/f77-e1-item.jpg'),
  ('00000000-0000-4000-8000-0000000177e3', 1, '00000000-0000-4000-8000-0000000177c1/f77-e3-item.jpg'),
  ('00000000-0000-4000-8000-0000000177e4', 1, '00000000-0000-4000-8000-0000000177c1/f77-e4-item.jpg'),
  ('00000000-0000-4000-8000-0000000177e5', 1, '00000000-0000-4000-8000-0000000177c1/f77-e5-item.jpg');
insert into public.job_proofs (job_kind, job_id, kind, rider_id, storage_path, mime_type) values
  ('errand', '00000000-0000-4000-8000-0000000177e1', 'dropoff', '00000000-0000-4000-8000-0000000177b1',
   '00000000-0000-4000-8000-0000000177e1/f77-e1-proof.jpg', 'image/jpeg'),
  ('errand', '00000000-0000-4000-8000-0000000177e2', 'pickup', '00000000-0000-4000-8000-0000000177b1',
   '00000000-0000-4000-8000-0000000177e2/f77-e2-proof.jpg', 'image/jpeg'),
  ('errand', '00000000-0000-4000-8000-0000000177e7', 'dropoff', '00000000-0000-4000-8000-0000000177b1',
   '00000000-0000-4000-8000-0000000177e7/f77-e7-proof.jpg', 'image/jpeg');

-- The files themselves, with their upload time. Receipts, proofs and chat photos sit in the errand's folder.
insert into storage.objects (bucket_id, name, owner_id, metadata, created_at)
select v.bucket, v.name, '00000000-0000-4000-8000-0000000177c1', '{"size": 1000, "mimetype": "image/jpeg"}'::jsonb, now() - v.age
from (values
  ('errand-item-photos', '00000000-0000-4000-8000-0000000177c1/f77-e1-item.jpg', interval '100 days'),
  ('job-proofs', '00000000-0000-4000-8000-0000000177e1/f77-e1-proof.jpg', interval '100 days'),
  ('job-proofs', '00000000-0000-4000-8000-0000000177e1/f77-e1-proof-retaken-before.jpg', interval '100 days'),
  ('job-proofs', '00000000-0000-4000-8000-0000000177e2/f77-e2-proof.jpg', interval '100 days'),
  ('job-proofs', '00000000-0000-4000-8000-0000000177e2/f77-e2-proof-retaken-before.jpg', interval '100 days'),
  ('errand-item-photos', '00000000-0000-4000-8000-0000000177c1/f77-e3-item.jpg', interval '100 days'),
  ('errand-item-photos', '00000000-0000-4000-8000-0000000177c1/f77-e4-item.jpg', interval '100 days'),
  ('errand-item-photos', '00000000-0000-4000-8000-0000000177c1/f77-e5-item.jpg', interval '100 days'),
  ('errand-chat', '00000000-0000-4000-8000-0000000177e6/f77-e6-chat.jpg', interval '100 days'),
  ('job-proofs', '00000000-0000-4000-8000-0000000177e7/f77-e7-proof.jpg', interval '100 days'),
  ('errand-chat', '00000000-0000-4000-8000-0000000177c1/f77-orphan-old.jpg', interval '100 days'),
  ('errand-chat', '00000000-0000-4000-8000-0000000177c1/f77-orphan-new.jpg', interval '10 days'),
  ('kyc-documents', '00000000-0000-4000-8000-0000000177b1/f77-kyc.jpg', interval '400 days')
) as v (bucket, name, age);

create temp table f77_listed as
select bucket, path from public.photo_purge_candidates(1000) where path like '%/f77-%';

-- 1. Who may call it ----------------------------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.photo_purge_candidates(integer)', 'execute')
          and not has_function_privilege('authenticated', 'public.photo_purge_candidates(integer)', 'execute')
          and has_function_privilege('service_role', 'public.photo_purge_candidates(integer)', 'execute'),
  'only the purge-photos Edge Function (service role) lists photos to remove');
select ok(not has_function_privilege('service_role', 'public.photo_purge_dispatch()', 'execute')
          and not has_function_privilege('authenticated', 'public.photo_purge_dispatch()', 'execute'),
  'only cron starts a purge');
select ok(not has_table_privilege('service_role', 'public.photo_purge_settings', 'select')
          and not has_table_privilege('authenticated', 'public.photo_purge_settings', 'select'),
  'the purge secret is readable by no API role');

-- 2. What is listed -----------------------------------------------------------------------------------------
select set_eq($$select bucket || ':' || path from f77_listed$$,
  array[
    'errand-item-photos:00000000-0000-4000-8000-0000000177c1/f77-e1-item.jpg',
    'job-proofs:00000000-0000-4000-8000-0000000177e1/f77-e1-proof.jpg',
    'job-proofs:00000000-0000-4000-8000-0000000177e1/f77-e1-proof-retaken-before.jpg',
    'errand-chat:00000000-0000-4000-8000-0000000177c1/f77-orphan-old.jpg'
  ],
  'listed: every photo of an errand that ended over 90 days ago, and an unused upload over 90 days old');
select ok(not exists (select 1 from f77_listed where path like '%f77-e2-%'),
  'kept: an errand with an open to-settle case, including a proof that was retaken');
select ok(not exists (select 1 from f77_listed where path like '%f77-e5-%'),
  'kept: an errand with an open handoff review');
select ok(not exists (select 1 from f77_listed where path like '%f77-e6-%'),
  'kept: an errand with an open chat report (the reported photo is evidence)');
select ok(not exists (select 1 from f77_listed where path like '%f77-e7-%'),
  'kept: an errand with an open wrong-pin report');
select ok(not exists (select 1 from f77_listed where path like '%f77-e3-%'),
  'kept: an errand still in progress, however old its photos');
select ok(not exists (select 1 from f77_listed where path like '%f77-e4-%'),
  'kept: an errand that ended less than 90 days ago, even if a photo is older');
select ok(not exists (select 1 from f77_listed where path like '%f77-orphan-new%'),
  'kept: an unused upload less than 90 days old');
select ok(not exists (select 1 from f77_listed where bucket = 'kyc-documents'),
  'KYC images are never listed here');

-- 3. Settling releases the photos; the limit holds ---------------------------------------------------------
delete from public.errand_cancel_cases where errand_id = '00000000-0000-4000-8000-0000000177e2';
update public.errand_message_reports set status = 'reviewed', reviewed_at = now(),
  reviewed_by = '00000000-0000-4000-8000-0000000177c1'
where errand_id = '00000000-0000-4000-8000-0000000177e6';
select ok(exists (select 1 from public.photo_purge_candidates(1000) where path like '%f77-e2-proof-retaken-before.jpg'),
  'once the case is gone, its photos are listed, the retaken one too');
select ok(exists (select 1 from public.photo_purge_candidates(1000) where path like '%f77-e6-chat.jpg'),
  'once the chat report is reviewed, the photo is listed');
select ok((select count(*) from public.photo_purge_candidates(1)) <= 1, 'the limit is respected');
select ok((select count(*) from public.photo_purge_candidates(5000)) <= 1000, 'at most 1000 per call (one Storage delete)');

-- 4. Scheduled ---------------------------------------------------------------------------------------------
select ok(not exists (select 1 from pg_extension where extname = 'pg_cron')
          or exists (select 1 from cron.job where jobname = 'photo-purge'),
  'the daily purge is scheduled');

select * from finish();
rollback;
