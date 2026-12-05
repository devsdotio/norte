-- F1.2 — new-customer goods cap and the suspension gate on errand creation
--
-- A rider fronts the cash on a COD Pabili, so a customer who has never had an
-- errand delivered can only ask for a limited amount of goods that way:
--   - kind = 'pabili' and settlement_mode = 'rider_fronts_cod' only (a customer
--     who pays the store, or a Padeliver, puts no rider cash at risk);
--   - the cap and the number of delivered errands that lift it live in
--     payment_settings (defaults ₱300 / 2), changed by ops through
--     admin_set_customer_trust_settings;
--   - "delivered" means errands.status = 'delivered' (cancelled ones never count);
--   - the cap applied is recorded on the errand (errands.goods_cap_centavos,
--     null = no cap) so riders and the receipt check see the same number.
-- A suspended customer (20251206090000) cannot create errands; errands already
-- under way still run to the end.
-- customer_prefund_rider is refused for every customer until prefund
-- verification exists (F6.2).
-- payment_settings.wrong_pin_flag_reports is read by a later F1.2 migration.

-- ---------------------------------------------------------------------------
-- 1. Settings and the errand column
-- ---------------------------------------------------------------------------
alter table public.payment_settings
  add column new_customer_goods_cap_centavos bigint not null default 30000
    check (new_customer_goods_cap_centavos >= 0),
  add column new_customer_until_delivered int not null default 2
    check (new_customer_until_delivered between 0 and 50),
  add column wrong_pin_flag_reports int not null default 2
    check (wrong_pin_flag_reports between 1 and 50);

alter table public.errands
  add column goods_cap_centavos bigint
    check (goods_cap_centavos is null or goods_cap_centavos >= 0);

-- ---------------------------------------------------------------------------
-- 2. admin_set_customer_trust_settings (service role only, web-admin)
-- ---------------------------------------------------------------------------
-- Separate from admin_set_payment_settings so that function's signature and
-- callers stay unchanged.
create or replace function public.admin_set_customer_trust_settings(
  p_admin_id uuid,
  p_goods_cap_centavos bigint,
  p_until_delivered int,
  p_wrong_pin_flag_reports int
)
returns public.payment_settings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.payment_settings;
begin
  perform public.assert_admin_actor(p_admin_id);

  if p_goods_cap_centavos is null or p_goods_cap_centavos < 0 then
    raise exception 'The new-customer limit cannot be below zero.' using errcode = '22023';
  end if;
  if p_until_delivered is null or p_until_delivered not between 0 and 50 then
    raise exception 'The number of delivered errands must be between 0 and 50.' using errcode = '22023';
  end if;
  if p_wrong_pin_flag_reports is null or p_wrong_pin_flag_reports not between 1 and 50 then
    raise exception 'The wrong-pin report count must be between 1 and 50.' using errcode = '22023';
  end if;

  update public.payment_settings
  set new_customer_goods_cap_centavos = p_goods_cap_centavos,
      new_customer_until_delivered = p_until_delivered,
      wrong_pin_flag_reports = p_wrong_pin_flag_reports,
      updated_by = p_admin_id,
      updated_at = now()
  where id
  returning * into v_row;

  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. customer_order_gate — internal, called by the errand-creating RPCs
-- ---------------------------------------------------------------------------
-- Raises if the customer is suspended or a new customer's COD Pabili budget is
-- over the cap; returns the cap to record on the errand (null = none applies).
create or replace function public.customer_order_gate(
  p_customer_id uuid,
  p_kind text,
  p_settlement_mode text,
  p_goods_centavos bigint
)
returns bigint
language plpgsql
stable
set search_path = ''
as $$
declare
  v_cap bigint;
  v_until int;
  v_delivered int;
  v_cap_text text;
