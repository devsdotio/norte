-- F1.8 — run with: npx supabase test db
-- Everything happens inside one transaction that is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

-- create_errand is service_role only since 20251204180000 (ADR-031). Tests still use it as a
-- shortcut: this wrapper runs it as service_role; auth.uid() is still the acting customer.
create function pg_temp.create_errand(
  p_zone_slug text, p_kind text, p_settlement_mode text, p_estimated_goods_centavos bigint,
  p_dropoff_landmark text, p_description text default null, p_category text default null,
  p_pickup_hint text default null, p_cargo_size text default null, p_requires_advance_payment boolean default false
) returns public.errands language sql security definer as $w$
  select public.create_errand(p_zone_slug, p_kind, p_settlement_mode, p_estimated_goods_centavos,
    p_dropoff_landmark, p_description, p_category, p_pickup_hint, p_cargo_size, p_requires_advance_payment);
$w$;
alter function pg_temp.create_errand(text, text, text, bigint, text, text, text, text, text, boolean) owner to service_role;
grant execute on function pg_temp.create_errand(text, text, text, bigint, text, text, text, text, text, boolean) to public;

-- Fixtures: a1 admin, b1/b2 riders, c1 customer ------------------------------
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at) values
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000001', now()),
  ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000002', now()),
  ('00000000-0000-4000-8000-0000000000b2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000003', now()),
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000004', now());
-- c2 signed up with email only.
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'x@example.test');
-- c3 has a phone number that was never confirmed by OTP.
insert into auth.users (id, instance_id, aud, role, phone) values
  ('00000000-0000-4000-8000-0000000000c3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000005');
update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-0000000000a1';

create function pg_temp.act_as(p_id text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
end $$;

grant execute on function pg_temp.act_as(text) to public;

create function pg_temp.submitted(p_id uuid) returns timestamptz language sql as
  'select kyc_submitted_at from public.rider_profiles where profile_id = p_id';

-- Ops decision on the current submission.
create function pg_temp.ops(p_id uuid, p_status text, p_note text default null) returns void language sql as
  $$select public.admin_set_rider_status('00000000-0000-4000-8000-0000000000a1', p_id, p_status, p_note, pg_temp.submitted(p_id))$$;

create function pg_temp.upload_all(p_id uuid) returns void language plpgsql as $$
declare k text;
begin
  foreach k in array array['government_id','drivers_license_front','drivers_license_back','vehicle_or','vehicle_cr','selfie','vehicle_photo'] loop
    perform public.kyc_record_upload(p_id, k, p_id || '/' || k || '/' || gen_random_uuid() || '.jpg', md5(k || p_id));
  end loop;
end $$;

create function pg_temp.approve_docs(p_id uuid) returns void language plpgsql as $$
declare d record;
begin
  for d in select kind from public.rider_kyc_documents where rider_id = p_id loop
    perform public.admin_review_kyc_document('00000000-0000-4000-8000-0000000000a1', p_id, d.kind, true, null, pg_temp.submitted(p_id));
  end loop;
end $$;

-- 1. Only the support contact is callable signed out (F7.4, 20251226090000); internals are not callable signed in
select is(
  (select coalesce(array_agg(p.oid::regprocedure::text order by 1), '{}') from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and has_function_privilege('anon', p.oid, 'execute')),
  array['support_contact()']::text[], 'anon can execute only support_contact in public');
select ok(not has_function_privilege('authenticated', f, 'execute'), f || ' is internal')
from unnest(array[
  'public.release_errand_float(uuid)',
  'public.log_errand_status_event(uuid,text,text,uuid)',
  'public.expire_stale_rider_confirms()',
  'public.rider_name_is_valid(text)',
  'public.rider_take_claims(uuid)',
  'public.kyc_record_upload(uuid,text,text,text)',
  'public.admin_set_rider_status(uuid,uuid,text,text,timestamptz)',
  'public.rider_lock_editable()',
  'public.rider_assert_approved(uuid)',
  'public.rider_assert_kyc_complete(uuid,boolean)',
  'public.rider_assert_phone_verified()',
  'public.rider_sync_display_name(uuid)',
  'public.log_rider_kyc_event(uuid,uuid,text,text,text)',
  'public.assert_admin_profile(uuid,uuid)',
  'public.set_profile_role(uuid,text)',
  'public.admin_review_kyc_document(uuid,uuid,text,boolean,text,timestamptz)',
  'public.admin_release_rider_claims(uuid,uuid)'
]) as f;
select is(
  (select count(*)::int from information_schema.role_table_grants
   where table_schema = 'public' and grantee = 'anon'
     and (table_name like 'rider%' or table_name like 'errand%'
          or table_name in ('profiles', 'service_zones'))),
  0, 'anon holds no table grants');

select ok(has_function_privilege('service_role', f, 'execute'), f || ' is callable by the server')
from unnest(array[
  'public.kyc_record_upload(uuid,text,text,text)',
  'public.admin_set_rider_status(uuid,uuid,text,text,timestamptz)',
  'public.admin_review_kyc_document(uuid,uuid,text,boolean,text,timestamptz)',
  'public.admin_release_rider_claims(uuid,uuid)'
]) as f;
create function public.zz_probe() returns int language sql as 'select 1';
select ok(not has_function_privilege('authenticated', 'public.zz_probe()', 'execute')
      and not has_function_privilege('anon', 'public.zz_probe()', 'execute'),
  'new functions start closed');
drop function public.zz_probe();

-- 2. Self-approval is closed --------------------------------------------------
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000000c2');
select throws_ok($$select public.rider_register(2::smallint)$$, '42501', null, 'email-only account cannot register as a rider');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000c3');
select throws_ok($$select public.rider_register(2::smallint)$$, '42501', null, 'an unconfirmed phone cannot register as a rider');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000b1');
select throws_ok(
  $$insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values ('00000000-0000-4000-8000-0000000000b1', 4, 'approved')$$,
  '42501', null, 'rider cannot insert their own profile row');
select lives_ok($$select public.rider_register(3::smallint)$$, 'rider_register creates a draft');
select lives_ok($$select public.rider_register(2::smallint)$$, 'tier can be corrected while draft');
select is((select kyc_status || vehicle_tier from public.rider_profiles), 'draft2', 'draft, tier 2');
select throws_ok(
  $$update public.profiles set phone = '1' where id = '00000000-0000-4000-8000-0000000000b1'$$,
  '42501', null, 'phone is not client-writable');
select throws_ok(
  $$insert into public.rider_vehicle_details (rider_id, plate_number) values ('00000000-0000-4000-8000-0000000000b1', 'X')$$,
  '42501', null, 'vehicle table is not client-writable');

-- 3. KYC gates ----------------------------------------------------------------
select throws_ok(
  $$select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05)$$,
  '42501', null, 'draft rider cannot go online');
