-- F1.15 — account deletion (20260106090000). Run with: pnpm test:db
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

-- c1: customer · r1: approved rider · a1: admin · c2: customer with an open order · r2: rider with credit
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at) values
  ('00000000-0000-4000-8000-0000000115c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990011501', now()),
  ('00000000-0000-4000-8000-0000000115b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990011502', now()),
  ('00000000-0000-4000-8000-0000000115a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990011503', now()),
  ('00000000-0000-4000-8000-0000000115c2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990011504', now()),
  ('00000000-0000-4000-8000-0000000115b2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990011505', now());
update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-0000000115a1';
update public.profiles set display_name = 'Juan Cruz', phone = '639990011501' where id = '00000000-0000-4000-8000-0000000115c1';
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values
  ('00000000-0000-4000-8000-0000000115b1', 2, 'approved'),
  ('00000000-0000-4000-8000-0000000115b2', 2, 'approved');
update public.rider_presence set online = true, declared_cash_centavos = 50000,
  last_location = extensions.st_setsrid(extensions.st_makepoint(124.01, 11.05), 4326)::extensions.geography,
  last_location_at = now()
where rider_id = '00000000-0000-4000-8000-0000000115b1';

insert into public.customer_addresses (user_id, barangay, landmark)
values ('00000000-0000-4000-8000-0000000115c1', 'Cogon', 'Near the plaza');
insert into public.push_tokens (profile_id, token, platform)
values ('00000000-0000-4000-8000-0000000115c1', 'ExponentPushToken[f115-test]', 'android');
insert into public.customer_sukis (customer_id, rider_id)
values ('00000000-0000-4000-8000-0000000115c1', '00000000-0000-4000-8000-0000000115b1');
insert into public.reward_budget_months (month, limit_centavos) values (public.reward_month(), 100000)
on conflict (month) do nothing;
insert into public.customer_vouchers (id, customer_id, kind, face_centavos, budget_month, expires_at)
values ('00000000-0000-4000-8000-000000011501', '00000000-0000-4000-8000-0000000115c1', 'welcome', 2000,
  public.reward_month(), now() + interval '30 days');
-- Counted against the month as voucher_issue does (committed = open face value), so deleting can release it.
update public.reward_budget_months set committed_centavos = committed_centavos + 2000 where month = public.reward_month();

-- 1. Who may call it ----------------------------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.account_delete(uuid)', 'execute')
          and not has_function_privilege('authenticated', 'public.account_delete(uuid)', 'execute')
          and has_function_privilege('service_role', 'public.account_delete(uuid)', 'execute'),
  'only the delete-account Edge Function (service role) deletes an account');
select is((select count(*)::int from information_schema.column_privileges
           where table_schema = 'public' and table_name = 'profiles' and column_name = 'deleted_at'
             and grantee = 'authenticated' and privilege_type = 'UPDATE'), 0,
  'a signed-in user cannot write deleted_at');

-- 2. Blocks: nothing changes --------------------------------------------------------------------------------
select is(public.account_delete('00000000-0000-4000-8000-0000000115a1'), 'admin_account', 'an admin account is refused');
select is(public.account_delete(null), 'not_found', 'no id is not_found');
select is(public.account_delete('00000000-0000-4000-8000-0000000115ff'), 'not_found', 'an unknown id is not_found');

insert into public.errands (id, zone_id, customer_id, kind, status, settlement_mode, description, dropoff_landmark)
select '00000000-0000-4000-8000-000000011511', z.id, '00000000-0000-4000-8000-0000000115c2', 'pabili', 'awaiting_rider',
  'rider_fronts_cod', 'deletion test errand', 'Plaza'
from public.service_zones as z where z.slug = 'bogo-city';
select is(public.account_delete('00000000-0000-4000-8000-0000000115c2'), 'open_order',
  'a customer with an open order is refused');
select is((select deleted_at from public.profiles where id = '00000000-0000-4000-8000-0000000115c2'), null,
  'and is not deleted');

update public.errands set status = 'in_transit', rider_id = '00000000-0000-4000-8000-0000000115b2'
where id = '00000000-0000-4000-8000-000000011511';
select is(public.account_delete('00000000-0000-4000-8000-0000000115b2'), 'open_job', 'a rider with a job in progress is refused');

update public.errands set status = 'cancelled' where id = '00000000-0000-4000-8000-000000011511';
insert into public.errand_cancel_cases (errand_id, rider_id, customer_id, cancelled_from, budget_goods_centavos,
  assumed_spent_centavos)
