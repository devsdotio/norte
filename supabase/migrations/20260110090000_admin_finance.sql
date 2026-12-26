-- F7.9 — Admin finance: monthly income, expenses, net and growth (ADR-063).
--
-- A management view, not accounting books. Income is the commission riders were actually charged
-- (rider_credit_ledger); voucher cost and Xendit fees come from records that already exist; every other
-- expense is typed in by an admin (business_expenses). Expenses are voided with a reason, never edited or deleted.
-- Months are Asia/Manila calendar months. What each number means: docs/PAYMENTS.md → Platform revenue.
--
-- Tests: supabase/tests/admin_finance.test.sql.

-- The indexes below lock the money tables for a moment; give up rather than make riders wait.
set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. Expenses typed in by admins
-- ---------------------------------------------------------------------------
create table public.business_expenses (
  id uuid primary key default gen_random_uuid(),
  spent_on date not null check (spent_on >= date '2020-01-01'),
  amount_centavos bigint not null check (amount_centavos between 1 and 100000000),
  -- Same keys as EXPENSE_CATEGORIES in packages/shared/src/domain/finance.ts.
  category text not null check (category in ('hosting', 'sms', 'maps', 'marketing', 'salaries', 'permits', 'other')),
  payee text not null check (payee = btrim(payee) and char_length(payee) between 1 and 120),
  note text check (note = btrim(note) and char_length(note) between 1 and 500),
  created_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid references public.profiles (id) on delete restrict,
  void_reason text check (char_length(void_reason) between 10 and 500),
  constraint business_expenses_void_shape check (num_nulls(voided_at, voided_by, void_reason) in (0, 3))
);

create index business_expenses_spent_on_idx on public.business_expenses (spent_on);

-- No policies: apps never read this table. The admin site reads it with the service role; only the functions below write.
alter table public.business_expenses enable row level security;
revoke all on table public.business_expenses from public, anon, authenticated, service_role;
grant select on table public.business_expenses to service_role;

-- ---------------------------------------------------------------------------
-- 2. Indexes for the monthly read
-- ---------------------------------------------------------------------------
create index errand_settlements_created_idx on public.errand_settlements (created_at);
create index errand_settlements_customer_created_idx on public.errand_settlements (customer_id, created_at);
create index rider_credit_ledger_created_idx on public.rider_credit_ledger (created_at);

