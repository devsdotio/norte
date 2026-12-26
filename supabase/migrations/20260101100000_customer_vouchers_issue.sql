-- F9.1 / ADR-039 — issuing customer vouchers: the budget-locked issuer, the welcome claim, promo codes, and the
-- come back / every 10th vouchers earned by a counted delivery (called from the lifecycle trigger, next migration).
--
--   voucher_issue                internal · commits face value to the Asia/Manila month under a row lock; null = no budget
--   customer_claim_welcome       client   · once per phone (peppered hash), idempotent
--   customer_apply_promo_code    client   · returns an error text instead of raising, so the failed try it logs is kept
--                                           (the rate limit counts them); one use per customer; the code row is locked
--   voucher_on_counted_delivery  internal · one come back + every 10th per source errand

set local lock_timeout = '5s';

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

  insert into public.customer_vouchers (customer_id, kind, face_centavos, percent_off, budget_month,
    source_errand_id, source_promo_code_id, expires_at)
  values (p_customer, p_kind, p_face, p_percent, v_month, p_source_errand, p_promo, now() + make_interval(days => p_days))
  returning id into v_id;
  return v_id;
end;
$$;

-- The welcome vouchers, once per phone. Called by the app after the Name step; safe to call again (returns 0).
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
      where a.customer_id = v_uid and not a.ok and a.attempted_at > now() - interval '1 hour') >= 5 then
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
                  where ic.phone_hash = v_hash and (ic.kind = 'new_customer' or ic.customer_id <> v_uid)) then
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

-- Called once per errand by the lifecycle trigger after it set reward_counted = true.
create or replace function public.voucher_on_counted_delivery(p_errand uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_errand public.errands;
  v_rules public.reward_rules;
  v_counted int;
begin
  select * into v_errand from public.errands as e where e.id = p_errand;
  if v_errand.id is null or v_errand.reward_counted is not true then
    return;
  end if;
  v_rules := public.zone_reward_rules(v_errand.zone_id);
  if v_rules.id is null then
    return;
  end if;

  if not exists (select 1 from public.customer_vouchers as v
                 where v.customer_id = v_errand.customer_id and v.kind = 'come_back' and v.source_errand_id = p_errand) then
    perform public.voucher_issue(v_errand.customer_id, 'come_back', v_rules.come_back_face_centavos, null,
      v_rules.come_back_days, p_errand, null);
  end if;

  select count(*)::int into v_counted
  from public.errands as e where e.customer_id = v_errand.customer_id and e.reward_counted;
  if v_counted > 0 and v_counted % 10 = 0
     and not exists (select 1 from public.customer_vouchers as v
                     where v.customer_id = v_errand.customer_id and v.kind = 'every_tenth' and v.source_errand_id = p_errand) then
    perform public.voucher_issue(v_errand.customer_id, 'every_tenth', v_rules.every_tenth_cap_centavos, null,
      v_rules.every_tenth_days, p_errand, null);
  end if;
end;
$$;

revoke all on function public.voucher_issue(uuid, text, bigint, smallint, int, uuid, uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.voucher_on_counted_delivery(uuid) from public, anon, authenticated, service_role;
revoke all on function public.customer_claim_welcome() from public, anon;
grant execute on function public.customer_claim_welcome() to authenticated;
revoke all on function public.customer_apply_promo_code(text) from public, anon;
grant execute on function public.customer_apply_promo_code(text) to authenticated;