select throws_ok($$select public.rider_update_declared_cash(1000)$$, '42501', null, 'draft rider cannot declare cash');
select lives_ok($$select public.rider_set_online(false)$$, 'going offline is always allowed');

-- 4. Identity and submission --------------------------------------------------
select throws_ok(
  $$select public.rider_save_identity('Juan', null, 'Cruz', (current_date - interval '17 years')::date, 'philsys', '1234567890')$$,
  'P0001', null, 'under 18 refused');
select throws_ok($$select public.rider_submit_kyc()$$, 'P0001', null, 'cannot submit without consent');
select public.rider_accept_kyc_consent('test');
select public.rider_save_identity('Juan', null, 'Cruz', '1990-01-01', 'philsys', 'TST4-5678-90');
select public.rider_save_vehicle('ZZT 1234', 'OR1', 'CR1', 'Honda', 'Click', 'Black', null, null, null, 'T77-23-456789', '2035-01-01');
select throws_ok($$select public.rider_submit_kyc()$$, 'P0001', null, 'cannot submit without documents');
select throws_ok(
  $$update public.profiles set display_name = 'Fake' where id = '00000000-0000-4000-8000-0000000000b1'$$,
  '42501', null, 'name locked as soon as identity is entered');
select throws_ok(
  $$select public.rider_save_identity('Juan', null, 'Cruz', '1990-01-01', 'philsys', U&'\0422ST4-5678-90')$$,
  'P0001', null, 'look-alike letters refused in an ID number');
-- Save-time validation (20251203090000): readable errors, nothing truncated.
select throws_ok(
  $$select public.rider_save_identity('Juan2', null, 'Cruz', '1990-01-01', 'philsys', 'TST4-5678-90')$$,
  'P0001', 'Use letters only in your name — no numbers or symbols.', 'digits refused in a name');