-- ---------------------------------------------------------------------------
-- 3. Add and void
-- ---------------------------------------------------------------------------
create function public.admin_add_expense(
  p_admin_id uuid,
  p_spent_on date,
  p_amount_centavos bigint,
  p_category text,
  p_payee text,
  p_note text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payee text := btrim(coalesce(p_payee, ''));
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_id uuid;
begin
  perform public.assert_admin_actor(p_admin_id);
  if p_spent_on is null or p_spent_on < date '2020-01-01' or p_spent_on > (now() at time zone 'Asia/Manila')::date then
    raise exception 'Pick a date from January 1, 2020 to today.' using errcode = '22023';
  end if;
  if p_amount_centavos is null or p_amount_centavos not between 1 and 100000000 then
    raise exception 'Enter an amount above ₱0, up to ₱1,000,000.' using errcode = '22023';
  end if;
  if p_category is null
    or p_category not in ('hosting', 'sms', 'maps', 'marketing', 'salaries', 'permits', 'other') then
    raise exception 'Pick a category.' using errcode = '22023';
  end if;
  if char_length(v_payee) not between 1 and 120 then
    raise exception 'Say who was paid, up to 120 characters.' using errcode = '22023';
  end if;
  if char_length(v_note) > 500 then
    raise exception 'Keep the note to 500 characters.' using errcode = '22023';
  end if;

  insert into public.business_expenses (spent_on, amount_centavos, category, payee, note, created_by)
  values (p_spent_on, p_amount_centavos, p_category, v_payee, v_note, p_admin_id)
  returning id into v_id;
  return v_id;
end;
$$;

create function public.admin_void_expense(p_admin_id uuid, p_expense_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := btrim(coalesce(p_reason, ''));
  v_voided_at timestamptz;
begin
  perform public.assert_admin_actor(p_admin_id);
  if char_length(v_reason) not between 10 and 500 then
    raise exception 'Give a reason, 10 to 500 characters.' using errcode = '22023';
  end if;
  select e.voided_at into v_voided_at from public.business_expenses as e where e.id = p_expense_id for update;
  if not found then
    raise exception 'Expense not found.' using errcode = '22023';
  end if;
  if v_voided_at is not null then
    raise exception 'This expense was already voided.' using errcode = '22023';
  end if;
  update public.business_expenses
  set voided_at = now(), voided_by = p_admin_id, void_reason = v_reason
  where id = p_expense_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. One row per month, oldest first, ending at p_month
-- ---------------------------------------------------------------------------
create function public.admin_finance_months(p_admin_id uuid, p_month date, p_months integer default 6)
returns table (
  month date,
  commission_centavos bigint,
  voucher_centavos bigint,
  xendit_fee_centavos bigint,
  xendit_fees_missing integer,
  adjustment_centavos bigint,
  rider_credit_held_centavos bigint,
  expenses jsonb,
  delivered integer,
  active_customers integer,
  new_customers integer,
  active_riders integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_first date;
  v_end date;
  v_from timestamptz;
  v_to timestamptz;
begin
  perform public.assert_admin_actor(p_admin_id);
  if p_month is null or p_months is null or p_months not between 1 and 24 then
    raise exception 'Ask for 1 to 24 months.' using errcode = '22023';
  end if;
  v_end := (date_trunc('month', p_month::timestamp) + interval '1 month')::date;
  v_first := (v_end - make_interval(months => p_months))::date;
  v_from := v_first::timestamp at time zone 'Asia/Manila';
  v_to := v_end::timestamp at time zone 'Asia/Manila';

  -- Each source is added up on its own first, so joining them can't count a row twice.
  return query
  with months as (
    select (v_first + make_interval(months => n))::date as m from generate_series(0, p_months - 1) as n
  ),
  ledger as (
    select date_trunc('month', l.created_at at time zone 'Asia/Manila')::date as m,
      -coalesce(sum(l.amount_centavos) filter (where l.entry = 'commission'), 0) as commission,
      coalesce(sum(l.amount_centavos) filter (where l.entry = 'promo'), 0) as promo,
      coalesce(sum(l.amount_centavos) filter (where l.entry = 'adjustment'), 0) as adjustment,
      -- hold/release left out: credit held for a job still belongs to the rider.
      coalesce(sum(l.amount_centavos) filter (where l.entry not in ('hold', 'release')), 0) as held_change
    from public.rider_credit_ledger as l
    where l.created_at >= v_from and l.created_at < v_to
    group by 1
  ),
  -- shortcut: sums the whole ledger, add monthly balances when this read passes 500 ms
  opening as (
    select coalesce(sum(l.amount_centavos), 0) as held
    from public.rider_credit_ledger as l
    where l.created_at < v_from and l.entry not in ('hold', 'release')
  ),
  fees as (
    select date_trunc('month', t.paid_at at time zone 'Asia/Manila')::date as m,
      coalesce(sum(t.fee_centavos), 0) as fee,
      count(*) filter (where t.fee_centavos is null) as missing
    from public.rider_credit_topups as t
    where t.method = 'xendit' and t.paid_at >= v_from and t.paid_at < v_to
    group by 1
  ),
  spent as (
    select c.m, jsonb_object_agg(c.category, c.total) as by_category
    from (
      select date_trunc('month', e.spent_on::timestamp)::date as m, e.category, sum(e.amount_centavos) as total
      from public.business_expenses as e
      where e.voided_at is null and e.spent_on >= v_first and e.spent_on < v_end
      group by 1, 2
    ) as c
    group by c.m
  ),
  jobs as (
    select date_trunc('month', s.created_at at time zone 'Asia/Manila')::date as m, s.customer_id, s.rider_id
    from public.errand_settlements as s
    where s.created_at >= v_from and s.created_at < v_to
  ),
  delivered_in as (
    select j.m, count(*) as delivered, count(distinct j.customer_id) as customers, count(distinct j.rider_id) as riders
    from jobs as j
    group by j.m
  ),
  new_in as (
    select f.m, count(*) as customers
    from (select j.customer_id, min(j.m) as m from jobs as j group by j.customer_id) as f
    where not exists (
      select 1 from public.errand_settlements as s where s.customer_id = f.customer_id and s.created_at < v_from
    )
    group by f.m
  )
  select months.m,
    coalesce(ledger.commission, 0)::bigint,
    coalesce(ledger.promo, 0)::bigint,
    coalesce(fees.fee, 0)::bigint,
    coalesce(fees.missing, 0)::integer,
    coalesce(ledger.adjustment, 0)::bigint,
    (opening.held + sum(coalesce(ledger.held_change, 0)) over (order by months.m))::bigint,
    coalesce(spent.by_category, '{}'::jsonb),
    coalesce(delivered_in.delivered, 0)::integer,
    coalesce(delivered_in.customers, 0)::integer,
    coalesce(new_in.customers, 0)::integer,
    coalesce(delivered_in.riders, 0)::integer
  from months
  cross join opening
  left join ledger on ledger.m = months.m
  left join fees on fees.m = months.m
  left join spent on spent.m = months.m
  left join delivered_in on delivered_in.m = months.m
  left join new_in on new_in.m = months.m
  order by months.m;
end;
$$;

revoke all on function public.admin_add_expense(uuid, date, bigint, text, text, text)
  from public, anon, authenticated;
revoke all on function public.admin_void_expense(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.admin_finance_months(uuid, date, integer) from public, anon, authenticated;
grant execute on function public.admin_add_expense(uuid, date, bigint, text, text, text) to service_role;
grant execute on function public.admin_void_expense(uuid, uuid, text) to service_role;
grant execute on function public.admin_finance_months(uuid, date, integer) to service_role;
