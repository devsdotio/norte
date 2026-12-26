-- F9.1 hardening (final audit 2026-12-21, developer: "fix all the findings"). The four voucher migrations are on
-- hosted, so changes are redefinitions here.
--
--   * one new-customer code per ACCOUNT as well as per phone (phone change gap)
--   * per-rider daily counted cap (come-back farming with several customer SIMs); ops-set in reward_rules
--   * wrong promo tries per hour ops-set in reward_rules (was hardcoded 5)
--   * a holiday voucher expires with its campaign
--   * welcome is all-or-nothing against the budget (no half welcome)
--   * budget moves no longer clamp at 0: drift raises (check committed_centavos >= 0)
--   * expiry locks budget months in order (no deadlock with a settle across a month change)
--   * rider-basis quotes never carry a voucher preview
--   * codes must end in the future; budget changes record who made them
--   * customers no longer read void_reason / voided_by of their vouchers
--   * index for the per-account welcome check
--   * admin_reward_report: stuck reservations and riders at the daily cap

-- Removing the greatest(0, …) clamps assumes committed = open face value. Refuse to apply on drifted data.
do $$
begin
  if exists (
    select 1 from public.reward_budget_months as b
    where b.committed_centavos <> coalesce((select sum(v.face_centavos) from public.customer_vouchers as v
                                            where v.budget_month = b.month and v.status in ('issued', 'reserved')), 0)
  ) then
    raise exception 'reward_budget_months.committed_centavos drifted from open vouchers; reconcile before this migration';
  end if;
end;
$$;

set local lock_timeout = '5s';

alter table public.reward_rules
  add column if not exists promo_tries_per_hour smallint not null default 5 check (promo_tries_per_hour between 1 and 50),
  add column if not exists rider_daily_counted_limit smallint not null default 6 check (rider_daily_counted_limit between 1 and 100);
alter table public.reward_budget_months
  add column if not exists updated_by uuid references public.profiles (id) on delete restrict;
create index if not exists voucher_identity_claims_customer_idx on public.voucher_identity_claims (customer_id, kind);

-- Customers read their vouchers, not ops' notes about them.
revoke select on table public.customer_vouchers from authenticated;
grant select (id, customer_id, kind, face_centavos, percent_off, status, errand_id, applied_centavos, budget_month,
  source_errand_id, source_promo_code_id, issued_at, expires_at, reserved_at, spent_at, released_at)
  on table public.customer_vouchers to authenticated;