select throws_ok(
  $$select public.rider_save_identity('Juan', 'C@', 'Cruz', '1990-01-01', 'philsys', 'TST4-5678-90')$$,
  'P0001', 'Use letters only in your name — no numbers or symbols.', 'symbols refused in a middle name');
select lives_ok(
  $$select public.rider_save_identity('Ma. Niña', 'D''Souza', 'Peña-Cruz', '1990-01-01', 'philsys', 'TST4-5678-90')$$,
  'accents, ñ, periods, apostrophes and hyphens accepted in names');
select throws_ok(
  format($$select public.rider_save_identity(%L, null, 'Cruz', '1990-01-01', 'philsys', 'TST4-5678-90')$$, repeat('A', 81)),
  'P0001', 'Keep each name to 80 characters or fewer.', 'over-long name refused');
select throws_ok(
  $$select public.rider_save_identity('Juan', null, 'Cruz', '1990-01-01', 'library_card', 'TST4-5678-90')$$,
  'P0001', 'Choose the ID you will photograph.', 'unknown ID type refused with a sentence');
select throws_ok(
  format($$select public.rider_save_identity('Juan', null, 'Cruz', '1990-01-01', 'philsys', %L)$$, repeat('1', 61)),
  'P0001', 'Keep the ID number to 60 characters or fewer.', 'over-long ID number refused');
select public.rider_save_identity('Juan', null, 'Cruz', '1990-01-01', 'philsys', 'TST4-5678-90');
select throws_ok(
  format($$select public.rider_save_vehicle('ZZT 1234', %L, 'CR1', 'Honda', 'Click', 'Black', null, null, null, 'T77-23-456789', '2035-01-01')$$, repeat('9', 61)),
  'P0001', 'Keep each unit detail to 60 characters or fewer.', 'over-long unit detail refused, not truncated');
select throws_ok(
  $$select public.rider_save_vehicle('ZZT 1234', 'OR1', 'CR1', 'Honda', 'Click', 'Black', null, null, null, 'T77-23-456789', (current_date - 1))$$,
  'P0001', 'This driver''s license has expired. Renew it before applying.', 'expired license refused on save');
select throws_ok(
  $$select public.rider_save_vehicle('ZZT 1234', 'OR1', 'CR1', 'Honda', 'Click', 'Black', null, null, null, 'T77-23-456789', ((now() at time zone 'Asia/Manila')::date + 7306))$$,
  'P0001', 'Check the license expiry date.', 'implausible expiry refused on save');
select throws_ok(
  $$select public.rider_save_vehicle('Z1', 'OR1', 'CR1', 'Honda', 'Click', 'Black', null, null, null, 'T77-23-456789', '2035-01-01')$$,
  'P0001', 'Enter the full plate number using letters, numbers, spaces or dashes.', 'unusable plate refused on save');
select lives_ok(
  $$select public.rider_save_vehicle(null, null, null, null, null, null, null, null, null, null, null)$$,
  'an empty draft still saves (presence is checked at submit)');
select public.rider_save_vehicle('ZZT 1234', 'OR1', 'CR1', 'Honda', 'Click', 'Black', null, null, null, 'T77-23-456789', '2035-01-01');
reset role;
select pg_temp.upload_all('00000000-0000-4000-8000-0000000000b1');
set local role authenticated;
select lives_ok($$select public.rider_submit_kyc()$$, 'complete application submits');
select is((select display_name from public.profiles), 'Juan Cruz', 'name comes from the verified identity');

-- 5. Locked while under review ------------------------------------------------
select throws_ok(
  $$select public.rider_save_vehicle('NEW 999', 'OR1', 'CR1', 'Honda', 'Click', 'Black', null, null, null, 'T77-23-456789', '2035-01-01')$$,
  '42501', null, 'vehicle locked while pending');
select throws_ok(
  $$update public.profiles set display_name = 'Fake' where id = '00000000-0000-4000-8000-0000000000b1'$$,
  '42501', null, 'name locked while pending');
select throws_ok(
  $$select public.rider_save_identity('Pedro', null, 'Santos', '1990-01-01', 'passport', 'OTHER-12345')$$,
  '42501', null, 'identity locked while pending');
select throws_ok(
  $$select public.rider_register(4::smallint)$$,
  '42501', null, 'tier locked while pending');
