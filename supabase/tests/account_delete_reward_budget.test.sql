-- F9.1 / F1.15 — deleting an account gives the unused vouchers' value back to the month's reward budget
-- (20260117090000). Run with: pnpm test:db  (or pnpm test:db:hosted, rolled back)
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

-- d1: customer who deletes · d2: another customer who keeps their account
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at) values
  ('00000000-0000-4000-8000-0000000117d1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990011701', now()),
  ('00000000-0000-4000-8000-0000000117d2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990011702', now());

-- This month and last month (a voucher keeps the month whose budget it was issued from).
insert into public.reward_budget_months (month, limit_centavos) values
  (public.reward_month(), 100000),
  ((public.reward_month() - interval '1 month')::date, 100000)
on conflict (month) do nothing;

-- Vouchers, each counted against its month the way voucher_issue does (committed = open face value).
insert into public.customer_vouchers (id, customer_id, kind, face_centavos, budget_month, expires_at) values
  ('00000000-0000-4000-8000-000000011701', '00000000-0000-4000-8000-0000000117d1', 'welcome', 2000,
    public.reward_month(), now() + interval '30 days'),
  ('00000000-0000-4000-8000-000000011702', '00000000-0000-4000-8000-0000000117d1', 'welcome', 2000,
    public.reward_month(), now() + interval '30 days'),
  ('00000000-0000-4000-8000-000000011703', '00000000-0000-4000-8000-0000000117d1', 'come_back', 1500,
    (public.reward_month() - interval '1 month')::date, now() + interval '5 days'),
  ('00000000-0000-4000-8000-000000011704', '00000000-0000-4000-8000-0000000117d2', 'welcome', 2000,
    public.reward_month(), now() + interval '30 days');
update public.reward_budget_months set committed_centavos = committed_centavos + 6000
where month = public.reward_month();
update public.reward_budget_months set committed_centavos = committed_centavos + 1500
where month = (public.reward_month() - interval '1 month')::date;

create temp table budget_before as
select month, committed_centavos, spent_centavos from public.reward_budget_months
where month in (public.reward_month(), (public.reward_month() - interval '1 month')::date);

select is(public.account_delete('00000000-0000-4000-8000-0000000117d1'), 'deleted', 'the customer deletes their account');

select is((select count(*)::int from public.customer_vouchers
           where customer_id = '00000000-0000-4000-8000-0000000117d1' and status = 'void'), 3,
  'their three unused vouchers are voided');

select is(
  (select b.committed_centavos from public.reward_budget_months as b where b.month = public.reward_month()),
  (select bb.committed_centavos - 4000 from budget_before as bb where bb.month = public.reward_month()),
  'this month''s committed budget drops by the two vouchers issued from it');

select is(
  (select b.committed_centavos from public.reward_budget_months as b
   where b.month = (public.reward_month() - interval '1 month')::date),
  (select bb.committed_centavos - 1500 from budget_before as bb
   where bb.month = (public.reward_month() - interval '1 month')::date),
  'last month''s committed budget drops by the voucher issued from it');

select is(
  (select sum(b.spent_centavos) from public.reward_budget_months as b
   where b.month in (public.reward_month(), (public.reward_month() - interval '1 month')::date)),
  (select sum(bb.spent_centavos) from budget_before as bb),
  'spent budget is unchanged');

select is((select status from public.customer_vouchers where id = '00000000-0000-4000-8000-000000011704'), 'issued',
  'another customer''s voucher is untouched');

select ok(not exists (
    select 1 from public.reward_budget_months as b
    where b.month in (public.reward_month(), (public.reward_month() - interval '1 month')::date)
      and b.committed_centavos <> coalesce((select sum(v.face_centavos) from public.customer_vouchers as v
                                            where v.budget_month = b.month and v.status in ('issued', 'reserved')), 0)
  ), 'both months'' committed budget equals its open vouchers'' face value');

-- A second call changes nothing.
select is(public.account_delete('00000000-0000-4000-8000-0000000117d1'), 'already_deleted', 'a second delete is refused');
select is(
  (select b.committed_centavos from public.reward_budget_months as b where b.month = public.reward_month()),
  (select bb.committed_centavos - 4000 from budget_before as bb where bb.month = public.reward_month()),
  'and releases nothing twice');

select * from finish();
rollback;
