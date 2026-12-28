-- F7.9 admin finance (20260110090000, ADR-063): expense records, voiding, and one row of numbers per Manila month.
-- Fixtures sit in 2024, before the app existed, so real rows can't change the results. Run with: pnpm test:db
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

-- c1, c2: customers · r1: rider · a1: admin
create function pg_temp.u(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000078' || p)::uuid
$$;
grant execute on function pg_temp.u(text) to public;
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at)
select pg_temp.u(x.k), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', x.phone, now()
from (values ('c1', '639990078001'), ('c2', '639990078002'), ('b1', '639990078003'), ('a1', '639990078009')) as x (k, phone);
update public.profiles set role = 'admin' where id = pg_temp.u('a1');

-- ===========================================================================
-- Who can touch it
-- ===========================================================================
set local role authenticated;
select throws_ok($$select * from public.business_expenses$$, '42501', null, 'a signed-in user cannot read expenses');
select throws_ok($$select public.admin_add_expense(pg_temp.u('a1'), '2024-01-05', 100, 'sms', 'Semaphore', null)$$,
  '42501', null, 'a signed-in user cannot add one');
reset role;
set local role anon;
select throws_ok($$select * from public.business_expenses$$, '42501', null, 'anon cannot read expenses');
reset role;

set local role service_role;
select throws_ok($$insert into public.business_expenses (spent_on, amount_centavos, category, payee, created_by)
  values ('2024-01-05', 100, 'sms', 'Semaphore', pg_temp.u('a1'))$$, '42501', null, 'service_role cannot insert directly');
select throws_ok($$update public.business_expenses set amount_centavos = 1$$, '42501', null, 'service_role cannot update directly');
select throws_ok($$delete from public.business_expenses$$, '42501', null, 'service_role cannot delete');

select throws_ok($$select public.admin_add_expense(pg_temp.u('c1'), '2024-01-05', 100, 'sms', 'Semaphore', null)$$,
  '42501', null, 'adding needs an admin');
select throws_ok($$select public.admin_void_expense(pg_temp.u('c1'), gen_random_uuid(), 'entered by mistake')$$,
  '42501', null, 'voiding needs an admin');
select throws_ok($$select * from public.admin_finance_months(pg_temp.u('c1'), '2024-01-01')$$,
  '42501', null, 'reading the months needs an admin');

-- ===========================================================================
-- Adding
-- ===========================================================================
create temp table made as
  select public.admin_add_expense(pg_temp.u('a1'), '2024-01-05', 10000, 'sms', '  Semaphore ', '   ') as id;
select results_eq(
  $$select e.payee, e.note, e.created_by, e.voided_at from public.business_expenses as e join made using (id)$$,
  $$values ('Semaphore', null::text, pg_temp.u('a1'), null::timestamptz)$$,
  'text is trimmed, a blank note is null, and the admin is recorded');

select throws_ok(format('select public.admin_add_expense(pg_temp.u(''a1''), %L, %s, %L, %L, %L)',
    x.spent_on, x.amount, x.category, x.payee, x.note), '22023', null, 'refused: ' || x.why)
from (values
  ('2024-01-05'::date, 0::bigint, 'sms', 'Semaphore', null::text, 'amount 0'),
  ('2024-01-05', 100000001, 'sms', 'Semaphore', null, 'amount over ₱1,000,000'),
  ((now() at time zone 'Asia/Manila')::date + 1, 100, 'sms', 'Semaphore', null, 'tomorrow'),
  ('2019-12-31', 100, 'sms', 'Semaphore', null, 'before 2020'),
  ('2024-01-05', 100, 'rent', 'Semaphore', null, 'unknown category'),
  ('2024-01-05', 100, 'sms', '   ', null, 'blank payee'),
  ('2024-01-05', 100, 'sms', repeat('x', 121), null, '121-character payee'),
  ('2024-01-05', 100, 'sms', 'Semaphore', repeat('x', 501), '501-character note')
) as x (spent_on, amount, category, payee, note, why);
select lives_ok($$select public.admin_add_expense(pg_temp.u('a1'), (now() at time zone 'Asia/Manila')::date, 1, 'other', 'Today', null)$$,
  'today in Manila is accepted');

