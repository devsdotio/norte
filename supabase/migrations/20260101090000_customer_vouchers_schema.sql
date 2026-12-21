-- F9.1 / ADR-039 — customer vouchers: schema, RLS, budget, identity claims, the rider `promo` ledger entry.
-- Plan: docs/superpowers/plans/2026-12-21-customer-vouchers.md
--
-- A voucher is a row owned by one customer, never a token the client holds. Clients may only SELECT their own
-- vouchers; every state change happens in SECURITY DEFINER functions (later migrations). Norte pays the whole
-- discount: on delivery the rider gets `promo` credit equal to it (ADR-039, confirmed 2026-12-21).

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. Rules (versioned per zone, newest row wins) and the monthly budget
-- ---------------------------------------------------------------------------
create table if not exists public.reward_rules (
  id uuid primary key default gen_random_uuid(),
  zone_id uuid not null references public.service_zones (id),
  welcome_face_centavos bigint not null check (welcome_face_centavos between 0 and 100000),
  welcome_count smallint not null check (welcome_count between 0 and 10),
  welcome_days smallint not null check (welcome_days between 1 and 365),
  come_back_face_centavos bigint not null check (come_back_face_centavos between 0 and 100000),
  come_back_days smallint not null check (come_back_days between 1 and 365),
  every_tenth_cap_centavos bigint not null check (every_tenth_cap_centavos between 0 and 100000),
  every_tenth_days smallint not null check (every_tenth_days between 1 and 365),
  min_goods_centavos bigint not null check (min_goods_centavos >= 0),
  pair_daily_limit smallint not null check (pair_daily_limit between 1 and 50),
  created_by uuid references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now()
);
create index if not exists reward_rules_zone_idx on public.reward_rules (zone_id, created_at desc);

-- Pilot defaults = PHASE1_BOGO.rewards (vouchers.test.ts pins both).
insert into public.reward_rules (zone_id, welcome_face_centavos, welcome_count, welcome_days, come_back_face_centavos,
  come_back_days, every_tenth_cap_centavos, every_tenth_days, min_goods_centavos, pair_daily_limit)
select z.id, 2000, 2, 30, 1000, 7, 6000, 30, 5000, 2
from public.service_zones as z
where z.slug = 'bogo-city'
  and not exists (select 1 from public.reward_rules as r where r.zone_id = z.id);

-- One row per Asia/Manila month. No row (or limit 0) = no budget = nothing new is issued.
create table if not exists public.reward_budget_months (
  month date primary key check (extract(day from month) = 1),
  limit_centavos bigint not null default 0 check (limit_centavos >= 0),
  committed_centavos bigint not null default 0 check (committed_centavos >= 0),
  spent_centavos bigint not null default 0 check (spent_centavos >= 0),
  updated_at timestamptz not null default now()
);

-- Holiday campaigns: the only place a percent-off voucher may come from (at most 50%, ADR-039 2026-12-21).
create table if not exists public.reward_campaigns (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 80),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  max_percent_off smallint not null check (max_percent_off between 1 and 50),
  created_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

-- ---------------------------------------------------------------------------
-- 2. Promo codes
-- ---------------------------------------------------------------------------
create table if not exists public.promo_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z2-9]{6,12}$'),
  campaign_id uuid references public.reward_campaigns (id) on delete restrict,
  face_centavos bigint not null check (face_centavos between 100 and 100000),
  percent_off smallint check (percent_off between 1 and 50),
  max_uses integer not null check (max_uses between 1 and 100000),
  uses_count integer not null default 0 check (uses_count >= 0),
  new_customers_only boolean not null default false,
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,
  voucher_days smallint not null check (voucher_days between 1 and 90),
  disabled_at timestamptz,
  created_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at),
  check (uses_count <= max_uses),
  check (percent_off is null or campaign_id is not null)
);