values ('00000000-0000-4000-8000-000000011511', '00000000-0000-4000-8000-0000000115b2',
  '00000000-0000-4000-8000-0000000115c2', 'in_transit', 20000, 20000);
select is(public.account_delete('00000000-0000-4000-8000-0000000115b2'), 'open_case',
  'a rider with a to-settle case is refused');
select is(public.account_delete('00000000-0000-4000-8000-0000000115c2'), 'open_case',
  'the customer on the other side of an open case is refused too: ops may need to reach them');
delete from public.errand_cancel_cases where errand_id = '00000000-0000-4000-8000-000000011511';

insert into public.rider_credit_topups (rider_id, amount_centavos, gcash_reference)
values ('00000000-0000-4000-8000-0000000115b2', 10000, '1234567890123');
select is(public.account_delete('00000000-0000-4000-8000-0000000115b2'), 'topup_pending',
  'a rider with a top-up being checked is refused');
delete from public.rider_credit_topups where rider_id = '00000000-0000-4000-8000-0000000115b2';

-- A PayMongo checkout ended at Norte but not yet expired at PayMongo can still be paid, and payment_settle_topup
-- would credit it (a PayMongo session never expires on its own; the sweep expires it).
insert into public.rider_credit_topups (rider_id, amount_centavos, method, status, provider_reference_id, provider_payment_id)
values ('00000000-0000-4000-8000-0000000115b2', 10000, 'paymongo', 'expired', 'norte-topup-f115-test', 'cs_f115_test');
select is(public.account_delete('00000000-0000-4000-8000-0000000115b2'), 'topup_pending',
  'a rider whose PayMongo checkout is not closed at PayMongo yet is refused');
update public.rider_credit_topups set provider_closed_at = now()
where rider_id = '00000000-0000-4000-8000-0000000115b2';

-- Open fastest-rider offers to this rider are declined, so the customer's round moves on.
insert into public.job_offers (job_kind, job_id, rider_id, round, expires_at)
values ('errand', '00000000-0000-4000-8000-000000011511', '00000000-0000-4000-8000-0000000115b2', 1, now() + interval '1 minute');

insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason)
values ('00000000-0000-4000-8000-0000000115b2', 'adjustment', 5000, '00000000-0000-4000-8000-0000000115a1', 'test credit');
select is(public.account_delete('00000000-0000-4000-8000-0000000115b2'), 'credit_left', 'a rider with credit left is refused');
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason)
values ('00000000-0000-4000-8000-0000000115b2', 'adjustment', -7000, '00000000-0000-4000-8000-0000000115a1', 'test debt');
select is(public.account_delete('00000000-0000-4000-8000-0000000115b2'), 'credit_owed', 'a rider who owes credit is refused');
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason)
values ('00000000-0000-4000-8000-0000000115b2', 'adjustment', 2000, '00000000-0000-4000-8000-0000000115a1', 'zeroed by ops');
select is(public.account_delete('00000000-0000-4000-8000-0000000115b2'), 'deleted', 'once credit is zero the rider can delete');
select is((select status from public.job_offers where rider_id = '00000000-0000-4000-8000-0000000115b2'), 'declined',
  'their open offer is declined');
select is(public.account_delete('00000000-0000-4000-8000-0000000115c2'), 'deleted', 'once the case is settled the customer can delete');

-- 3. A customer who is also a rider is deleted -------------------------------------------------------------
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status)
values ('00000000-0000-4000-8000-0000000115c1', 1, 'approved');
insert into public.rider_unique_claims (kind, match_key, rider_id)
values ('identity', 'F115TEST0001', '00000000-0000-4000-8000-0000000115c1');

select is(public.account_delete('00000000-0000-4000-8000-0000000115c1'), 'deleted', 'the customer is deleted');
select results_eq(
  $$select display_name, phone, customer_status, deleted_at is not null from public.profiles
    where id = '00000000-0000-4000-8000-0000000115c1'$$,
  $$values ('Deleted account'::text, null::text, 'suspended'::text, true)$$,
  'the profile is anonymised and suspended, and stays as history');
select is((select count(*)::int from public.customer_addresses where user_id = '00000000-0000-4000-8000-0000000115c1'), 0,
  'saved places are deleted');
select is((select count(*)::int from public.push_tokens where profile_id = '00000000-0000-4000-8000-0000000115c1'), 0,
  'push tokens are deleted');
select is((select count(*)::int from public.customer_sukis
           where customer_id = '00000000-0000-4000-8000-0000000115c1' or rider_id = '00000000-0000-4000-8000-0000000115c1'), 0,
  'sukis are deleted');
select is((select status from public.customer_vouchers where id = '00000000-0000-4000-8000-000000011501'), 'void',
  'an unused voucher is voided');