-- ===========================================================================
-- Voiding
-- ===========================================================================
create temp table wrong as
  select public.admin_add_expense(pg_temp.u('a1'), '2024-01-06', 99999, 'sms', 'Typo', null) as id;
select throws_ok($$select public.admin_void_expense(pg_temp.u('a1'), (select id from wrong), '123456789')$$,
  '22023', null, 'a 9-character reason is refused');
select throws_ok($$select public.admin_void_expense(pg_temp.u('a1'), gen_random_uuid(), 'entered by mistake')$$,
  '22023', 'Expense not found.', 'an unknown expense is refused');
select lives_ok($$select public.admin_void_expense(pg_temp.u('a1'), (select id from wrong), ' entered by mistake ')$$,
  'an admin voids it with a reason');
select results_eq(
  $$select e.void_reason, e.voided_by, e.voided_at is not null from public.business_expenses as e join wrong using (id)$$,
  $$values ('entered by mistake', pg_temp.u('a1'), true)$$, 'the void is recorded');
select throws_ok($$select public.admin_void_expense(pg_temp.u('a1'), (select id from wrong), 'entered by mistake')$$,
  '22023', 'This expense was already voided.', 'it cannot be voided twice');
select public.admin_add_expense(pg_temp.u('a1'), '2024-01-31', 5000, 'sms', 'Semaphore', 'second top-up');
reset role;

-- ===========================================================================
-- The months
-- ===========================================================================
create temp table held_before as
  select month, rider_credit_held_centavos as held from public.admin_finance_months(pg_temp.u('a1'), '2024-03-01', 3);
grant select on held_before to service_role;

insert into public.errands (id, zone_id, customer_id, kind, status, settlement_mode, description, dropoff_landmark)
select pg_temp.u(x.k), z.id, pg_temp.u(x.c), 'pabili', 'delivered', 'rider_fronts_cod', 'finance test errand', 'Plaza'
from public.service_zones as z, (values ('e1', 'c1'), ('e2', 'c1'), ('e3', 'c1'), ('e4', 'c2')) as x (k, c)
where z.slug = 'bogo-city';
insert into public.errand_settlements
  (errand_id, rider_id, customer_id, delivery_fee_centavos, commission_centavos, cash_collected_centavos, created_at)
select pg_temp.u(x.k), pg_temp.u('b1'), pg_temp.u(x.c), 5500, 660, 5500, x.at
from (values
  ('e1', 'c1', '2024-01-10 04:00:00+00'::timestamptz),
  ('e2', 'c1', '2024-01-31 15:30:00+00'),  -- 11:30 PM January 31 in Manila
  ('e3', 'c1', '2024-01-31 16:30:00+00'),  -- 12:30 AM February 1 in Manila
  ('e4', 'c2', '2024-02-10 04:00:00+00')
) as x (k, c, at);

insert into public.rider_credit_topups
  (id, rider_id, amount_centavos, method, gcash_reference, status, provider_reference_id, paid_at, paid_amount_centavos,
   paid_currency, fee_centavos, reviewed_by, reviewed_at)
values
  (pg_temp.u('d1'), pg_temp.u('b1'), 10000, 'paymongo', null, 'approved', 'norte-f78-1', '2024-02-05 04:00:00+00', 10000, 'PHP', 230, null, '2024-02-05 04:00:00+00'),
  (pg_temp.u('d2'), pg_temp.u('b1'), 10000, 'paymongo', null, 'approved', 'norte-f78-2', '2024-02-06 04:00:00+00', 10000, 'PHP', null, null, '2024-02-06 04:00:00+00'),
  (pg_temp.u('d3'), pg_temp.u('b1'), 10000, 'gcash_manual', '7800000000001', 'approved', null, null, null, null, null, pg_temp.u('a1'), '2024-02-07 04:00:00+00');

insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, job_kind, job_id, topup_id, actor_id, reason, created_at)
values
  (pg_temp.u('b1'), 'topup', 10000, null, null, pg_temp.u('d1'), null, null, '2024-02-05 04:00:00+00'),
  (pg_temp.u('b1'), 'hold', -660, 'errand', pg_temp.u('e4'), null, null, null, '2024-02-10 03:00:00+00'),
  (pg_temp.u('b1'), 'release', 660, 'errand', pg_temp.u('e4'), null, null, null, '2024-02-10 04:00:00+00'),
  (pg_temp.u('b1'), 'commission', -660, 'errand', pg_temp.u('e4'), null, null, null, '2024-02-10 04:00:00+00'),
  (pg_temp.u('b1'), 'promo', 2000, 'errand', pg_temp.u('e4'), null, null, null, '2024-02-10 04:00:00+00'),
  (pg_temp.u('b1'), 'adjustment', -500, null, null, null, pg_temp.u('a1'), 'test correction', '2024-02-11 04:00:00+00'),
  -- A job still open: held, not spent.
  (pg_temp.u('b1'), 'hold', -660, 'errand', pg_temp.u('e3'), null, null, null, '2024-03-02 04:00:00+00');

set local role service_role;
create temp table fin as select * from public.admin_finance_months(pg_temp.u('a1'), '2024-03-15', 6);
select results_eq($$select month from fin order by month$$,
  $$values ('2023-10-01'::date), ('2023-11-01'), ('2023-12-01'), ('2024-01-01'), ('2024-02-01'), ('2024-03-01')$$,
  'six months come back, ending at the month asked for');
select results_eq(
  $$select commission_centavos, voucher_centavos, provider_fee_centavos, provider_fees_missing, adjustment_centavos,
      expenses, delivered, active_customers, new_customers, active_riders from fin where month = '2023-12-01'$$,
  $$values (0::bigint, 0::bigint, 0::bigint, 0, 0::bigint, '{}'::jsonb, 0, 0, 0, 0)$$, 'an empty month is all zeros');
select results_eq($$select delivered, active_customers, new_customers, active_riders from fin where month = '2024-01-01'$$,
  $$values (2, 1, 1, 1)$$, 'January (Manila): two errands, one customer, new');
select results_eq($$select delivered, active_customers, new_customers, active_riders from fin where month = '2024-02-01'$$,
  $$values (2, 2, 1, 1)$$, 'February (Manila): c1 is back, only c2 is new');
select is((select new_customers from public.admin_finance_months(pg_temp.u('a1'), '2024-02-01', 1)), 1,
  'a returning customer is not new when only their second month is read');
select results_eq(
  $$select commission_centavos, voucher_centavos, adjustment_centavos from fin where month = '2024-02-01'$$,
  $$values (660::bigint, 2000::bigint, -500::bigint)$$, 'commission, vouchers and corrections come from the ledger');
select results_eq($$select provider_fee_centavos, provider_fees_missing from fin where month = '2024-02-01'$$,
  $$values (230::bigint, 1)$$, 'PayMongo fees are added up, a missing one is counted, manual top-ups are ignored');
select is((select expenses from fin where month = '2024-01-01'), '{"sms": 15000}'::jsonb,
  'expenses are added up per category without the voided one');
select results_eq(
  $$select f.month, f.rider_credit_held_centavos - b.held from fin as f join held_before as b using (month) order by 1$$,
  $$values ('2024-01-01'::date, 0::bigint), ('2024-02-01', 10840), ('2024-03-01', 10840)$$,
  'credit held: top-up + promo + correction - commission; holds and releases change nothing');
select throws_ok($$select * from public.admin_finance_months(pg_temp.u('a1'), '2024-03-01', 0)$$, '22023', null, '0 months is refused');
select throws_ok($$select * from public.admin_finance_months(pg_temp.u('a1'), '2024-03-01', 25)$$, '22023', null, '25 months is refused');
reset role;

select * from finish();
rollback;
