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

select * from finish();
rollback;