begin
  if exists (
    select 1 from public.profiles as p
    where p.id = p_customer_id and p.customer_status = 'suspended'
  ) then
    raise exception 'Your account is on hold. Contact Norte support.';
  end if;

  -- Nothing verifies a prefund yet (F6.2) and door settlement collects no goods
  -- on this mode, so a rider who bought the goods would never be repaid. Refused
  -- for every customer, new or not, until F6.2 lands.
  if p_settlement_mode = 'customer_prefund_rider' then
    raise exception 'This payment option isn''t available yet.';
  end if;

  if p_kind is distinct from 'pabili' or p_settlement_mode is distinct from 'rider_fronts_cod' then
    return null;
  end if;

  select s.new_customer_goods_cap_centavos, s.new_customer_until_delivered
  into v_cap, v_until
  from public.payment_settings as s
  where s.id;

  if v_cap is null or coalesce(v_until, 0) = 0 then
    return null;
  end if;

  -- Stops counting at v_until: a long history costs no more than a new one.
  select count(*)::int into v_delivered
  from (
    select 1 from public.errands as e
    where e.customer_id = p_customer_id and e.status = 'delivered'
    limit v_until
  ) as d;

  if v_delivered >= v_until then
    return null;
  end if;

  if coalesce(p_goods_centavos, 0) > v_cap then
    -- Whole pesos print without decimals ("₱300"), others with two ("₱300.50").
    v_cap_text := '₱' || case
      when v_cap % 100 = 0 then to_char(v_cap / 100, 'FM999,999,990')
      else to_char(v_cap / 100.0, 'FM999,999,990.00')
    end;
    raise exception 'New customers can order up to % of items with cash on delivery until % % delivered. Choose ''I''ll pay the store myself'' to order more.',
      v_cap_text,
      v_until,
      case when v_until = 1 then 'errand is' else 'errands are' end;
  end if;

  return v_cap;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. create_errand (body from 20251127160000; service role only since 20251204180000)
-- ---------------------------------------------------------------------------
create or replace function public.create_errand(
  p_zone_slug text,
  p_kind text,
  p_settlement_mode text,
  p_estimated_goods_centavos bigint,
  p_dropoff_landmark text,
  p_description text default null,
  p_category text default null,
  p_pickup_hint text default null,
  p_cargo_size text default null,
  p_requires_advance_payment boolean default false
)
returns public.errands
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer_id uuid := auth.uid();
  v_zone_id uuid;
  v_delivery_fee bigint := 5500;
  v_row public.errands;
  v_goods_cap bigint;
begin
  if v_customer_id is null then
    raise exception 'not authenticated';
  end if;

  select z.id, z.delivery_fee_base_centavos into v_zone_id, v_delivery_fee
  from public.service_zones as z
  where z.slug = p_zone_slug and z.enabled = true;

  if v_zone_id is null then
    raise exception 'zone not found or disabled';
  end if;

  if p_kind not in ('pabili', 'padeliver') then
    raise exception 'invalid kind';
  end if;

  if p_kind = 'padeliver' and p_settlement_mode != 'customer_paid_seller' then
    raise exception 'padeliver requires customer_paid_seller';
  end if;

  if p_kind = 'pabili' and p_estimated_goods_centavos <= 0 then
    raise exception 'estimated goods required for pabili';
  end if;

  -- F1.2: suspended customers are refused; new customers' COD Pabili is capped.
  v_goods_cap := public.customer_order_gate(
    v_customer_id, p_kind, p_settlement_mode, p_estimated_goods_centavos
  );

  insert into public.errands (
    zone_id,
    customer_id,
    kind,
    status,
    settlement_mode,
    estimated_goods_centavos,
    delivery_fee_centavos,
    description,
    category,
    pickup_hint,
    dropoff_landmark,
    cargo_size,
    requires_advance_payment,
    goods_cap_centavos
  )
  values (
    v_zone_id,
    v_customer_id,
    p_kind,
    'awaiting_rider',
    p_settlement_mode,
    case when p_kind = 'padeliver' then 0 else p_estimated_goods_centavos end,
    v_delivery_fee,
    p_description,
    p_category,
    p_pickup_hint,
    p_dropoff_landmark,
    p_cargo_size,
    coalesce(p_requires_advance_payment, false),
    v_goods_cap
  )
  returning * into v_row;

  perform public.log_errand_status_event(v_row.id, null, 'awaiting_rider', v_customer_id);
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. create_errand_v2 (body from 20251204180000)
-- ---------------------------------------------------------------------------
create or replace function public.create_errand_v2(
  p_quote_id uuid,
  p_settlement_mode text,
  p_estimated_goods_centavos bigint,
  p_dropoff_landmark text,
  p_description text default null,
  p_category text default null,
  p_pickup_hint text default null,
  p_cargo_size text default null,
  p_requires_advance_payment boolean default false
)
returns public.errands
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer_id uuid := auth.uid();
  v_quote public.delivery_quotes;
  v_row public.errands;
  v_service_fee bigint := 0;
  v_goods_cap bigint;