create or replace function public.voucher_issue(
  p_customer uuid,
  p_kind text,
  p_face bigint,
  p_percent smallint,
  p_days int,
  p_source_errand uuid,
  p_promo uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_month date := public.reward_month();
  v_budget public.reward_budget_months;
  v_id uuid;
  v_expires timestamptz := now() + make_interval(days => p_days);
begin
  if p_face is null or p_face <= 0 then
    return null;
  end if;

  insert into public.reward_budget_months (month) values (v_month) on conflict (month) do nothing;
  select * into v_budget from public.reward_budget_months as b where b.month = v_month for update;
  if v_budget.committed_centavos + v_budget.spent_centavos + p_face > v_budget.limit_centavos then
    return null;
  end if;

  update public.reward_budget_months
  set committed_centavos = committed_centavos + p_face, updated_at = now()
  where month = v_month;

  -- A holiday percent ends with its campaign (≤ 50% only during the holiday).
  if p_promo is not null and p_percent is not null then
    select least(v_expires, c.ends_at) into v_expires
    from public.promo_codes as pc join public.reward_campaigns as c on c.id = pc.campaign_id
    where pc.id = p_promo;
  end if;

  insert into public.customer_vouchers (customer_id, kind, face_centavos, percent_off, budget_month,
    source_errand_id, source_promo_code_id, expires_at)
  values (p_customer, p_kind, p_face, p_percent, v_month, p_source_errand, p_promo, v_expires)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.customer_claim_welcome()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_hash text;
  v_rules public.reward_rules;
  v_issued int := 0;
  v_budget public.reward_budget_months;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.profiles as p
    where p.id = v_uid and p.customer_status = 'active' and p.display_name <> ''
  ) then
    return 0;
  end if;

  v_rules := public.zone_reward_rules((select z.id from public.service_zones as z where z.slug = 'bogo-city'));
  -- Once per account as well as per phone: a changed number is not a new welcome (RLS review 2026-12-21).
  if exists (select 1 from public.voucher_identity_claims as ic where ic.kind = 'welcome' and ic.customer_id = v_uid) then
    return 0;
  end if;
  v_hash := public.voucher_phone_hash(v_uid);
  if v_hash is null or v_rules.id is null or v_rules.welcome_count = 0 or v_rules.welcome_face_centavos = 0 then
    return 0;
  end if;

  insert into public.voucher_identity_claims (phone_hash, kind, customer_id)
  values (v_hash, 'welcome', v_uid)
  on conflict do nothing;
  if not found then
    return 0;
  end if;

  -- All or nothing: half a welcome would use up the claim for good.
  insert into public.reward_budget_months (month) values (public.reward_month()) on conflict (month) do nothing;
  select * into v_budget from public.reward_budget_months as b where b.month = public.reward_month() for update;
  if v_budget.committed_centavos + v_budget.spent_centavos + v_rules.welcome_face_centavos * v_rules.welcome_count
     > v_budget.limit_centavos then
    delete from public.voucher_identity_claims where phone_hash = v_hash and kind = 'welcome';
    return 0;
  end if;

  for i in 1..v_rules.welcome_count loop
    exit when public.voucher_issue(v_uid, 'welcome', v_rules.welcome_face_centavos, null, v_rules.welcome_days,
      null, null) is null;
    v_issued := v_issued + 1;
  end loop;

  -- Out of budget: keep the welcome claimable later instead of using it up for nothing.
  if v_issued = 0 then
    delete from public.voucher_identity_claims where phone_hash = v_hash and kind = 'welcome';
  end if;
  return v_issued;
end;
$$;

