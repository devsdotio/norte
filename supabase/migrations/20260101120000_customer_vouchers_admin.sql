-- F9.1 / ADR-039 — voucher expiry and the ops functions behind web-admin → Promos.
--
--   expire_customer_vouchers   internal · pg_cron every 15 min: issued + past expiry → expired, budget released.
--                                         A reserved voucher is never expired: it was promised to an order.
--   admin_*                    service  · web-admin (service role) passes the signed-in admin's id, as the other admin_*.
--
-- Ops can't issue a voucher to a named customer (no "sorry vouchers": a scam path). Every code, campaign and void
-- records who did it.

set local lock_timeout = '5s';

create or replace function public.expire_customer_vouchers()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  with gone as (
    update public.customer_vouchers
    set status = 'expired'
    where status = 'issued' and expires_at <= now()
    returning budget_month, face_centavos
  ), per_month as (
    select budget_month, sum(face_centavos) as face, count(*) as n from gone group by budget_month
  ), released as (
    update public.reward_budget_months as b
    set committed_centavos = greatest(0, b.committed_centavos - pm.face), updated_at = now()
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
    come_back_days, every_tenth_cap_centavos, every_tenth_days, min_goods_centavos, pair_daily_limit, created_by)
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
  update public.reward_budget_months set limit_centavos = p_limit_centavos, updated_at = now()
  where month = v_month returning * into v_row;
  return v_row;
end;
$$;

create or replace function public.admin_upsert_campaign(
  p_admin_id uuid,
  p_id uuid,
  p_name text,
  p_starts timestamptz,
  p_ends timestamptz,
  p_max_percent_off smallint
)
returns public.reward_campaigns
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.reward_campaigns;
begin
  perform public.assert_admin_profile(p_admin_id, null);
  if p_max_percent_off is null or p_max_percent_off < 1 or p_max_percent_off > 50 then
    raise exception 'A holiday campaign can give at most 50%% off.' using errcode = '22023';
  end if;
  if p_starts is null or p_ends is null or p_ends <= p_starts then
    raise exception 'The campaign must end after it starts.' using errcode = '22023';
  end if;
  if exists (select 1 from public.reward_campaigns as c
             where c.id is distinct from p_id and c.starts_at < p_ends and p_starts < c.ends_at) then
    raise exception 'Another campaign already runs in those dates.' using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.reward_campaigns (name, starts_at, ends_at, max_percent_off, created_by)
    values (trim(p_name), p_starts, p_ends, p_max_percent_off, p_admin_id)
    returning * into v_row;
  else
    if exists (select 1 from public.promo_codes as pc
               where pc.campaign_id = p_id and pc.disabled_at is null and pc.percent_off > p_max_percent_off) then
      raise exception using errcode = '22023',
        message = 'Codes in this campaign give more than ' || p_max_percent_off || '% off. Turn them off first.';
    end if;
    update public.reward_campaigns
    set name = trim(p_name), starts_at = p_starts, ends_at = p_ends, max_percent_off = p_max_percent_off
    where id = p_id
    returning * into v_row;
    if v_row.id is null then
      raise exception 'Campaign not found.';
    end if;
  end if;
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

create or replace function public.admin_disable_promo_code(p_admin_id uuid, p_id uuid)
returns public.promo_codes
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.promo_codes;
begin
  perform public.assert_admin_profile(p_admin_id, null);
  update public.promo_codes set disabled_at = coalesce(disabled_at, now()) where id = p_id returning * into v_row;
  if v_row.id is null then
    raise exception 'Promo code not found.';
  end if;
  return v_row;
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
  update public.customer_vouchers
  set status = 'void', void_reason = trim(p_reason), voided_by = p_admin_id, voided_at = now()
  where id = p_id and status = 'issued'
  returning * into v_row;
  if v_row.id is null then
    raise exception 'Only an unused voucher can be voided.' using errcode = '22023';
  end if;
  update public.reward_budget_months
  set committed_centavos = greatest(0, committed_centavos - v_row.face_centavos), updated_at = now()
  where month = v_row.budget_month;
  return v_row;