-- ---------------------------------------------------------------------------
-- 3. Vouchers
-- ---------------------------------------------------------------------------
create table if not exists public.customer_vouchers (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles (id) on delete restrict,
  kind text not null check (kind in ('welcome', 'come_back', 'every_tenth', 'promo_code')),
  face_centavos bigint not null check (face_centavos > 0),
  percent_off smallint check (percent_off between 1 and 50),
  status text not null default 'issued'
    check (status in ('issued', 'reserved', 'spent', 'released', 'expired', 'void')),
  errand_id uuid references public.errands (id) on delete restrict,
  applied_centavos bigint check (applied_centavos >= 0),
  budget_month date not null references public.reward_budget_months (month),
  source_errand_id uuid references public.errands (id) on delete restrict,
  source_promo_code_id uuid references public.promo_codes (id) on delete restrict,
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null,
  reserved_at timestamptz,
  spent_at timestamptz,
  released_at timestamptz,
  void_reason text check (void_reason is null or char_length(void_reason) between 5 and 300),
  voided_by uuid references public.profiles (id) on delete restrict,
  voided_at timestamptz,
  check (expires_at > issued_at),
  -- Tied to an errand exactly while it is on hold for it or after it was used on it.
  check ((status in ('reserved', 'spent')) = (errand_id is not null)),
  check ((status = 'spent') = (applied_centavos is not null)),
  check ((status = 'void') = (voided_at is not null and voided_by is not null and void_reason is not null)),
  check ((kind = 'promo_code') = (source_promo_code_id is not null))
);

-- One voucher per errand, ever.
create unique index if not exists customer_vouchers_one_per_errand
  on public.customer_vouchers (errand_id) where status in ('reserved', 'spent');
-- One come back / every 10th per source errand, so a replayed settle can't issue twice.
create unique index if not exists customer_vouchers_one_per_source
  on public.customer_vouchers (customer_id, kind, source_errand_id) where source_errand_id is not null;
-- "My usable vouchers" (quote, app list) and the expiry cron.
create index if not exists customer_vouchers_customer_idx
  on public.customer_vouchers (customer_id, status, expires_at);
create index if not exists customer_vouchers_expiry_idx
  on public.customer_vouchers (expires_at) where status = 'issued';
create index if not exists customer_vouchers_promo_idx
  on public.customer_vouchers (source_promo_code_id) where source_promo_code_id is not null;

create table if not exists public.promo_code_uses (
  promo_code_id uuid not null references public.promo_codes (id) on delete restrict,
  customer_id uuid not null references public.profiles (id) on delete restrict,
  voucher_id uuid not null unique references public.customer_vouchers (id) on delete restrict,
  used_at timestamptz not null default now(),
  primary key (promo_code_id, customer_id)
);

create table if not exists public.promo_code_attempts (
  id bigint generated always as identity primary key,
  customer_id uuid not null references public.profiles (id) on delete cascade,
  ok boolean not null,
  attempted_at timestamptz not null default now()
);
create index if not exists promo_code_attempts_customer_idx
  on public.promo_code_attempts (customer_id, attempted_at desc);

-- A phone that ever claimed a welcome (or a new-customers-only code) never claims it again, whatever profile it is
-- on now. Keyed by a peppered hash, so the number itself isn't kept here.
create table if not exists public.voucher_identity_claims (
  phone_hash text not null check (phone_hash ~ '^[0-9a-f]{64}$'),
  kind text not null check (kind in ('welcome', 'new_customer')),
  customer_id uuid not null references public.profiles (id) on delete restrict,
  claimed_at timestamptz not null default now(),
  primary key (phone_hash, kind)
);

-- Set once when an errand is delivered (lifecycle migration): only counted errands earn vouchers.
alter table public.errands add column if not exists reward_counted boolean;

-- ---------------------------------------------------------------------------
-- 4. RLS: customers read their own vouchers; nothing else is client-visible or writable
-- ---------------------------------------------------------------------------
alter table public.reward_rules enable row level security;
alter table public.reward_budget_months enable row level security;
alter table public.reward_campaigns enable row level security;
alter table public.promo_codes enable row level security;
alter table public.customer_vouchers enable row level security;
alter table public.promo_code_uses enable row level security;
alter table public.promo_code_attempts enable row level security;
alter table public.voucher_identity_claims enable row level security;

drop policy if exists customer_vouchers_select_own on public.customer_vouchers;
create policy customer_vouchers_select_own
  on public.customer_vouchers for select to authenticated
  using (customer_id = (select auth.uid()));

revoke all on table public.reward_rules, public.reward_budget_months, public.reward_campaigns, public.promo_codes,
  public.customer_vouchers, public.promo_code_uses, public.promo_code_attempts, public.voucher_identity_claims
  from public, anon, authenticated;