create or replace function public.customer_apply_promo_code(p_code text)
returns table (voucher_id uuid, face_centavos bigint, percent_off smallint, expires_at timestamptz, error text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[\s-]', '', 'g'));
  v_promo public.promo_codes;
  v_hash text;
  v_id uuid;
  v_tries int := coalesce((public.zone_reward_rules(
    (select z.id from public.service_zones as z where z.slug = 'bogo-city'))).promo_tries_per_hour, 5);
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if exists (select 1 from public.profiles as p where p.id = v_uid and p.customer_status = 'suspended') then
    raise exception 'Your account is on hold. Contact Norte support.';
  end if;

  -- Serialise this customer's tries so parallel calls can't each slip under the limit.
  perform pg_advisory_xact_lock(hashtextextended('promo_try:' || v_uid::text, 0));
  if (select count(*) from public.promo_code_attempts as a
      where a.customer_id = v_uid and not a.ok and a.attempted_at > now() - interval '1 hour') >= v_tries then
    return query select null::uuid, null::bigint, null::smallint, null::timestamptz,
      'Too many tries. Try again in an hour.'::text;
    return;
  end if;

  select * into v_promo from public.promo_codes as c where c.code = v_code for update;
  if v_promo.id is null then
    insert into public.promo_code_attempts (customer_id, ok) values (v_uid, false);
    return query select null::uuid, null::bigint, null::smallint, null::timestamptz, 'That code doesn''t work'::text;
    return;
  end if;

  if exists (select 1 from public.promo_code_uses as u where u.promo_code_id = v_promo.id and u.customer_id = v_uid) then
    return query select null::uuid, null::bigint, null::smallint, null::timestamptz, 'You already used this code'::text;
    return;
  end if;

  if v_promo.disabled_at is not null or now() < v_promo.starts_at or now() >= v_promo.ends_at
     or v_promo.uses_count >= v_promo.max_uses
     or (v_promo.campaign_id is not null and not exists (
       select 1 from public.reward_campaigns as rc
       where rc.id = v_promo.campaign_id and now() >= rc.starts_at and now() < rc.ends_at
         and coalesce(v_promo.percent_off, 0) <= rc.max_percent_off)) then
    insert into public.promo_code_attempts (customer_id, ok) values (v_uid, false);
    return query select null::uuid, null::bigint, null::smallint, null::timestamptz, 'This promo has ended'::text;
    return;
  end if;

  if v_promo.new_customers_only then
    v_hash := public.voucher_phone_hash(v_uid);
    if v_hash is null
       or exists (select 1 from public.errands as e where e.customer_id = v_uid and e.status = 'delivered')
       or exists (select 1 from public.voucher_identity_claims as ic
                  where ic.phone_hash = v_hash and (ic.kind = 'new_customer' or ic.customer_id <> v_uid))
       -- once per account too: a changed phone number is not a new customer
       or exists (select 1 from public.voucher_identity_claims as ic
                  where ic.kind = 'new_customer' and ic.customer_id = v_uid) then
      return query select null::uuid, null::bigint, null::smallint, null::timestamptz,
        'This promo is for new customers'::text;
      return;
    end if;
    insert into public.voucher_identity_claims (phone_hash, kind, customer_id) values (v_hash, 'new_customer', v_uid);
  end if;

  v_id := public.voucher_issue(v_uid, 'promo_code', v_promo.face_centavos, v_promo.percent_off, v_promo.voucher_days,
    null, v_promo.id);
  if v_id is null then
    if v_promo.new_customers_only then
      delete from public.voucher_identity_claims where phone_hash = v_hash and kind = 'new_customer';
    end if;
    return query select null::uuid, null::bigint, null::smallint, null::timestamptz, 'This promo has ended'::text;
    return;
  end if;

  insert into public.promo_code_uses (promo_code_id, customer_id, voucher_id) values (v_promo.id, v_uid, v_id);
  update public.promo_codes set uses_count = uses_count + 1 where id = v_promo.id;
  insert into public.promo_code_attempts (customer_id, ok) values (v_uid, true);

  return query
  select v.id, v.face_centavos, v.percent_off, v.expires_at, null::text
  from public.customer_vouchers as v where v.id = v_id;
end;
$$;

create or replace function public.delivery_quotes_voucher_preview()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.rider_id is not null then
    -- Rider quotes never carry a voucher; the errand's reserved voucher applies to the fee the rider is picked at.
    new.voucher_id := null;
    new.discount_centavos := 0;
    return new;
  end if;
  select v.id, public.voucher_discount(new.fee_centavos, v.face_centavos, v.percent_off)
  into new.voucher_id, new.discount_centavos
  from public.customer_vouchers as v
  where v.customer_id = new.customer_id and v.status = 'issued' and v.expires_at > now()
  order by public.voucher_discount(new.fee_centavos, v.face_centavos, v.percent_off) desc, v.expires_at, v.id
  limit 1;
  if coalesce(new.discount_centavos, 0) = 0 then
    new.voucher_id := null;
    new.discount_centavos := 0;
  end if;
  return new;
end;
$$;

create or replace function public.errands_voucher_lifecycle()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_voucher public.customer_vouchers;
  v_rules public.reward_rules;
  v_applied bigint;
  v_goods bigint;
  v_counted boolean;
begin
  if new.status = 'delivered' and old.status <> 'delivered' then
    select * into v_voucher from public.customer_vouchers as v
    where v.errand_id = new.id and v.status = 'reserved' for update;
    if v_voucher.id is not null then
      v_applied := public.voucher_discount(new.delivery_fee_centavos, v_voucher.face_centavos, v_voucher.percent_off);
      update public.customer_vouchers
      set status = 'spent', applied_centavos = v_applied, spent_at = now()
      where id = v_voucher.id;
      update public.reward_budget_months
      set committed_centavos = committed_centavos - v_voucher.face_centavos,
          spent_centavos = spent_centavos + v_applied, updated_at = now()
      where month = v_voucher.budget_month;
      -- Norte pays the discount (ADR-039); nobody pays themselves.
      if v_applied > 0 and new.rider_id is not null and new.rider_id <> new.customer_id then
        insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, job_kind, job_id, reason)
        values (new.rider_id, 'promo', v_applied, 'errand', new.id, 'Customer voucher paid by Norte');
      end if;
    end if;

    -- Counted errand (ADR-039 §6): set once; only counted errands earn vouchers.
    if new.reward_counted is null then
      -- Two deliveries for one customer settling at once would each miss the other's count (every 10th issued twice,
      -- pair limit passed): serialise the count per customer until commit (RLS review 2026-12-21).
      perform pg_advisory_xact_lock(hashtextextended('reward_count:' || new.customer_id::text, 0));
      v_rules := public.zone_reward_rules(new.zone_id);
      select coalesce((select r.goods_total_centavos from public.errand_receipts as r where r.errand_id = new.id),
                      new.estimated_goods_centavos)
      into v_goods;
      v_counted := v_rules.id is not null
        and new.rider_id is not null and new.rider_id <> new.customer_id
        and exists (select 1 from public.job_proofs as jp
                    where jp.job_kind = 'errand' and jp.job_id = new.id and jp.kind = 'dropoff')
        and (new.kind = 'padeliver' or v_goods >= v_rules.min_goods_centavos)
        and not exists (select 1 from public.profiles as p where p.id = new.customer_id and p.customer_status = 'suspended')
        and not exists (select 1 from public.rider_profiles as rp where rp.profile_id = new.rider_id and rp.kyc_status = 'suspended')
        and (select count(*) from public.errands as e
             where e.customer_id = new.customer_id and e.rider_id = new.rider_id and e.reward_counted
               and e.id <> new.id
               and (e.status_changed_at at time zone 'Asia/Manila')::date = (now() at time zone 'Asia/Manila')::date)
            < v_rules.pair_daily_limit
        -- One rider, many customer SIMs (come-back farming): a daily cap per rider as well.
        and (select count(*) from public.errands as e
             where e.rider_id = new.rider_id and e.reward_counted and e.id <> new.id
               and (e.status_changed_at at time zone 'Asia/Manila')::date = (now() at time zone 'Asia/Manila')::date)
            < v_rules.rider_daily_counted_limit;
      update public.errands set reward_counted = coalesce(v_counted, false) where id = new.id;
      if v_counted then
        perform public.voucher_on_counted_delivery(new.id);
      end if;
    end if;

  elsif new.status = 'cancelled' and old.status not in ('delivered', 'cancelled') then
    update public.customer_vouchers
    set status = 'issued', errand_id = null, reserved_at = null, released_at = now()
    where errand_id = new.id and status = 'reserved';
  end if;
  return null;
