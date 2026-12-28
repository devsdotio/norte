-- F1.15 / F1.11 — a customer ops put on hold cannot delete their account to start fresh with the same number
-- (20260119090000; audit 2026-12-28 §2 #3, decided: refuse). Run with: pnpm test:db
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at) values
  ('00000000-0000-4000-8000-0000000119c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990011901', now()),
  ('00000000-0000-4000-8000-0000000119c2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990011902', now()),
  ('00000000-0000-4000-8000-0000000119ad', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990011903', now()),
  ('00000000-0000-4000-8000-0000000119b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990011904', now());
-- c1: the customer ops suspend · c2: a customer in good standing · ad: admin · b1: a rider suspended as a rider only
update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-0000000119ad';
update public.profiles set display_name = 'Hold Test' where id = '00000000-0000-4000-8000-0000000119c1';

select public.admin_set_customer_status('00000000-0000-4000-8000-0000000119ad', '00000000-0000-4000-8000-0000000119c1',
  'suspended', 'Fake orders reported by two riders');

-- 1. Refused while on hold ------------------------------------------------------------------
select is(public.account_delete('00000000-0000-4000-8000-0000000119c1'), 'customer_on_hold',
  'a customer on hold cannot delete their account');
select is(
  (select row(p.deleted_at is null, p.phone, p.display_name, p.customer_status)::text from public.profiles as p
   where p.id = '00000000-0000-4000-8000-0000000119c1'),
  row(true, '639990011901', 'Hold Test', 'suspended')::text,
  'nothing changed: the account keeps its number, name and hold');

-- 2. A customer in good standing still deletes -----------------------------------------------
select is(public.account_delete('00000000-0000-4000-8000-0000000119c2'), 'deleted',
  'a customer who is not on hold deletes as before');
select is(public.account_delete('00000000-0000-4000-8000-0000000119c2'), 'already_deleted',
  'a retry after deleting says already deleted, not on hold (deletion marks the profile suspended)');

-- A rider's own suspension (KYC) is not a customer hold: it does not block deletion.
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values
  ('00000000-0000-4000-8000-0000000119b1', 2, 'suspended');
select is((select customer_status from public.profiles where id = '00000000-0000-4000-8000-0000000119b1'), 'active',
  'fixture: the rider is suspended as a rider, not as a customer');
select is(public.account_delete('00000000-0000-4000-8000-0000000119b1'), 'deleted',
  'a rider suspended only on the rider side can still delete');

-- 3. Once ops reinstate them, they can delete -------------------------------------------------
select public.admin_set_customer_status('00000000-0000-4000-8000-0000000119ad', '00000000-0000-4000-8000-0000000119c1',
  'active', null);
select is(public.account_delete('00000000-0000-4000-8000-0000000119c1'), 'deleted',
  'after ops reinstate them, the customer can delete');

select * from finish();
rollback;