reset role;
select throws_ok(
  $$select public.kyc_record_upload('00000000-0000-4000-8000-0000000000b1', 'selfie', '00000000-0000-4000-8000-0000000000b1/selfie/x.jpg', 'x')$$,
  '42501', null, 'documents locked while pending');

-- 6. One account per person ---------------------------------------------------
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000000b2');
select public.rider_register(2::smallint);
select public.rider_accept_kyc_consent('test');
select public.rider_save_identity('Pedro', null, 'Reyes', '1991-01-01', 'passport', 'tst4567890');
select public.rider_save_vehicle('NEW 1', 'OR2', 'CR2', 'Yamaha', 'Mio', 'Red', null, null, null, 'T99-99-999999', '2035-01-01');
reset role;
select pg_temp.upload_all('00000000-0000-4000-8000-0000000000b2');
set local role authenticated;
select throws_ok($$select public.rider_submit_kyc()$$, '23505', null, 'same government ID number blocked despite formatting');
select public.rider_save_identity('Pedro', null, 'Reyes', '1991-01-01', 'drivers_license', 't7723456789');
select throws_ok($$select public.rider_submit_kyc()$$, '23505', null, 'license reused as a government ID blocked');
select public.rider_save_identity('Pedro', null, 'Reyes', '1991-01-01', 'passport', 'P7654321');
select public.rider_save_vehicle('zzt-1234', 'OR2', 'CR2', 'Yamaha', 'Mio', 'Red', null, null, null, 'T99-99-999999', '2035-01-01');
select throws_ok($$select public.rider_submit_kyc()$$, '23505', null, 'same plate blocked');
select is((select kyc_status from public.rider_profiles), 'draft', 'blocked application stays a draft');
select is((select count(*)::int from public.rider_identities), 1, 'a rider reads only their own identity');
select throws_ok($$select * from public.rider_unique_claims$$, '42501', null, 'claims are not readable by riders');
select throws_ok($$select actor_id from public.rider_kyc_events$$, '42501', null, 'riders cannot see which admin acted');
reset role;

-- 7. Admin review -------------------------------------------------------------
select throws_ok(
  $$select public.admin_set_rider_status('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000b1', 'approved')$$,
  '42501', null, 'non-admin actor refused');
select throws_ok(
  $$select pg_temp.ops('00000000-0000-4000-8000-0000000000b1', 'approved')$$,
  'P0001', null, 'cannot approve before documents are approved');
select throws_ok(
  $$select pg_temp.ops('00000000-0000-4000-8000-0000000000b1', 'rejected', 'short')$$,
  'P0001', null, 'reject needs a reason');
select throws_ok(
  $$select public.admin_review_kyc_document('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1', 'selfie', true, null, '2000-01-01')$$,
  'P0001', null, 'a stale page cannot approve a newer submission');
select throws_ok(
  $$select public.admin_set_rider_status('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1', 'rejected', 'Reason long enough', '2000-01-01')$$,
  'P0001', null, 'a stale page cannot reject a newer submission');
set local role service_role;
select throws_ok(
  $$update public.rider_profiles set kyc_status = 'approved' where profile_id = '00000000-0000-4000-8000-0000000000b1'$$,
  '42501', null, 'even server code cannot set kyc_status directly');
reset role;

-- Reject keeps the person's claim, frees the unit, and the rider may resubmit.
select pg_temp.approve_docs('00000000-0000-4000-8000-0000000000b1');
select lives_ok(
  $$select pg_temp.ops('00000000-0000-4000-8000-0000000000b1', 'rejected', 'Selfie does not match the license')$$,
  'reject with a reason');
select is(
  (select string_agg(distinct kind, ',') from public.rider_unique_claims where rider_id = '00000000-0000-4000-8000-0000000000b1'),
  'identity', 'reject keeps identity claims and frees the plate');
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000000b1');
select is((select kyc_status_note from public.rider_profiles), 'Selfie does not match the license', 'rider reads the reason');
select public.rider_save_vehicle('ZZT 1234', 'OR1', 'CR1', 'Honda', 'Click', 'Black', null, null, null, 'T77-23-456789', '2035-01-01');
select is(
  (select count(*)::int from public.rider_kyc_documents where review_status = 'approved'),
  7, 'saving an unchanged form keeps document approvals');