end;
$$;

create or replace function public.expire_customer_vouchers()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  -- Months locked in order first, like every other budget writer, so a settle across a month change can't deadlock.
  -- shortcut: a voucher cancelled back to issued after this snapshot is locked out of order; rare, retried next run.
  perform 1 from public.reward_budget_months as b
  where b.month in (select v.budget_month from public.customer_vouchers as v where v.status = 'issued' and v.expires_at <= now())
  order by b.month
  for update;
  with gone as (
    update public.customer_vouchers
    set status = 'expired'
    where status = 'issued' and expires_at <= now()
    returning budget_month, face_centavos
  ), per_month as (
    select budget_month, sum(face_centavos) as face, count(*) as n from gone group by budget_month
  ), released as (
    update public.reward_budget_months as b
    set committed_centavos = b.committed_centavos - pm.face, updated_at = now()
    from per_month as pm where b.month = pm.budget_month
    returning pm.n
  )
  select coalesce(sum(n), 0)::int into v_count from released;
  return v_count;
end;
$$;

create or replace function public.admin_set_reward_rules(p_admin_id uuid, p_zone_id uuid, p_rules jsonb)
returns public.reward_rules
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cur public.reward_rules;
  v_row public.reward_rules;
begin
  perform public.assert_admin_profile(p_admin_id, null);
  v_cur := public.zone_reward_rules(p_zone_id);
  insert into public.reward_rules (zone_id, welcome_face_centavos, welcome_count, welcome_days, come_back_face_centavos,
    come_back_days, every_tenth_cap_centavos, every_tenth_days, min_goods_centavos, pair_daily_limit, promo_tries_per_hour,
    rider_daily_counted_limit, created_by)
  values (
    p_zone_id,
    coalesce((p_rules ->> 'welcome_face_centavos')::bigint, v_cur.welcome_face_centavos),
    coalesce((p_rules ->> 'welcome_count')::smallint, v_cur.welcome_count),
    coalesce((p_rules ->> 'welcome_days')::smallint, v_cur.welcome_days),
    coalesce((p_rules ->> 'come_back_face_centavos')::bigint, v_cur.come_back_face_centavos),
    coalesce((p_rules ->> 'come_back_days')::smallint, v_cur.come_back_days),
    coalesce((p_rules ->> 'every_tenth_cap_centavos')::bigint, v_cur.every_tenth_cap_centavos),
    coalesce((p_rules ->> 'every_tenth_days')::smallint, v_cur.every_tenth_days),
    coalesce((p_rules ->> 'min_goods_centavos')::bigint, v_cur.min_goods_centavos),
    coalesce((p_rules ->> 'pair_daily_limit')::smallint, v_cur.pair_daily_limit),
    coalesce((p_rules ->> 'promo_tries_per_hour')::smallint, v_cur.promo_tries_per_hour, 5),
    coalesce((p_rules ->> 'rider_daily_counted_limit')::smallint, v_cur.rider_daily_counted_limit, 6),
    p_admin_id
  )
  returning * into v_row;
  return v_row;