grant select on table public.customer_vouchers to authenticated;
-- web-admin reads with the service role; writes go through admin_* functions.
revoke insert, update, delete, truncate on table public.reward_rules, public.reward_budget_months,
  public.reward_campaigns, public.promo_codes, public.customer_vouchers, public.promo_code_uses,
  public.promo_code_attempts, public.voucher_identity_claims from service_role;
grant select on table public.reward_rules, public.reward_budget_months, public.reward_campaigns, public.promo_codes,
  public.customer_vouchers, public.promo_code_uses, public.voucher_identity_claims to service_role;

-- ---------------------------------------------------------------------------
-- 5. Ledger: `promo` = Norte pays the rider a customer's discount (positive, tied to the errand, once per errand)
-- ---------------------------------------------------------------------------
alter table public.rider_credit_ledger drop constraint if exists rider_credit_ledger_entry_check;
alter table public.rider_credit_ledger add constraint rider_credit_ledger_entry_check
  check (entry in ('topup', 'hold', 'release', 'commission', 'adjustment', 'promo'));
alter table public.rider_credit_ledger drop constraint if exists rider_credit_ledger_shape;
alter table public.rider_credit_ledger add constraint rider_credit_ledger_shape check (
  case entry
    when 'topup' then amount_centavos > 0 and topup_id is not null and job_kind is null and job_id is null
    when 'hold' then amount_centavos < 0 and job_kind is not null and job_id is not null and topup_id is null
    when 'release' then amount_centavos > 0 and job_kind is not null and job_id is not null and topup_id is null
    when 'commission' then amount_centavos < 0 and job_kind is not null and job_id is not null and topup_id is null
    when 'adjustment' then amount_centavos <> 0 and actor_id is not null and reason is not null
      and job_kind is null and job_id is null and topup_id is null
    when 'promo' then amount_centavos > 0 and job_kind is not null and job_id is not null and topup_id is null
  end
);
create unique index if not exists rider_credit_ledger_promo_once_idx
  on public.rider_credit_ledger (job_kind, job_id) where entry = 'promo';

-- ---------------------------------------------------------------------------
-- 6. Helpers
-- ---------------------------------------------------------------------------
-- Peppered SHA-256 of the account's phone. The pepper lives in Vault (`voucher_phone_pepper`, README).
create or replace function public.voucher_phone_hash(p_user uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_phone text;
  v_pepper text;
begin
  select u.phone into v_phone from auth.users as u where u.id = p_user;
  if v_phone is null or v_phone = '' then
    return null;
  end if;
  select s.decrypted_secret into v_pepper from vault.decrypted_secrets as s where s.name = 'voucher_phone_pepper';
  if v_pepper is null then
    raise exception 'voucher_phone_pepper is not set' using errcode = '55000';
  end if;
  return encode(sha256(convert_to(regexp_replace(v_phone, '\D', '', 'g') || ':' || v_pepper, 'UTF8')), 'hex');
end;
$$;

-- Same formula as discountCentavos() in packages/shared/src/domain/vouchers.ts. A holiday voucher takes its percent
-- (≤ 50%); every other voucher at most 40% of the fee (PHASE1_BOGO.rewards.nonHolidayMaxPercentOff, developer 2026-12-21).
create or replace function public.voucher_discount(p_fee bigint, p_face bigint, p_percent smallint)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select greatest(0, least(p_fee, p_face,
    case when p_percent is null then (p_fee * 40) / 100 else (p_fee * p_percent) / 100 end));
$$;

-- Current Asia/Manila month (budget key).
create or replace function public.reward_month(p_at timestamptz default now())
returns date
language sql
stable
set search_path = ''
as $$
  select date_trunc('month', p_at at time zone 'Asia/Manila')::date;
$$;

create or replace function public.zone_reward_rules(p_zone_id uuid)
returns public.reward_rules
language sql
stable
security definer
set search_path = ''
as $$
  select r.* from public.reward_rules as r where r.zone_id = p_zone_id order by r.created_at desc limit 1;
$$;

revoke all on function public.voucher_phone_hash(uuid) from public, anon, authenticated, service_role;
revoke all on function public.voucher_discount(bigint, bigint, smallint) from public, anon, authenticated, service_role;
revoke all on function public.reward_month(timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.zone_reward_rules(uuid) from public, anon, authenticated, service_role;