select public.rider_register(4::smallint);
select is(
  (select count(*)::int from public.rider_kyc_documents where review_status = 'approved'),
  2, 'changing tier sends the unit documents back to review');
select public.rider_register(2::smallint);
select public.rider_save_identity('Juan', null, 'Cruz', '1990-01-01', 'philsys', 'ZZOTHER-1');
select lives_ok($$select public.rider_submit_kyc()$$, 'rejected rider resubmits');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000b2');
select public.rider_save_identity('Pedro', null, 'Reyes', '1991-01-01', 'passport', 'TST4567890');
select throws_ok($$select public.rider_submit_kyc()$$, '23505', null, 'changing an ID number does not free the old one');
reset role;
select lives_ok(
  $$select public.admin_release_rider_claims('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1')$$,
  'ops can release old numbers');
set local role authenticated;
select public.rider_save_vehicle('QQX 5678', 'OR2', 'CR2', 'Yamaha', 'Mio', 'Red', null, null, null, 'T99-99-999999', '2035-01-01');
select lives_ok($$select public.rider_submit_kyc()$$, 'a released number can be registered');
reset role;
select pg_temp.approve_docs('00000000-0000-4000-8000-0000000000b1');
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000000b1');
reset role;
select lives_ok(
  $$select pg_temp.ops('00000000-0000-4000-8000-0000000000b1', 'approved')$$,
  'complete rider is approved');

-- Fixture (ADR-028, 20251204170000): test riders get ₱1,000 of commission credit to go online and accept.
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason)
select rp.profile_id, 'adjustment', 100000, rp.profile_id, 'test fixture credit'
from public.rider_profiles as rp
where rp.profile_id::text like '00000000-0000-4000-8000-%'
  and not exists (select 1 from public.rider_credit_ledger as l where l.rider_id = rp.profile_id);

-- 8. Work, then suspension ----------------------------------------------------
set local role authenticated;
select ok(
  (select online from public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05)),
  'approved rider goes online');
select lives_ok($$select public.rider_update_declared_cash(100000)$$, 'approved rider declares cash');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000c1');
select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 10000, 'plaza', 'buy rice');
select lives_ok(
  $$select public.customer_select_rider((select id from public.errands), '00000000-0000-4000-8000-0000000000b1')$$,
  'customer picks the rider');
reset role;
select pg_temp.ops('00000000-0000-4000-8000-0000000000b1', 'suspended', 'Reported for fake receipts');
select is(
  (select online from public.rider_presence where rider_id = '00000000-0000-4000-8000-0000000000b1'),
  false, 'suspension forces the rider offline');
select is((select status from public.errands where description = 'buy rice'), 'awaiting_rider', 'an unanswered pick returns to the customer');
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000000b1');
select throws_ok($$select public.rider_accept_errand(gen_random_uuid())$$, '42501', null, 'suspended rider cannot accept');
select throws_ok($$select public.rider_submit_kyc()$$, '42501', null, 'suspended rider cannot resubmit');
select ok((select count(*) >= 10 from (select id from public.rider_kyc_events) x), 'rider reads the full remark history');
reset role;
select lives_ok(
  $$select pg_temp.ops('00000000-0000-4000-8000-0000000000b1', 'approved')$$,
  'suspended rider is reinstated');
set local role authenticated;
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select pg_temp.act_as('00000000-0000-4000-8000-0000000000c1');
select public.customer_select_rider((select id from public.errands), '00000000-0000-4000-8000-0000000000b1');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000b1');
select is((select status from public.rider_accept_errand((select id from public.errands))), 'confirmed', 'approved rider accepts');
select is((select reserved_float_centavos from public.rider_presence), 11000::bigint, '110% float reserved');
reset role;
select throws_ok(
  $$select public.admin_set_rider_status('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a1', 'suspended', 'self review test')$$,
  '42501', null, 'an admin cannot review themselves');
select lives_ok($$select pg_temp.ops('00000000-0000-4000-8000-0000000000b1', 'suspended', 'Reported a second time')$$, 'suspend mid-errand');
select is((select status from public.errands where description = 'buy rice'), 'confirmed', 'a confirmed errand stays with the rider');
select lives_ok($$select pg_temp.ops('00000000-0000-4000-8000-0000000000b1', 'resubmit', 'Please retake your selfie')$$, 'suspended rider can be sent back to resubmit');

select * from finish();
rollback;