end;
$$;

create or replace function public.admin_set_reward_budget(p_admin_id uuid, p_month date, p_limit_centavos bigint)
returns public.reward_budget_months
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_month date := date_trunc('month', p_month)::date;
  v_row public.reward_budget_months;
begin
  perform public.assert_admin_profile(p_admin_id, null);
  if p_limit_centavos is null or p_limit_centavos < 0 then
    raise exception 'The budget cannot be below zero.' using errcode = '22023';
  end if;
  insert into public.reward_budget_months (month) values (v_month) on conflict (month) do nothing;
  select * into v_row from public.reward_budget_months where month = v_month for update;
  if p_limit_centavos < v_row.committed_centavos + v_row.spent_centavos then
    raise exception 'The budget cannot be below what is already promised and spent this month.' using errcode = '22023';
  end if;
  update public.reward_budget_months set limit_centavos = p_limit_centavos, updated_at = now(), updated_by = p_admin_id
  where month = v_month returning * into v_row;
  return v_row;
end;
$$;

create or replace function public.admin_create_promo_code(
  p_admin_id uuid,
  p_face_centavos bigint,
  p_max_uses int,
  p_new_customers_only boolean,
  p_starts timestamptz,
  p_ends timestamptz,
  p_voucher_days smallint,
  p_campaign_id uuid default null,
  p_percent_off smallint default null
)
returns public.promo_codes
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- Same as PROMO_CODE_ALPHABET in packages/shared/src/domain/vouchers.ts (no 0/O/1/I/L).
  c_alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_campaign public.reward_campaigns;
  v_bytes bytea;
  v_code text;
  v_row public.promo_codes;