select is((select kyc_status from public.rider_profiles where profile_id = '00000000-0000-4000-8000-0000000115c1'), 'suspended',
  'their rider side is suspended');
select is((select count(*)::int from public.rider_unique_claims where rider_id = '00000000-0000-4000-8000-0000000115c1'), 1,
  'their ID number stays claimed (ADR-018)');
select is((select event from public.rider_kyc_events where rider_id = '00000000-0000-4000-8000-0000000115c1'
           order by created_at desc limit 1), 'suspended', 'the rider history records it');
select is((select to_status from public.customer_status_events where customer_id = '00000000-0000-4000-8000-0000000115c1'
           order by created_at desc limit 1), 'suspended', 'the customer history records it');

select is(public.account_delete('00000000-0000-4000-8000-0000000115c1'), 'already_deleted', 'a second call is a no-op');

-- 4. The rider who had a location goes offline with no location or cash -----------------------------------
select is(public.account_delete('00000000-0000-4000-8000-0000000115b1'), 'deleted', 'the online rider is deleted');
select results_eq(
  $$select online, last_location is null, last_location_at is null, declared_cash_centavos from public.rider_presence
    where rider_id = '00000000-0000-4000-8000-0000000115b1'$$,
  $$values (false, true, true, 0::bigint)$$,
  'they are offline with no location and no declared cash');

-- 5. Deleted stays deleted ----------------------------------------------------------------------------------
select throws_ok($$update public.profiles set deleted_at = null where id = '00000000-0000-4000-8000-0000000115c1'$$,
  '42501', 'A deleted account cannot be restored.', 'deleted_at is never cleared');
select throws_ok($$select public.admin_set_customer_status('00000000-0000-4000-8000-0000000115a1',
  '00000000-0000-4000-8000-0000000115c1', 'active', 'Reinstating this customer in a test')$$,
  '42501', null, 'ops cannot reinstate a deleted customer');
select throws_ok($$select public.admin_set_rider_status('00000000-0000-4000-8000-0000000115a1',
  '00000000-0000-4000-8000-0000000115b1', 'resubmit', 'Sending this rider back in a test', null)$$,
  '42501', null, 'ops cannot reinstate a deleted rider');

-- 6. No new business with a deleted account (its access token may still be valid for up to an hour) -----------
select throws_ok($$insert into public.errands (zone_id, customer_id, kind, status, settlement_mode, description, dropoff_landmark)
  select z.id, '00000000-0000-4000-8000-0000000115c1', 'pabili', 'awaiting_rider', 'rider_fronts_cod', 'after deletion', 'Plaza'
  from public.service_zones as z where z.slug = 'bogo-city'$$,
  '42501', 'This account was deleted.', 'a deleted customer cannot place an order');
select throws_ok($$update public.errands set rider_id = '00000000-0000-4000-8000-0000000115b1'
  where id = '00000000-0000-4000-8000-000000011511'$$,
  '42501', 'This account was deleted.', 'a deleted rider cannot be set on an errand');
select throws_ok($$insert into public.rider_credit_topups (rider_id, amount_centavos, gcash_reference)
  values ('00000000-0000-4000-8000-0000000115b1', 10000, '1234567890999')$$,
  '42501', 'This account was deleted.', 'a deleted rider cannot start a top-up');
select throws_ok($$insert into public.customer_addresses (user_id, barangay, landmark)
  values ('00000000-0000-4000-8000-0000000115c1', 'Cogon', 'Near the plaza again')$$,
  '42501', 'This account was deleted.', 'a deleted customer cannot save a place');
select throws_ok($$insert into public.push_tokens (profile_id, token, platform)
  values ('00000000-0000-4000-8000-0000000115c1', 'ExponentPushToken[f115-again]', 'android')$$,
  '42501', 'This account was deleted.', 'a deleted account cannot register for pushes');
select throws_ok($$update public.profiles set display_name = 'Juan again' where id = '00000000-0000-4000-8000-0000000115c1'$$,
  '42501', null, 'a deleted account cannot be renamed');
select lives_ok($$insert into public.customer_addresses (user_id, barangay, landmark)
  values ('00000000-0000-4000-8000-0000000115a1', 'Cogon', 'Admin test place')$$,
  'an account that was not deleted still saves places');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000115a1","role":"authenticated"}', true);
select throws_ok($$update public.profiles set deleted_at = now() where id = '00000000-0000-4000-8000-0000000115a1'$$,
  '42501', null, 'a user cannot mark an account deleted directly');
reset role;

select * from finish();
rollback;
