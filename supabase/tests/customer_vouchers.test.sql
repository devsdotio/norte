-- F9.1 customer vouchers (20260101090000…20260101120000, ADR-039): RLS, issuing, promo codes, budget,
-- reserve/spend/release, rider promo credit, expiry, ops functions. Run with: pnpm test:db
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

select vault.create_secret('test-pepper', 'voucher_phone_pepper')
where not exists (select 1 from vault.secrets where name = 'voucher_phone_pepper');

-- c1, c2, c3: customers · a1: admin
create function pg_temp.u(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000091' || p)::uuid
$$;
grant execute on function pg_temp.u(text) to public;
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at)
select pg_temp.u(x.k), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', x.phone, now()
from (values ('c1', '639990091001'), ('c2', '639990091002'), ('c3', '639990091003'), ('a1', '639990091009')) as x (k, phone);
update public.profiles set role = 'admin' where id = pg_temp.u('a1');
update public.profiles set display_name = 'Test Customer' where id in (pg_temp.u('c1'), pg_temp.u('c2'), pg_temp.u('c3'));

create function pg_temp.as_(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.as_(text) to public;

-- A voucher for c1, made directly (as the test owner) to check what clients can see and touch.
insert into public.reward_budget_months (month, limit_centavos) values (public.reward_month(), 100000)
on conflict (month) do update set limit_centavos = 100000, committed_centavos = 0, spent_centavos = 0;
insert into public.customer_vouchers (id, customer_id, kind, face_centavos, budget_month, expires_at)
values ('00000000-0000-4000-8000-000000009101', pg_temp.u('c1'), 'welcome', 2000, public.reward_month(), now() + interval '30 days');

-- ===========================================================================
-- Schema + RLS (20260101090000)
-- ===========================================================================
select is((select welcome_face_centavos from public.reward_rules as r
           join public.service_zones as z on z.id = r.zone_id where z.slug = 'bogo-city'
           order by r.created_at desc limit 1), 2000::bigint, 'bogo-city has the pilot reward rules');

set local role authenticated;
select pg_temp.as_('c1');
select is((select count(*)::int from public.customer_vouchers), 1, 'c1 sees own voucher');
select throws_ok($$insert into public.customer_vouchers (customer_id, kind, face_centavos, budget_month, expires_at)
  values (pg_temp.u('c1'), 'welcome', 99999, public.reward_month(), now() + interval '1 day')$$, '42501', null,
  'a customer cannot insert a voucher');
select throws_ok($$update public.customer_vouchers set face_centavos = 99999$$, '42501', null,
  'a customer cannot change a voucher');
select throws_ok($$delete from public.customer_vouchers$$, '42501', null, 'a customer cannot delete a voucher');
select throws_ok($$select * from public.promo_codes$$, '42501', null, 'promo codes are not readable by customers');
select throws_ok($$select * from public.voucher_identity_claims$$, '42501', null, 'identity claims are hidden');
select throws_ok($$select * from public.reward_budget_months$$, '42501', null, 'the budget is hidden');
select throws_ok($$insert into public.promo_code_uses (promo_code_id, customer_id, voucher_id)
  values (gen_random_uuid(), pg_temp.u('c1'), gen_random_uuid())$$, '42501', null, 'a customer cannot record a code use');
select pg_temp.as_('c2');
select is((select count(*)::int from public.customer_vouchers), 0, 'c2 does not see c1''s voucher');
reset role;

set local role anon;
select throws_ok($$select * from public.customer_vouchers$$, '42501', null, 'anon sees no vouchers');
reset role;

select throws_ok($$insert into public.customer_vouchers (customer_id, kind, face_centavos, budget_month, expires_at,
  status) values (pg_temp.u('c1'), 'welcome', 2000, public.reward_month(), now() + interval '1 day', 'spent')$$,
  '23514', null, 'a spent voucher must name its errand and amount');
select throws_ok($$insert into public.reward_campaigns (name, starts_at, ends_at, max_percent_off, created_by)
  values ('Too much', now(), now() + interval '1 day', 51, pg_temp.u('a1'))$$, '23514', null,
  'a campaign cannot go above 50% off');

select is(public.voucher_discount(5500, 2000, null), 2000::bigint, 'voucher_discount: flat');
select is(public.voucher_discount(1500, 2000, null), 600::bigint, 'voucher_discount: a non-holiday voucher is capped at 40% of the fee');
select is(public.voucher_discount(5501, 6000, 50::smallint), 2750::bigint, 'voucher_discount: percent rounds down');
select is(length(public.voucher_phone_hash(pg_temp.u('c1'))), 64, 'phone hash is sha-256 hex');
select isnt(public.voucher_phone_hash(pg_temp.u('c1')), public.voucher_phone_hash(pg_temp.u('c2')),
  'different phones, different hashes');

-- ===========================================================================
-- Issuing (20260101100000)
-- ===========================================================================
-- Fresh budget for this section.
update public.reward_budget_months set limit_centavos = 100000, committed_centavos = 0, spent_centavos = 0
where month = public.reward_month();

set local role authenticated;
select pg_temp.as_('c1');
select is(public.customer_claim_welcome(), 2, 'welcome: two vouchers on the first claim');
select is(public.customer_claim_welcome(), 0, 'welcome: a second claim gives nothing');
select is((select count(*)::int from public.customer_vouchers where kind = 'welcome'), 3,
  'welcome: c1 now holds the fixture voucher + 2 welcome vouchers');
reset role;
select is((select committed_centavos from public.reward_budget_months where month = public.reward_month()), 4000::bigint,
  'welcome: face value committed to the month');

-- c3's phone already claimed a welcome on another profile (account re-made with the same SIM).
insert into public.voucher_identity_claims (phone_hash, kind, customer_id)
values (public.voucher_phone_hash(pg_temp.u('c3')), 'welcome', pg_temp.u('c1'));
set local role authenticated;
select pg_temp.as_('c3');
select is(public.customer_claim_welcome(), 0, 'welcome: a phone that already claimed gets nothing on a new profile');
reset role;

-- Promo codes (made directly; admin_create_promo_code comes in the ops migration).
insert into public.promo_codes (id, code, face_centavos, max_uses, ends_at, voucher_days, created_by, new_customers_only)
values ('00000000-0000-4000-8000-000000009201', 'BOGOTEST', 1500, 1, now() + interval '7 days', 14, pg_temp.u('a1'), false),
       ('00000000-0000-4000-8000-000000009202', 'NEWBOGO2', 1500, 100, now() + interval '7 days', 14, pg_temp.u('a1'), true),
       ('00000000-0000-4000-8000-000000009203', 'OLDCODE2', 1500, 100, now() + interval '7 days', 14, pg_temp.u('a1'), false);
update public.promo_codes set disabled_at = now() where code = 'OLDCODE2';

set local role authenticated;
select pg_temp.as_('c1');
select is((select error from public.customer_apply_promo_code(' bogo-test ')), null,
  'promo: lowercase with spaces and a dash works');
select is((select error from public.customer_apply_promo_code('BOGOTEST')), 'You already used this code',
  'promo: once per customer');
select is((select error from public.customer_apply_promo_code('OLDCODE2')), 'This promo has ended', 'promo: disabled code');
select pg_temp.as_('c2');
select is((select error from public.customer_apply_promo_code('BOGOTEST')), 'This promo has ended',
  'promo: max_uses 1 is used up by the first customer');
reset role;
select is((select uses_count from public.promo_codes where code = 'BOGOTEST'), 1, 'promo: uses_count counted once');

-- new customers only: c1 has a delivered errand, c2 doesn't.
insert into public.errands (id, zone_id, customer_id, kind, status, settlement_mode, description, dropoff_landmark)
select '00000000-0000-4000-8000-000000009301', z.id, pg_temp.u('c1'), 'pabili', 'delivered', 'rider_fronts_cod',
  'voucher test errand', 'Plaza'
from public.service_zones as z where z.slug = 'bogo-city';
set local role authenticated;
select pg_temp.as_('c1');
select is((select error from public.customer_apply_promo_code('NEWBOGO2')), 'This promo is for new customers',
  'promo: new-customers-only code refused after a delivered errand');
select pg_temp.as_('c2');
select is((select error from public.customer_apply_promo_code('NEWBOGO2')), null, 'promo: a new customer can use it');

-- Guessing: 5 wrong codes in an hour, then refused even for a real code.
select pg_temp.as_('c3');
select is((select error from public.customer_apply_promo_code('NOPE' || n)), 'That code doesn''t work', 'wrong code ' || n)
from generate_series(1, 5) as n;
select is((select error from public.customer_apply_promo_code('NEWBOGO2')), 'Too many tries. Try again in an hour.',
  'promo: the 6th try in an hour is refused');
reset role;

-- Budget: limit leaves room for one more ₱20 only.
update public.reward_budget_months
set limit_centavos = committed_centavos + spent_centavos + 2500 where month = public.reward_month();
select isnt(public.voucher_issue(pg_temp.u('c2'), 'welcome', 2000, null, 30, null, null), null, 'budget: fits');
select is(public.voucher_issue(pg_temp.u('c2'), 'welcome', 2000, null, 30, null, null), null,
  'budget: the next one does not fit, nothing issued');

-- Counted delivery: one come back per source errand, however many times it is called.
update public.reward_budget_months set limit_centavos = 1000000 where month = public.reward_month();
update public.errands set reward_counted = true where id = '00000000-0000-4000-8000-000000009301';
select public.voucher_on_counted_delivery('00000000-0000-4000-8000-000000009301');
select public.voucher_on_counted_delivery('00000000-0000-4000-8000-000000009301');
select is((select count(*)::int from public.customer_vouchers
           where kind = 'come_back' and source_errand_id = '00000000-0000-4000-8000-000000009301'), 1,
  'come back: issued once per counted errand');
select is((select count(*)::int from public.customer_vouchers where kind = 'every_tenth' and customer_id = pg_temp.u('c1')), 0,
  'every 10th: not on the 1st counted errand');
insert into public.errands (id, zone_id, customer_id, kind, status, settlement_mode, description, dropoff_landmark,
  reward_counted)
select ('00000000-0000-4000-8000-0000000094' || lpad(n::text, 2, '0'))::uuid, z.id, pg_temp.u('c1'), 'pabili', 'delivered',
  'rider_fronts_cod', 'voucher test errand ' || n, 'Plaza', true
from public.service_zones as z, generate_series(2, 10) as n where z.slug = 'bogo-city';
select public.voucher_on_counted_delivery('00000000-0000-4000-8000-000000009410');
select is((select face_centavos from public.customer_vouchers where kind = 'every_tenth' and customer_id = pg_temp.u('c1')),
  6000::bigint, 'every 10th: free delivery up to ₱60 on the 10th counted errand');

-- ===========================================================================
-- Lifecycle (20260101110000): quote preview, reserve, release, spend, rider promo credit, counted
-- ===========================================================================
update public.payment_settings set new_customer_until_delivered = 0 where id;
-- F7.5: a fare equal to the one in force is refused; on a fresh database this one already is it, so that refusal is skipped.
do $fare$ begin
  perform public.admin_set_zone_fare(pg_temp.u('a1'), z.id,
    '{"pricing_model":"flat","base_fee_centavos":5500,"no_store_fee_centavos":5500}', 'voucher test fare',
    (select c.id from public.zone_fare_config as c where c.zone_id = z.id order by c.created_at desc, c.id desc limit 1),
    z.name)
  from public.service_zones as z where z.slug = 'bogo-city';
exception when sqlstate 'P0001' then
  if sqlerrm <> 'This is the same as the current fare.' then raise; end if;
end $fare$;
-- c4: a clean customer · d1: a rider
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at)
values (pg_temp.u('c4'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990091004', now()),
       (pg_temp.u('d1'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990091005', now());
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values (pg_temp.u('d1'), 2, 'approved');
select public.voucher_issue(pg_temp.u('c4'), 'welcome', 1000, null, 30, null, null);
select public.voucher_issue(pg_temp.u('c4'), 'welcome', 2000, null, 30, null, null);

set local role authenticated;
select pg_temp.as_('c4');
create temp table q1 as select * from public.quote_delivery('bogo-city', 'pabili', 124.0, 11.059, 124.0, 11.05, 10000);
create temp table q2 as select * from public.quote_delivery('bogo-city', 'pabili', 124.0, 11.059, 124.0, 11.05, 10000);
select is((select discount_centavos from q1), 2000::bigint, 'quote: previews the best voucher (₱20 over ₱10)');
select is((select v.face_centavos from public.customer_vouchers as v join q1 on q1.voucher_id = v.id), 2000::bigint,
  'quote: names that voucher');
create temp table e1 as select * from public.create_errand_v2((select id from q1), 'rider_fronts_cod', 10000, 'Plaza', 'voucher e1');
select is((select status from public.customer_vouchers where errand_id = (select id from e1)), 'reserved',
  'create: the quoted voucher is reserved on the errand');
select throws_like($$select public.create_errand_v2((select id from q2), 'rider_fronts_cod', 10000, 'Plaza', 'voucher e2')$$,
  'Your promo changed, please check the fee again', 'create: a second order cannot use the same voucher');
reset role;

-- Cancel → back to the customer.
update public.errands set status = 'cancelled' where id = (select id from e1);
select is((select status from public.customer_vouchers where id = (select voucher_id from q1)), 'issued',
  'cancel: the voucher is released');
select is((select errand_id from public.customer_vouchers where id = (select voucher_id from q1)), null::uuid,
  'cancel: no longer tied to the errand');

-- A new order, delivered through settle_errand_at_door.
set local role authenticated;
select pg_temp.as_('c4');
create temp table q3 as select * from public.quote_delivery('bogo-city', 'pabili', 124.0, 11.059, 124.0, 11.05, 10000);
create temp table e3 as select * from public.create_errand_v2((select id from q3), 'rider_fronts_cod', 10000, 'Plaza', 'voucher e3');
reset role;
update public.errands set rider_id = pg_temp.u('d1'), status = 'in_transit' where id = (select id from e3);
insert into public.job_proofs (job_kind, job_id, kind, rider_id, storage_path, mime_type)
values ('errand', (select id from e3), 'dropoff', pg_temp.u('d1'), (select id from e3) || '/d.jpg', 'image/jpeg');
insert into public.errand_receipts (errand_id, rider_id, storage_path, mime_type, goods_total_centavos)
values ((select id from e3), pg_temp.u('d1'), (select id from e3) || '/r.jpg', 'image/jpeg', 10000);
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, job_kind, job_id)
values (pg_temp.u('d1'), 'hold', -public.commission_for_delivery_fee(5500), 'errand', (select id from e3));
create temp table budget_before as select * from public.reward_budget_months where month = public.reward_month();

select throws_like($$select public.settle_errand_at_door((select id from e3), pg_temp.u('d1'),
  10000 + 5500 - 2000 + (select service_fee_centavos from e3) - 1, true)$$, 'cash collected is below the amount due',
  'settle: one centavo under the discounted total is refused');
select lives_ok($$select public.settle_errand_at_door((select id from e3), pg_temp.u('d1'),
  10000 + 5500 - 2000 + (select service_fee_centavos from e3), true)$$, 'settle: the discounted total is enough');
select is((select discount_centavos from public.errand_settlements where errand_id = (select id from e3)), 2000::bigint,
  'settle: the settlement records the discount');
select is((select status || ':' || applied_centavos from public.customer_vouchers where errand_id = (select id from e3)),
  'spent:2000', 'spend: voucher spent with the applied amount');
select is((select sum(amount_centavos) from public.rider_credit_ledger
           where entry = 'promo' and job_id = (select id from e3) and rider_id = pg_temp.u('d1')), 2000::numeric,
  'spend: Norte credits the rider the full discount');
select is((select -amount_centavos from public.rider_credit_ledger where entry = 'commission' and job_id = (select id from e3)),
  public.commission_for_delivery_fee(5500), 'commission: still on the full ₱55 fee');
select is((select spent_centavos - (select spent_centavos from budget_before) from public.reward_budget_months
           where month = public.reward_month()), 2000::bigint, 'budget: the applied amount moves to spent');
-- The same delivery also issued a ₱10 come back voucher, which commits its own face value.
select is((select (select committed_centavos from budget_before) - committed_centavos + 1000 from public.reward_budget_months
           where month = public.reward_month()), 2000::bigint, 'budget: the face value leaves committed');
select is((select reward_counted from public.errands where id = (select id from e3)), true,
  'counted: photo, goods ≥ ₱50, a different rider');
select is((select count(*)::int from public.customer_vouchers where kind = 'come_back' and source_errand_id = (select id from e3)),
  1, 'counted: earns a come back voucher');

-- Nothing undoes a spent voucher, and no second promo row is possible.
update public.errands set status = 'cancelled' where id = (select id from e3);
select is((select status from public.customer_vouchers where errand_id = (select id from e3)), 'spent',
  'a delivered errand moved to cancelled keeps its voucher spent');
select throws_ok($$insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, job_kind, job_id)
  values (pg_temp.u('d1'), 'promo', 2000, 'errand', (select id from e3))$$, '23505', null, 'promo credit is once per errand');

-- A person who is their own rider: not counted, no promo credit.
insert into public.errands (id, zone_id, customer_id, rider_id, kind, status, settlement_mode, description, dropoff_landmark)
select '00000000-0000-4000-8000-000000009501', z.id, pg_temp.u('d1'), pg_temp.u('d1'), 'pabili', 'in_transit',
  'rider_fronts_cod', 'self errand', 'Plaza'
from public.service_zones as z where z.slug = 'bogo-city';
insert into public.customer_vouchers (customer_id, kind, face_centavos, budget_month, expires_at, status, errand_id, reserved_at)
values (pg_temp.u('d1'), 'welcome', 2000, public.reward_month(), now() + interval '30 days', 'reserved',
  '00000000-0000-4000-8000-000000009501', now());
update public.errands set status = 'delivered' where id = '00000000-0000-4000-8000-000000009501';
select is((select reward_counted from public.errands where id = '00000000-0000-4000-8000-000000009501'), false,
  'self-delivery: not counted');
select is((select count(*)::int from public.rider_credit_ledger
           where entry = 'promo' and job_id = '00000000-0000-4000-8000-000000009501'), 0, 'self-delivery: no promo credit');

-- The rider of the errand reads the discount; anyone else gets 0.
set local role authenticated;
select pg_temp.as_('d1');
select is(public.rider_errand_discount((select id from e3)), 2000::bigint, 'rider sees the discount on their errand');
select pg_temp.as_('c2');
select is(public.rider_errand_discount((select id from e3)), 0::bigint, 'someone else sees 0');
reset role;

-- ===========================================================================
-- Expiry and ops (20260101120000)
-- ===========================================================================
-- An issued voucher past expiry, and a reserved one past expiry.
insert into public.customer_vouchers (id, customer_id, kind, face_centavos, budget_month, issued_at, expires_at)
values ('00000000-0000-4000-8000-000000009601', pg_temp.u('c2'), 'welcome', 2000, public.reward_month(),
  now() - interval '31 days', now() - interval '1 minute');
update public.reward_budget_months set committed_centavos = committed_centavos + 2000 where month = public.reward_month();
insert into public.errands (id, zone_id, customer_id, kind, status, settlement_mode, description, dropoff_landmark)
select '00000000-0000-4000-8000-000000009602', z.id, pg_temp.u('c2'), 'pabili', 'awaiting_rider', 'rider_fronts_cod',
  'expiry test', 'Plaza'
from public.service_zones as z where z.slug = 'bogo-city';
insert into public.customer_vouchers (id, customer_id, kind, face_centavos, budget_month, issued_at, expires_at, status,
  errand_id, reserved_at)
values ('00000000-0000-4000-8000-000000009603', pg_temp.u('c2'), 'welcome', 2000, public.reward_month(),
  now() - interval '31 days', now() - interval '1 minute', 'reserved', '00000000-0000-4000-8000-000000009602', now());
create temp table b5 as select * from public.reward_budget_months where month = public.reward_month();
select ok(public.expire_customer_vouchers() >= 1, 'expiry: the sweep expires something');
select is((select status from public.customer_vouchers where id = '00000000-0000-4000-8000-000000009601'), 'expired',
  'expiry: issued past expiry → expired');
select is((select status from public.customer_vouchers where id = '00000000-0000-4000-8000-000000009603'), 'reserved',
  'expiry: a reserved voucher is honoured, not expired');
select ok((select committed_centavos from public.reward_budget_months where month = public.reward_month())
          <= (select committed_centavos from b5) - 2000, 'expiry: its face value is released from the budget');

-- Ops functions refuse non-admins.
select throws_ok($$select public.admin_void_voucher(pg_temp.u('c1'), '00000000-0000-4000-8000-000000009101', 'not an admin')$$,
  '42501', null, 'void: non-admin refused');
select throws_ok($$select public.admin_set_reward_budget(pg_temp.u('c1'), current_date, 100)$$, '42501', null,
  'budget: non-admin refused');
select throws_ok($$select * from public.admin_search_vouchers(pg_temp.u('c1'), null, null, 10)$$, '42501', null,
  'search: non-admin refused');

-- Void: reason required, only unused vouchers, budget released.
select throws_like($$select public.admin_void_voucher(pg_temp.u('a1'), '00000000-0000-4000-8000-000000009101', 'no')$$,
  'Give a reason%', 'void: needs a reason');
select throws_like($$select public.admin_void_voucher(pg_temp.u('a1'), '00000000-0000-4000-8000-000000009603', 'duplicate account')$$,
  'Only an unused voucher%', 'void: a reserved voucher cannot be voided');
create temp table b6 as select * from public.reward_budget_months where month = public.reward_month();
select is((select status from public.admin_void_voucher(pg_temp.u('a1'), '00000000-0000-4000-8000-000000009101',
  'duplicate account')), 'void', 'void: an issued voucher is voided');
select is((select (select committed_centavos from b6) - committed_centavos from public.reward_budget_months
           where month = public.reward_month()), 2000::bigint, 'void: its face value is released');
select is((select voided_by from public.customer_vouchers where id = '00000000-0000-4000-8000-000000009101'), pg_temp.u('a1'),
  'void: records who did it');

-- Budget can't go below what's promised.
select throws_like($$select public.admin_set_reward_budget(pg_temp.u('a1'), current_date, 0)$$,
  'The budget cannot be below%', 'budget: not below committed + spent');

-- Search.
select ok((select count(*) from public.admin_search_vouchers(pg_temp.u('a1'), 'BOGOTEST', null, 50)) = 1,
  'search: by promo code');
select ok((select count(*) from public.admin_search_vouchers(pg_temp.u('a1'), '639990091004', null, 50)) >= 1,
  'search: by phone');
select ok((select bool_and(status = 'void') from public.admin_search_vouchers(pg_temp.u('a1'), null, 'void', 50)),
  'search: by status');

-- Campaigns and percent codes. Campaigns already on the DB (e.g. ops' real Pasko) move out of the way; rolled back.
update public.reward_campaigns set starts_at = '2000-01-01', ends_at = '2000-01-02';
select throws_like($$select public.admin_upsert_campaign(pg_temp.u('a1'), null, 'Pasko', now(), now() + interval '10 days', 60::smallint)$$,
  'A holiday campaign can give at most 50%', 'campaign: above 50% refused');
create temp table camp as
  select * from public.admin_upsert_campaign(pg_temp.u('a1'), null, 'Pasko', now() - interval '1 hour', now() + interval '10 days', 50::smallint);
select throws_like($$select public.admin_upsert_campaign(pg_temp.u('a1'), null, 'Overlap', now(), now() + interval '2 days', 20::smallint)$$,
  'Another campaign%', 'campaign: no overlapping dates');
select throws_like($$select public.admin_create_promo_code(pg_temp.u('a1'), 6000, 10, false, now(), now() + interval '5 days', 7::smallint, null, 30::smallint)$$,
  'A percent-off code needs a holiday campaign.', 'percent code: needs a campaign');
create temp table pcode as select * from public.admin_create_promo_code(pg_temp.u('a1'), 6000, 10, false, now(),
  now() + interval '5 days', 7::smallint, (select id from camp), 50::smallint);
grant select on pcode to public;
select ok((select code ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$' from pcode), 'code: 8 characters, no look-alikes');
set local role authenticated;
select pg_temp.as_('c4');
select is((select percent_off from public.customer_apply_promo_code((select code from pcode))), 50::smallint,
  'percent code: a customer gets a 50% voucher during the campaign');
reset role;
-- RLS review fix: lowering a campaign's ceiling below a live code's percent is refused.
select throws_like($$select public.admin_upsert_campaign(pg_temp.u('a1'), (select id from camp), 'Pasko',
  now() - interval '1 hour', now() + interval '10 days', 20::smallint)$$,
  'Codes in this campaign give more than 20%', 'campaign: cannot drop below a live code''s percent');
update public.reward_campaigns set starts_at = now() - interval '20 days', ends_at = now() - interval '1 second'
where id = (select id from camp);
set local role authenticated;
select pg_temp.as_('c2');
select is((select error from public.customer_apply_promo_code((select code from pcode))), 'This promo has ended',
  'percent code: refused after the campaign ends');
reset role;
select is((select disabled_at is not null from public.admin_disable_promo_code(pg_temp.u('a1'), (select id from pcode))), true,
  'disable: a code can be turned off');
select ok(jsonb_typeof(public.admin_reward_report(pg_temp.u('a1'), current_date) -> 'shared_dropoffs') = 'array',
  'report: returns the abuse signals');

-- RLS review fixes ----------------------------------------------------------
-- One account, a new phone number: still one welcome per account.
update auth.users set phone = '639990091077' where id = pg_temp.u('c1');
set local role authenticated;
select pg_temp.as_('c1');
select is(public.customer_claim_welcome(), 0, 'welcome: an account that claimed once gets nothing after a phone change');
reset role;
-- Two deliveries for one customer at once must not both see "10th": the counted check is serialised per customer.
select ok(pg_get_functiondef('public.errands_voucher_lifecycle'::regproc) like '%pg_advisory_xact_lock%reward_count:%',
  'counted check takes a per-customer lock (every-10th and pair-limit race)');

-- ===========================================================================
-- Hardening (20260102090000, final audit 2026-12-21)
-- ===========================================================================
update public.reward_budget_months set limit_centavos = committed_centavos + spent_centavos + 1000000
where month = public.reward_month();

-- Customers can't read ops' void notes.
set local role authenticated;
select pg_temp.as_('c1');
select throws_ok($$select void_reason from public.customer_vouchers$$, '42501', null, 'void_reason is hidden from customers');
select lives_ok($$select id, kind, status, face_centavos, percent_off, applied_centavos, expires_at, errand_id
  from public.customer_vouchers$$, 'the app''s columns are still readable');
reset role;

-- New-customer codes: once per account, even after a phone change (c2 used NEWBOGO2 above).
insert into public.promo_codes (code, face_centavos, max_uses, ends_at, voucher_days, created_by, new_customers_only)
values ('NEWBOGO3', 1500, 100, now() + interval '7 days', 14, pg_temp.u('a1'), true);
update auth.users set phone = '639990091088' where id = pg_temp.u('c2');
set local role authenticated;
select pg_temp.as_('c2');
select is((select error from public.customer_apply_promo_code('NEWBOGO3')), 'This promo is for new customers',
  'new-customer code: one per account even with a new phone');
reset role;

-- Holiday voucher ends with its campaign.
create temp table camp2 as select * from public.admin_upsert_campaign(pg_temp.u('a1'), null, 'Bagong Taon',
  now() + interval '30 days', now() + interval '32 days', 50::smallint);
update public.reward_campaigns set starts_at = now() - interval '1 hour', ends_at = now() + interval '3 days'
where id = (select id from camp2);
create temp table pcode2 as select * from public.admin_create_promo_code(pg_temp.u('a1'), 6000, 10, false, now(),
  now() + interval '2 days', 30::smallint, (select id from camp2), 50::smallint);
grant select on pcode2 to public;
set local role authenticated;
select pg_temp.as_('c1');
select is((select error from public.customer_apply_promo_code((select code from pcode2))), null, 'holiday code applied');
reset role;
select ok((select max(v.expires_at) from public.customer_vouchers as v
           where v.source_promo_code_id = (select id from pcode2)) <= (select ends_at from public.reward_campaigns
           where id = (select id from camp2)), 'holiday voucher expires with its campaign, not 30 days later');

-- Codes must end in the future.
select throws_like($$select public.admin_create_promo_code(pg_temp.u('a1'), 1000, 10, false, now() - interval '2 days',
  now() - interval '1 day', 7::smallint)$$, 'The code must end in the future.', 'code: an end date in the past is refused');

-- Budget changes record who made them.
select public.admin_set_reward_budget(pg_temp.u('a1'), current_date,
  (select committed_centavos + spent_centavos + 500000 from public.reward_budget_months where month = public.reward_month()));
select is((select updated_by from public.reward_budget_months where month = public.reward_month()), pg_temp.u('a1'),
  'budget: records the admin who set it');

-- Welcome is all-or-nothing: room for one ₱20 voucher but the welcome is two.
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at)
values (pg_temp.u('c5'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990091006', now());
update public.profiles set display_name = 'Late Customer' where id = pg_temp.u('c5');
update public.reward_budget_months set limit_centavos = committed_centavos + spent_centavos + 3000
where month = public.reward_month();
set local role authenticated;
select pg_temp.as_('c5');
select is(public.customer_claim_welcome(), 0, 'welcome: not enough budget for both → none, not one');
reset role;
select is((select count(*)::int from public.customer_vouchers where customer_id = pg_temp.u('c5')), 0,
  'welcome: no half welcome issued');
select is((select count(*)::int from public.voucher_identity_claims where customer_id = pg_temp.u('c5')), 0,
  'welcome: claim kept free for later');

-- Promo tries per hour come from the rules.
update public.reward_budget_months set limit_centavos = committed_centavos + spent_centavos + 1000000
where month = public.reward_month();
select public.admin_set_reward_rules(pg_temp.u('a1'), (select id from public.service_zones where slug = 'bogo-city'),
  '{"promo_tries_per_hour": 2, "rider_daily_counted_limit": 1}');
set local role authenticated;
select pg_temp.as_('c5');
select is((select error from public.customer_apply_promo_code('WRONG' || n)), 'That code doesn''t work', 'c5 wrong ' || n)
from generate_series(1, 2) as n;
select is((select error from public.customer_apply_promo_code('BOGOTEST')), 'Too many tries. Try again in an hour.',
  'tries: the ops-set limit (2) applies');
reset role;

-- Per-rider daily cap (rider_daily_counted_limit = 1): d1 already has a counted delivery today (e3).
insert into public.errands (id, zone_id, customer_id, rider_id, kind, status, settlement_mode, description,
  dropoff_landmark, estimated_goods_centavos)
select '00000000-0000-4000-8000-000000009701', z.id, pg_temp.u('c5'), pg_temp.u('d1'), 'pabili', 'in_transit',
  'rider_fronts_cod', 'cap test', 'Plaza', 10000
from public.service_zones as z where z.slug = 'bogo-city';
insert into public.job_proofs (job_kind, job_id, kind, rider_id, storage_path, mime_type)
values ('errand', '00000000-0000-4000-8000-000000009701', 'dropoff', pg_temp.u('d1'),
  '00000000-0000-4000-8000-000000009701/d.jpg', 'image/jpeg');
update public.errands set status = 'delivered' where id = '00000000-0000-4000-8000-000000009701';
select is((select reward_counted from public.errands where id = '00000000-0000-4000-8000-000000009701'), false,
  'rider cap: a second customer the same day does not count once the rider is at the cap');

-- Expiry locks months in order; the report has the new signals.
select ok(pg_get_functiondef('public.expire_customer_vouchers'::regproc) like '%order by b.month%for update%',
  'expiry locks budget months in order');
select ok(jsonb_typeof(public.admin_reward_report(pg_temp.u('a1'), current_date) -> 'stale_reservations') = 'array'
  and jsonb_typeof(public.admin_reward_report(pg_temp.u('a1'), current_date) -> 'riders_at_cap') = 'array',
  'report: stuck reservations and riders at the cap');

-- ===========================================================================
-- Audit fixes (20260103090000)
-- ===========================================================================
-- c6: a customer with a delivered order · c7: a new customer
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at)
values (pg_temp.u('c6'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990091016', now()),
       (pg_temp.u('c7'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990091017', now());
update public.profiles set display_name = 'Audit Customer' where id in (pg_temp.u('c6'), pg_temp.u('c7'));
insert into public.errands (zone_id, customer_id, kind, status, settlement_mode, description, dropoff_landmark)
select z.id, pg_temp.u('c6'), 'pabili', 'delivered', 'rider_fronts_cod', 'an old order', 'Plaza'
from public.service_zones as z where z.slug = 'bogo-city';
set local role authenticated;
select pg_temp.as_('c6');
select is(public.customer_claim_welcome(), 0, 'welcome: not for a customer who already has a delivered order');
select pg_temp.as_('c7');
select is(public.customer_claim_welcome(), 2, 'welcome: a new customer still gets both');
reset role;

-- An early code: 3 tries (the limit is 2 here) and it still works once the campaign starts.
insert into public.reward_campaigns (id, name, starts_at, ends_at, max_percent_off, created_by)
values ('00000000-0000-4000-8000-000000009801', 'Early', now() + interval '200 days', now() + interval '210 days', 50, pg_temp.u('a1'));
insert into public.promo_codes (code, campaign_id, face_centavos, percent_off, max_uses, ends_at, voucher_days, created_by)
values ('EARLYBGO', '00000000-0000-4000-8000-000000009801', 6000, 50, 10, now() + interval '210 days', 7, pg_temp.u('a1'));
insert into public.promo_codes (code, face_centavos, max_uses, starts_at, ends_at, voucher_days, created_by)
values ('LATERBGO', 1000, 10, now() + interval '1 day', now() + interval '2 days', 7, pg_temp.u('a1'));
set local role authenticated;
select pg_temp.as_('c7');
select is((select error from public.customer_apply_promo_code('EARLYBGO')),
  'This promo hasn''t started yet. Try again when it does.', 'early code: says so, try ' || n) from generate_series(1, 3) as n;
select is((select error from public.customer_apply_promo_code('LATERBGO')),
  'This promo hasn''t started yet. Try again when it does.', 'early code: also when the code itself starts later');
reset role;
update public.reward_campaigns set starts_at = now() - interval '1 minute', ends_at = now() + interval '2 hours'
where id = '00000000-0000-4000-8000-000000009801';
set local role authenticated;
select is((select error from public.customer_apply_promo_code('EARLYBGO')), null,
  'early code: works when the campaign starts; early tries did not lock it');
reset role;

-- Cancel gives a voucher back only while it is still valid (developer, 2026-12-23).
create function pg_temp.hold(p_voucher uuid, p_errand uuid, p_left interval) returns void language sql as $$
  insert into public.errands (id, zone_id, customer_id, kind, status, settlement_mode, description, dropoff_landmark)
  select p_errand, z.id, pg_temp.u('c7'), 'pabili', 'awaiting_rider', 'rider_fronts_cod', 'hold test', 'Plaza'
  from public.service_zones as z where z.slug = 'bogo-city';
  update public.customer_vouchers set status = 'reserved', errand_id = p_errand, reserved_at = now(),
    issued_at = now() - interval '40 days', expires_at = now() + p_left where id = p_voucher;
$$;
create temp table v7 as select id from public.customer_vouchers
where customer_id = pg_temp.u('c7') and kind = 'welcome' order by id limit 1;
select pg_temp.hold((select id from v7), '00000000-0000-4000-8000-000000009802', interval '1 hour');

-- A rider with an open offer sees the voucher before accepting; without one, nothing.
set local role authenticated;
select pg_temp.as_('d1');
select is(public.rider_errand_discount('00000000-0000-4000-8000-000000009802'), 0::bigint, 'offer: no offer, no discount shown');
reset role;
update public.errands set delivery_fee_centavos = 5500 where id = '00000000-0000-4000-8000-000000009802';
insert into public.job_offers (job_kind, job_id, rider_id, round, status, expires_at)
values ('errand', '00000000-0000-4000-8000-000000009802', pg_temp.u('d1'), 1, 'open', now() + interval '1 minute');
set local role authenticated;
select is(public.rider_errand_discount('00000000-0000-4000-8000-000000009802'), 2000::bigint, 'offer: the offered rider sees the voucher');
reset role;
update public.job_offers set status = 'declined' where job_id = '00000000-0000-4000-8000-000000009802';
set local role authenticated;
select is(public.rider_errand_discount('00000000-0000-4000-8000-000000009802'), 0::bigint, 'offer: hidden again once it is closed');
reset role;

update public.errands set status = 'cancelled' where id = '00000000-0000-4000-8000-000000009802';
select is((select status || ':' || (expires_at = now() + interval '1 hour') from public.customer_vouchers
           where id = (select id from v7)), 'issued:true', 'cancel: a voucher still valid comes back, with the same end');
select pg_temp.hold((select id from v7), '00000000-0000-4000-8000-000000009803', interval '-1 hour');
update public.errands set status = 'cancelled' where id = '00000000-0000-4000-8000-000000009803';
select public.expire_customer_vouchers();
select is((select status from public.customer_vouchers where id = (select id from v7)), 'expired',
  'cancel: a voucher that ran out during the order is not given back');

select * from finish();
rollback;