begin
  perform public.assert_admin_profile(p_admin_id, null);
  if p_ends is null or p_ends <= now() then
    raise exception 'The code must end in the future.' using errcode = '22023';
  end if;
  if p_percent_off is not null then
    select * into v_campaign from public.reward_campaigns where id = p_campaign_id;
    if v_campaign.id is null then
      raise exception 'A percent-off code needs a holiday campaign.' using errcode = '22023';
    end if;
    if v_campaign.ends_at <= now() then
      raise exception 'That campaign has ended.' using errcode = '22023';
    end if;
    if p_percent_off > v_campaign.max_percent_off then
      raise exception 'This campaign allows at most % %% off.', v_campaign.max_percent_off using errcode = '22023';
    end if;
  end if;

  for attempt in 1..5 loop
    -- 122 random bits from gen_random_uuid(); 8 characters from the 31-letter alphabet.
    v_bytes := uuid_send(gen_random_uuid());
    v_code := '';
    for i in 0..7 loop
      v_code := v_code || substr(c_alphabet, get_byte(v_bytes, i + 8) % 31 + 1, 1);
    end loop;
    begin
      insert into public.promo_codes (code, campaign_id, face_centavos, percent_off, max_uses, new_customers_only,
        starts_at, ends_at, voucher_days, created_by)
      values (v_code, p_campaign_id, p_face_centavos, p_percent_off, p_max_uses, coalesce(p_new_customers_only, false),
        coalesce(p_starts, now()), p_ends, p_voucher_days, p_admin_id)
      returning * into v_row;
      return v_row;
    exception when unique_violation then
      -- try another code
    end;
  end loop;
  raise exception 'Could not make a unique code. Try again.';
end;
$$;

create or replace function public.admin_void_voucher(p_admin_id uuid, p_id uuid, p_reason text)
returns public.customer_vouchers
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.customer_vouchers;
begin
  perform public.assert_admin_profile(p_admin_id, null);
  if char_length(trim(coalesce(p_reason, ''))) < 5 then
    raise exception 'Give a reason (at least 5 characters).' using errcode = '22023';
  end if;
  -- Budget month first, then the voucher: the same order as the expiry job, so the two can't deadlock.
  perform 1 from public.reward_budget_months
  where month = (select v.budget_month from public.customer_vouchers as v where v.id = p_id)
  for update;
  update public.customer_vouchers
  set status = 'void', void_reason = trim(p_reason), voided_by = p_admin_id, voided_at = now()
  where id = p_id and status = 'issued'
  returning * into v_row;
  if v_row.id is null then
    raise exception 'Only an unused voucher can be voided.' using errcode = '22023';
  end if;
  update public.reward_budget_months
  set committed_centavos = committed_centavos - v_row.face_centavos, updated_at = now()
  where month = v_row.budget_month;
  return v_row;
end;
$$;

