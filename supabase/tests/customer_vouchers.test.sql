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
select is(public.voucher_discount(1500, 2000, null), 1500::bigint, 'voucher_discount: never above the fee');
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

select * from finish();
rollback;
