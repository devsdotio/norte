-- F9.1 audit fixes (2026-12-23, developer: "fix all the voucher audit findings"). Redefinitions only; grants are kept.
--
--   customer_claim_welcome      new accounts only: nothing once the customer has a delivered order
--   customer_apply_promo_code   a code tried before it (or its campaign) starts says so and isn't a wrong try
--   rider_errand_discount       also answers a rider holding an open Fastest rider offer (cash + credit before accepting)

set local lock_timeout = '5s';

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
  -- New accounts only (spec 2026-12-07): someone with a delivered order already knows Norte.
  if exists (select 1 from public.errands as e where e.customer_id = v_uid and e.status = 'delivered') then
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

  if v_promo.disabled_at is not null or now() >= v_promo.ends_at
     or v_promo.uses_count >= v_promo.max_uses
     or (v_promo.campaign_id is not null and not exists (
       select 1 from public.reward_campaigns as rc
       where rc.id = v_promo.campaign_id and now() < rc.ends_at
         and coalesce(v_promo.percent_off, 0) <= rc.max_percent_off)) then
    insert into public.promo_code_attempts (customer_id, ok) values (v_uid, false);
    return query select null::uuid, null::bigint, null::smallint, null::timestamptz, 'This promo has ended'::text;
    return;
  end if;

  -- A real code, only early: say so, and don't count it as a wrong try.
  if now() < v_promo.starts_at
     or exists (select 1 from public.reward_campaigns as rc where rc.id = v_promo.campaign_id and now() < rc.starts_at) then
    return query select null::uuid, null::bigint, null::smallint, null::timestamptz,
      'This promo hasn''t started yet. Try again when it does.'::text;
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

create or replace function public.rider_errand_discount(p_errand_id uuid)
returns bigint
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.errands as e where e.id = p_errand_id and e.rider_id = auth.uid())
     and not exists (
       select 1 from public.job_offers as o join public.errands as e on e.id = o.job_id
       where o.job_kind = 'errand' and o.job_id = p_errand_id and o.rider_id = auth.uid()
         and o.status = 'open' and o.expires_at > now() and e.status = 'awaiting_rider') then
    return 0;
  end if;
  return coalesce((
    select coalesce(v.applied_centavos, public.errand_voucher_discount(p_errand_id))
    from public.customer_vouchers as v
    where v.errand_id = p_errand_id and v.status in ('reserved', 'spent')
  ), 0);
end;
$$;