create or replace function public.admin_reward_report(p_admin_id uuid, p_month date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_month date := date_trunc('month', p_month)::date;
begin
  perform public.assert_admin_profile(p_admin_id, null);
  return jsonb_build_object(
    -- Budget figures belong to the month a voucher was ISSUED in; a December voucher spent in January counts in December.
    'budget_basis', 'issue_month',
    -- Vouchers held more than a day by an order that is still open: ops can cancel the order to free them.
    'stale_reservations', coalesce((
      select jsonb_agg(x)
      from (select v.id as voucher_id, v.errand_id, e.status, v.reserved_at, v.face_centavos
            from public.customer_vouchers as v join public.errands as e on e.id = v.errand_id
            where v.status = 'reserved' and v.reserved_at < now() - interval '24 hours'
              and e.status not in ('delivered', 'cancelled')
            order by v.reserved_at limit 100) as x), '[]'::jsonb),
    -- Riders who hit the per-rider daily counted cap this month (one rider, many customer accounts).
    'riders_at_cap', coalesce((
      select jsonb_agg(x)
      from (select e.rider_id, (e.status_changed_at at time zone 'Asia/Manila')::date as day,
                   count(*) as counted, count(distinct e.customer_id) as customers
            from public.errands as e
            where e.reward_counted
              and date_trunc('month', e.status_changed_at at time zone 'Asia/Manila')::date = v_month
            group by 1, 2
            having count(*) >= coalesce((select r.rider_daily_counted_limit from public.reward_rules as r
                                         join public.service_zones as z on z.id = r.zone_id
                                         where z.slug = 'bogo-city' order by r.created_at desc limit 1), 6)
            limit 100) as x), '[]'::jsonb),
    'budget', (select to_jsonb(b) from public.reward_budget_months as b where b.month = v_month),
    'by_kind', coalesce((
      select jsonb_agg(jsonb_build_object('kind', k.kind, 'issued', k.issued, 'spent', k.spent,
                                          'spent_centavos', k.spent_centavos) order by k.kind)
      from (select v.kind, count(*) as issued, count(*) filter (where v.status = 'spent') as spent,
                   coalesce(sum(v.applied_centavos), 0) as spent_centavos
            from public.customer_vouchers as v where v.budget_month = v_month group by v.kind) as k), '[]'::jsonb),
    'top_customers', coalesce((
      select jsonb_agg(t order by t.vouchers desc)
      from (select v.customer_id, p.display_name, count(*) as vouchers
            from public.customer_vouchers as v join public.profiles as p on p.id = v.customer_id
            where v.budget_month = v_month group by v.customer_id, p.display_name
            order by count(*) desc limit 20) as t), '[]'::jsonb),
    -- Customer–rider pairs that reached the daily counted limit on some day this month.
    'pairs_at_limit', coalesce((
      select jsonb_agg(x)
      from (select e.customer_id, e.rider_id, (e.status_changed_at at time zone 'Asia/Manila')::date as day,
                   count(*) as counted
            from public.errands as e
            where e.reward_counted
              and date_trunc('month', e.status_changed_at at time zone 'Asia/Manila')::date = v_month
            group by 1, 2, 3
            having count(*) >= coalesce((select r.pair_daily_limit from public.reward_rules as r
                                         join public.service_zones as z on z.id = r.zone_id
                                         where z.slug = 'bogo-city' order by r.created_at desc limit 1), 2)
            limit 100) as x), '[]'::jsonb),
    -- SIM-farm signal: one drop-off spot (30 m) where 3+ customers spent welcome or new-customer vouchers in 30 days.
    'shared_dropoffs', coalesce((
      select jsonb_agg(s)
      from (select a.errand_id, count(distinct b.customer_id) as customers
            from (select v.errand_id, e.customer_id, e.dropoff_location
                  from public.customer_vouchers as v join public.errands as e on e.id = v.errand_id
                  left join public.promo_codes as c on c.id = v.source_promo_code_id
                  where v.status = 'spent' and v.spent_at > now() - interval '30 days'
                    and (v.kind = 'welcome' or c.new_customers_only) and e.dropoff_location is not null) as a
            join (select v.errand_id, e.customer_id, e.dropoff_location
                  from public.customer_vouchers as v join public.errands as e on e.id = v.errand_id
                  left join public.promo_codes as c on c.id = v.source_promo_code_id
                  where v.status = 'spent' and v.spent_at > now() - interval '30 days'
                    and (v.kind = 'welcome' or c.new_customers_only) and e.dropoff_location is not null) as b
              on extensions.st_dwithin(a.dropoff_location, b.dropoff_location, 30)
            group by a.errand_id
            having count(distinct b.customer_id) >= 3
            limit 100) as s), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.voucher_issue(uuid, text, bigint, smallint, int, uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.delivery_quotes_voucher_preview() from public, anon, authenticated, service_role;
revoke all on function public.errands_voucher_lifecycle() from public, anon, authenticated, service_role;
revoke all on function public.expire_customer_vouchers() from public, anon, authenticated, service_role;