begin
  if v_customer_id is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  perform public.ensure_user_profile();

  -- Lock the quote: two taps on "Order" cannot both use it.
  select * into v_quote from public.delivery_quotes as q
  where q.id = p_quote_id and q.customer_id = v_customer_id and q.rider_id is null
  for update;
  if not found then
    raise exception 'That fee quote was not found. Check the fee again.';
  end if;
  if v_quote.used_at is not null then
    raise exception 'That fee quote was already used. Check the fee again.';
  end if;
  if v_quote.expires_at < now() then
    raise exception 'That fee quote expired. Check the fee again.';
  end if;

  if not exists (select 1 from public.service_zones as z where z.id = v_quote.zone_id and z.enabled) then
    raise exception 'This zone is not taking orders right now.';
  end if;

  if v_quote.kind = 'padeliver' and p_settlement_mode is distinct from 'customer_paid_seller' then
    raise exception 'padeliver requires customer_paid_seller';
  end if;
  if v_quote.kind = 'pabili' and coalesce(p_estimated_goods_centavos, 0) <= 0 then
    raise exception 'estimated goods required for pabili';
  end if;

  -- ADR-029: the order's budget must give the service fee the customer was quoted.
  if v_quote.kind = 'pabili' then
    select public.service_fee_for_goods(f.service_fee_bands, p_estimated_goods_centavos)
    into v_service_fee
    from public.zone_fare_config as f where f.id = v_quote.fare_config_id;
    v_service_fee := coalesce(v_service_fee, 0);
    if v_service_fee <> v_quote.service_fee_centavos then
      raise exception 'Your budget changes the service fee. Check the fee again.';
    end if;
  end if;

  -- F1.2: suspended customers are refused; new customers' COD Pabili is capped.
  v_goods_cap := public.customer_order_gate(
    v_customer_id, v_quote.kind, p_settlement_mode, p_estimated_goods_centavos
  );

  update public.delivery_quotes set used_at = now() where id = v_quote.id;

  insert into public.errands (
    zone_id, customer_id, kind, status, settlement_mode, estimated_goods_centavos,
    delivery_fee_centavos, description, category, pickup_hint, dropoff_landmark, cargo_size,
    requires_advance_payment, pickup_location, dropoff_location, distance_meters, fare_basis,
    fare_config_id, quote_id, service_fee_centavos, goods_cap_centavos
  )
  values (
    v_quote.zone_id, v_customer_id, v_quote.kind, 'awaiting_rider', p_settlement_mode,
    case when v_quote.kind = 'padeliver' then 0 else p_estimated_goods_centavos end,
    v_quote.fee_centavos, p_description, p_category, p_pickup_hint, p_dropoff_landmark,
    p_cargo_size, coalesce(p_requires_advance_payment, false), v_quote.pickup_location,
    v_quote.dropoff_location, v_quote.distance_meters, v_quote.fare_basis,
    v_quote.fare_config_id, v_quote.id, v_service_fee, v_goods_cap
  )
  returning * into v_row;

  perform public.log_errand_status_event(v_row.id, null, 'awaiting_rider', v_customer_id);
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Grants (create_errand / create_errand_v2 keep theirs: create or replace
--    leaves privileges as they were)
-- ---------------------------------------------------------------------------
-- Internal, like assert_admin_actor: only the definer RPCs above call it.
revoke all on function public.customer_order_gate(uuid, text, text, bigint)
  from public, anon, authenticated, service_role;

revoke all on function public.admin_set_customer_trust_settings(uuid, bigint, int, int)
  from public, anon, authenticated;
grant execute on function public.admin_set_customer_trust_settings(uuid, bigint, int, int) to service_role;