end;
$$;

create or replace function public.admin_search_vouchers(
  p_admin_id uuid,
  p_query text default null,
  p_status text default null,
  p_limit int default 50
)
returns table (
  id uuid, customer_id uuid, customer_name text, customer_phone text, kind text, status text,
  face_centavos bigint, percent_off smallint, applied_centavos bigint, promo_code text, errand_id uuid,
  issued_at timestamptz, expires_at timestamptz, reserved_at timestamptz, spent_at timestamptz,
  released_at timestamptz, voided_at timestamptz, void_reason text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_q text := nullif(trim(coalesce(p_query, '')), '');
begin
  perform public.assert_admin_profile(p_admin_id, null);
  return query
  select v.id, v.customer_id, p.display_name, u.phone::text, v.kind, v.status, v.face_centavos, v.percent_off,
         v.applied_centavos, c.code, v.errand_id, v.issued_at, v.expires_at, v.reserved_at, v.spent_at,
         v.released_at, v.voided_at, v.void_reason
  from public.customer_vouchers as v
  join public.profiles as p on p.id = v.customer_id
  left join auth.users as u on u.id = v.customer_id
  left join public.promo_codes as c on c.id = v.source_promo_code_id
  where (p_status is null or v.status = p_status)
    and (v_q is null
         or p.display_name ilike '%' || v_q || '%'
         or u.phone like '%' || regexp_replace(v_q, '\D', '', 'g') || '%' and regexp_replace(v_q, '\D', '', 'g') <> ''
         or c.code = upper(regexp_replace(v_q, '[\s-]', '', 'g'))
         or v.errand_id::text = v_q
         or v.id::text = v_q)
  order by v.issued_at desc
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;

-- Month totals, budget, and the abuse signals ops reviews (nothing is automatic).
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

revoke all on function public.expire_customer_vouchers() from public, anon, authenticated, service_role;
revoke all on function public.admin_set_reward_rules(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.admin_set_reward_budget(uuid, date, bigint) from public, anon, authenticated;
revoke all on function public.admin_upsert_campaign(uuid, uuid, text, timestamptz, timestamptz, smallint) from public, anon, authenticated;
revoke all on function public.admin_create_promo_code(uuid, bigint, int, boolean, timestamptz, timestamptz, smallint, uuid, smallint) from public, anon, authenticated;
revoke all on function public.admin_disable_promo_code(uuid, uuid) from public, anon, authenticated;
revoke all on function public.admin_void_voucher(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.admin_search_vouchers(uuid, text, text, int) from public, anon, authenticated;
revoke all on function public.admin_reward_report(uuid, date) from public, anon, authenticated;
grant execute on function public.admin_set_reward_rules(uuid, uuid, jsonb) to service_role;
grant execute on function public.admin_set_reward_budget(uuid, date, bigint) to service_role;
grant execute on function public.admin_upsert_campaign(uuid, uuid, text, timestamptz, timestamptz, smallint) to service_role;
grant execute on function public.admin_create_promo_code(uuid, bigint, int, boolean, timestamptz, timestamptz, smallint, uuid, smallint) to service_role;
grant execute on function public.admin_disable_promo_code(uuid, uuid) to service_role;
grant execute on function public.admin_void_voucher(uuid, uuid, text) to service_role;
grant execute on function public.admin_search_vouchers(uuid, text, text, int) to service_role;
grant execute on function public.admin_reward_report(uuid, date) to service_role;

do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron not enabled — enable it, then re-run this block';
    return;
  end if;
  perform cron.unschedule(jobid) from cron.job where jobname = 'expire-customer-vouchers';
  perform cron.schedule('expire-customer-vouchers', '*/15 * * * *', 'select public.expire_customer_vouchers();');
end;
$$;
