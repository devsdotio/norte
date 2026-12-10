-- P6 — fare guards (ADR-031) and the Pabili service fee (ADR-029).
--
--   short trips       store / pickup and drop-off closer than 150 m price as a 0 m
--                     trip (pricing_meters), in quote_delivery and quote_rider_fees
--   service fee       zone_fare_config.service_fee_bands (versioned with the fare);
--                     quote_delivery prices it from the item budget, create_errand_v2
--                     refuses a budget that changes it, the errand keeps it, the door
--                     total and the settlement include it; at the receipt it is re-priced
--                     from what was bought, never down. 100% to the rider; the 12%
--                     commission stays on the delivery fee only. Default: no bands (₱0).
--   no quote, no errand  create_errand (no quote) is no longer callable by apps;
--                     create_errand_v2 is the only way in. service_role keeps it.
-- Bodies are otherwise unchanged from the migrations noted on each function.

-- ---------------------------------------------------------------------------
-- 1. Columns
-- ---------------------------------------------------------------------------
-- Adding a column does not fire the append-only trigger; old versions get [] (₱0).
alter table public.zone_fare_config
  add column if not exists service_fee_bands jsonb not null default '[]'::jsonb
    check (jsonb_typeof(service_fee_bands) = 'array');
grant select (service_fee_bands) on table public.zone_fare_config to authenticated;

alter table public.delivery_quotes
  add column if not exists goods_centavos bigint not null default 0 check (goods_centavos >= 0),
  add column if not exists service_fee_centavos bigint not null default 0 check (service_fee_centavos >= 0);

alter table public.errands
  add column if not exists service_fee_centavos bigint not null default 0 check (service_fee_centavos >= 0);

alter table public.errand_settlements
  add column if not exists service_fee_centavos bigint not null default 0 check (service_fee_centavos >= 0);

-- ---------------------------------------------------------------------------
-- 2. Pricing helpers (mirror pricingMeters / serviceFeeCentavos in @norte/shared)
-- ---------------------------------------------------------------------------
create or replace function public.pricing_meters(p_meters integer)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case when p_meters is null then null when p_meters < 150 then 0 else p_meters end;
$$;

create or replace function public.service_fee_for_goods(p_bands jsonb, p_goods_centavos bigint)
returns bigint
language sql
immutable
set search_path = ''
as $$
  -- The fee of the highest band the budget is over; 0 under the first or with no bands.
  select coalesce((
    select (b ->> 'fee_centavos')::bigint
    from jsonb_array_elements(coalesce(p_bands, '[]'::jsonb)) as b
    where coalesce(p_goods_centavos, 0) > (b ->> 'over_centavos')::bigint
    order by (b ->> 'over_centavos')::bigint desc
    limit 1
  ), 0)::bigint;
$$;

-- Internal like the other pricing helpers; definer RPCs call them as the owner.
revoke all on function public.pricing_meters(integer) from public, anon, authenticated;
revoke all on function public.service_fee_for_goods(jsonb, bigint) from public, anon, authenticated;
grant execute on function public.pricing_meters(integer) to service_role;
grant execute on function public.service_fee_for_goods(jsonb, bigint) to service_role;

-- ---------------------------------------------------------------------------
-- 3. Ops sets service fee bands with the fare (body from 20251204090000)
-- ---------------------------------------------------------------------------
create or replace function public.admin_set_zone_fare(
  p_admin_id uuid,
  p_zone_id uuid,
  p_config jsonb,
  p_note text default null
)
returns public.zone_fare_config
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_model text := p_config ->> 'pricing_model';
  v_bands jsonb := coalesce(p_config -> 'bands', '[]'::jsonb);
  v_service_bands jsonb := coalesce(p_config -> 'service_fee_bands', '[]'::jsonb);
  v_over numeric;
  v_prev_over numeric := -1;
  v_key text;
  v_max_distance integer;
  v_prev integer := 0;
  v_band jsonb;
  v_up numeric;
  v_fee numeric;
  v_row public.zone_fare_config;
begin
  perform public.assert_admin_profile(p_admin_id, null);

  -- One change per zone at a time, so the zone fee and the newest version agree.
  perform 1 from public.service_zones as z where z.id = p_zone_id for update;
  if not found then
    raise exception 'Zone not found.';
  end if;

  if p_config is null or jsonb_typeof(p_config) is distinct from 'object' then
    raise exception 'Send the fare as an object.';
  end if;
  if v_model is null or v_model not in ('flat', 'per_km', 'bands') then
    raise exception 'Choose a pricing model.';
  end if;
  if p_config ->> 'distance_basis' is not null
     and p_config ->> 'distance_basis' not in ('store_to_dropoff', 'rider_store_dropoff') then
    raise exception 'Choose how distance is measured.';
  end if;

  -- Every number must be a whole JSON number; required ones must be present.
  foreach v_key in array array[
    'base_fee_centavos', 'included_meters', 'per_km_centavos', 'min_fee_centavos',
    'max_fee_centavos', 'rounding_step_centavos', 'max_distance_meters',
    'no_store_fee_centavos', 'road_factor_permille'
  ] loop
    if p_config -> v_key is null or jsonb_typeof(p_config -> v_key) = 'null' then
      if v_key = 'base_fee_centavos' then
        raise exception 'Enter the base fee.';
      elsif v_key = 'no_store_fee_centavos' then
        raise exception 'Enter the fee for Pabili with any nearby store.';
      end if;
    elsif jsonb_typeof(p_config -> v_key) <> 'number'
          or (p_config ->> v_key)::numeric <> trunc((p_config ->> v_key)::numeric)
          or (p_config ->> v_key)::numeric not between 0 and 1000000 then
      raise exception '% must be a whole number from 0 to 1,000,000.', v_key;
    end if;
  end loop;

  if jsonb_typeof(v_bands) is distinct from 'array' then
    raise exception 'Bands must be a list.';
  end if;

  if v_model = 'bands' then
    if jsonb_array_length(v_bands) not between 1 and 10 then
      raise exception 'Add 1 to 10 bands.';
    end if;
    for v_band in select * from jsonb_array_elements(v_bands) loop
      -- Types first, casts after: no raw cast error ever reaches ops.
      if jsonb_typeof(v_band) is distinct from 'object'
         or jsonb_typeof(v_band -> 'up_to_meters') is distinct from 'number'
         or jsonb_typeof(v_band -> 'fee_centavos') is distinct from 'number' then
        raise exception 'Each band needs a distance and a fee.';
      end if;
      v_up := (v_band ->> 'up_to_meters')::numeric;
      v_fee := (v_band ->> 'fee_centavos')::numeric;
      if v_up <> trunc(v_up) or v_fee <> trunc(v_fee)
         or v_up not between 1 and 100000 or v_fee not between 0 and 1000000
         or v_up <= v_prev then
        raise exception 'Each band needs a larger distance than the one before, and a fee up to ₱10,000.';
      end if;
      v_prev := v_up::integer;
    end loop;
    v_max_distance := coalesce((p_config ->> 'max_distance_meters')::numeric::integer, 20000);
    if v_prev < v_max_distance then
      raise exception 'The last band must reach the maximum distance.';
    end if;
  elsif jsonb_array_length(v_bands) > 0 then
    raise exception 'Bands are only used by the distance-bands model.';
  end if;

  -- Pabili service fee by item budget (ADR-029): ascending "over", fee ₱0–₱1,000.
  if jsonb_typeof(v_service_bands) is distinct from 'array' then
    raise exception 'Service fee bands must be a list.';
  end if;
  if jsonb_array_length(v_service_bands) > 10 then
    raise exception 'Use at most 10 service fee bands.';
  end if;
  for v_band in select * from jsonb_array_elements(v_service_bands) loop
    if jsonb_typeof(v_band) is distinct from 'object'
       or jsonb_typeof(v_band -> 'over_centavos') is distinct from 'number'
       or jsonb_typeof(v_band -> 'fee_centavos') is distinct from 'number' then
      raise exception 'Each service fee band needs a budget and a fee.';
    end if;
    v_over := (v_band ->> 'over_centavos')::numeric;
    v_fee := (v_band ->> 'fee_centavos')::numeric;
    if v_over <> trunc(v_over) or v_over not between 0 and 10000000 then
      raise exception 'Each band starts at a budget from ₱0 to ₱100,000.';
    end if;
    if v_fee <> trunc(v_fee) or v_fee not between 0 and 100000 then
      raise exception 'Each service fee is from ₱0 to ₱1,000.';
    end if;
    if v_over <= v_prev_over then
      raise exception 'Each band must start at a larger budget than the one before.';
    end if;
    v_prev_over := v_over;
  end loop;

  -- Column checks enforce the remaining ranges; the admin UI validates the
  -- same rules first (validateFareConfig).
  insert into public.zone_fare_config (
    zone_id, pricing_model, base_fee_centavos, included_meters, per_km_centavos, bands,
    min_fee_centavos, max_fee_centavos, rounding_step_centavos, max_distance_meters,
    distance_basis, no_store_fee_centavos, road_factor_permille, service_fee_bands, note, created_by
  )
  values (
    p_zone_id,
    v_model,
    (p_config ->> 'base_fee_centavos')::numeric::bigint,
    coalesce((p_config ->> 'included_meters')::numeric::integer, 0),
    coalesce((p_config ->> 'per_km_centavos')::numeric::bigint, 0),
    case when v_model = 'bands' then (
      select jsonb_agg(jsonb_build_object(
        'up_to_meters', (b ->> 'up_to_meters')::numeric::integer,
        'fee_centavos', (b ->> 'fee_centavos')::numeric::bigint))
      from jsonb_array_elements(v_bands) as b
    ) else '[]'::jsonb end,
    coalesce((p_config ->> 'min_fee_centavos')::numeric::bigint, 0),
    (p_config ->> 'max_fee_centavos')::numeric::bigint,
    coalesce((p_config ->> 'rounding_step_centavos')::numeric::bigint, 100),
    coalesce((p_config ->> 'max_distance_meters')::numeric::integer, 20000),
    coalesce(p_config ->> 'distance_basis', 'store_to_dropoff'),
    (p_config ->> 'no_store_fee_centavos')::numeric::bigint,
    coalesce((p_config ->> 'road_factor_permille')::numeric::integer, 1300),
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'over_centavos', (b ->> 'over_centavos')::numeric::bigint,
        'fee_centavos', (b ->> 'fee_centavos')::numeric::bigint))
      from jsonb_array_elements(v_service_bands) as b
    ), '[]'::jsonb),
    nullif(btrim(coalesce(p_note, '')), ''),
    p_admin_id
  )
  returning * into v_row;

  -- create_errand charges this until distance quotes ship (step 3): the fee for
  -- the shortest distance, never a raw base of 0 from a bands config.
  update public.service_zones
  set delivery_fee_base_centavos = public.fare_for_config(v_row, 0), updated_at = now()
  where id = p_zone_id;

  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Quote (body from 20251204100000; one new trailing parameter)
-- ---------------------------------------------------------------------------
drop function if exists public.quote_delivery(
  text, text, double precision, double precision, double precision, double precision
);
create or replace function public.quote_delivery(
  p_zone_slug text,
  p_kind text,
  p_dropoff_lng double precision,
  p_dropoff_lat double precision,
  p_pickup_lng double precision default null,
  p_pickup_lat double precision default null,
  p_estimated_goods_centavos bigint default null
)
returns public.delivery_quotes
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer_id uuid := auth.uid();
  v_zone public.service_zones;
  v_fare public.zone_fare_config;
  v_dropoff extensions.geography := public.point_or_null(p_dropoff_lng, p_dropoff_lat);
  v_pickup extensions.geography := public.point_or_null(p_pickup_lng, p_pickup_lat);
  v_meters integer;
  v_fee bigint;
  v_row public.delivery_quotes;
begin
  if v_customer_id is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  perform public.ensure_user_profile();
  perform public.assert_quote_rate(v_customer_id);

  if p_kind is null or p_kind not in ('pabili', 'padeliver') then
    raise exception 'invalid kind';
  end if;

  select * into v_zone from public.service_zones as z
  where z.slug = p_zone_slug and z.enabled;
  if not found then
    raise exception 'zone not found or disabled';
  end if;

  if v_dropoff is null then
    raise exception 'Pin the drop-off on the map.';
  end if;
  if not extensions.ST_Covers(v_zone.boundary, v_dropoff) then
    raise exception 'The drop-off is outside % — we can''t deliver there yet.', v_zone.name;
  end if;
  if v_pickup is null and p_kind = 'padeliver' then
    raise exception 'Pin the pickup on the map.';
  end if;
  if v_pickup is not null and not extensions.ST_Covers(v_zone.boundary, v_pickup) then
    raise exception 'The pickup is outside % — we can''t deliver there yet.', v_zone.name;
  end if;

  v_fare := public.zone_current_fare(v_zone.id);
  if v_fare.id is null then
    raise exception 'no fare is set for this zone';
  end if;

  if v_pickup is null then
    -- Pabili, "any nearby store": no distance to measure.
    v_fee := v_fare.no_store_fee_centavos;
  else
    v_meters := public.estimate_road_meters(v_pickup, v_dropoff, v_fare.road_factor_permille);
    -- ADR-031: pins closer than 150 m price as the zone's shortest trip.
    v_fee := public.fare_for_config(v_fare, public.pricing_meters(v_meters));
    if v_fee is null then
      raise exception 'That''s farther than we deliver in % (up to % km).',
        v_zone.name, round(v_fare.max_distance_meters / 1000.0, 1);
    end if;
  end if;

  if p_estimated_goods_centavos is not null and p_estimated_goods_centavos < 0 then
    raise exception 'Enter the item budget in pesos.';
  end if;

  insert into public.delivery_quotes (
    customer_id, zone_id, kind, pickup_location, dropoff_location, distance_meters,
    distance_source, fare_config_id, fare_basis, fee_centavos, expires_at,
    goods_centavos, service_fee_centavos
  )
  values (
    v_customer_id, v_zone.id, p_kind, v_pickup, v_dropoff, v_meters,
    case when v_pickup is null then 'none' else 'estimate' end,
    v_fare.id,
    -- Without a store pin there is no rider leg to add.
    case when v_pickup is null then 'store_to_dropoff' else v_fare.distance_basis end,
    v_fee, now() + interval '10 minutes',
    case when p_kind = 'pabili' then coalesce(p_estimated_goods_centavos, 0) else 0 end,
    -- ADR-029: Pabili service fee by item budget; Padeliver has none.
    case when p_kind = 'pabili'
      then public.service_fee_for_goods(v_fare.service_fee_bands, coalesce(p_estimated_goods_centavos, 0))
      else 0 end
  )
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.quote_delivery(
  text, text, double precision, double precision, double precision, double precision, bigint
) from public, anon;
grant execute on function public.quote_delivery(
  text, text, double precision, double precision, double precision, double precision, bigint
) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Order from the quote (body from 20251204100000)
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

  update public.delivery_quotes set used_at = now() where id = v_quote.id;

  insert into public.errands (
    zone_id, customer_id, kind, status, settlement_mode, estimated_goods_centavos,
    delivery_fee_centavos, description, category, pickup_hint, dropoff_landmark, cargo_size,
    requires_advance_payment, pickup_location, dropoff_location, distance_meters, fare_basis,
    fare_config_id, quote_id, service_fee_centavos
  )
  values (
    v_quote.zone_id, v_customer_id, v_quote.kind, 'awaiting_rider', p_settlement_mode,
    case when v_quote.kind = 'padeliver' then 0 else p_estimated_goods_centavos end,
    v_quote.fee_centavos, p_description, p_category, p_pickup_hint, p_dropoff_landmark,
    p_cargo_size, coalesce(p_requires_advance_payment, false), v_quote.pickup_location,
    v_quote.dropoff_location, v_quote.distance_meters, v_quote.fare_basis,
    v_quote.fare_config_id, v_quote.id, v_service_fee
  )
  returning * into v_row;

  perform public.log_errand_status_event(v_row.id, null, 'awaiting_rider', v_customer_id);
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Rider basis (body from 20251204170000)
-- ---------------------------------------------------------------------------
create or replace function public.quote_rider_fees(p_errand_id uuid)
returns setof public.delivery_quotes
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer_id uuid := auth.uid();
  v_errand public.errands;
  v_fare public.zone_fare_config;
  v_zone_slug text;
begin
  if v_customer_id is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  select * into v_errand from public.errands as e
  where e.id = p_errand_id and e.customer_id = v_customer_id
  for update;
  if not found then
    raise exception 'errand not found';
  end if;
  if v_errand.status <> 'awaiting_rider' then
    raise exception 'errand not awaiting rider';
  end if;
  if v_errand.fare_basis is distinct from 'rider_store_dropoff' then
    raise exception 'This errand''s fee does not depend on the rider.';
  end if;

  -- A refresh every few seconds is fine; a loop is not (counts calls, not riders).
  if v_errand.rider_fees_quoted_at > now() - interval '3 seconds' then
    raise exception 'Wait a moment before refreshing the rider list again.' using errcode = '54000';
  end if;
  update public.errands set rider_fees_quoted_at = now() where id = v_errand.id;

  select * into v_fare from public.zone_fare_config where id = v_errand.fare_config_id;
  select z.slug into v_zone_slug from public.service_zones as z where z.id = v_errand.zone_id;

  -- Same eligibility as the normal rider list, from the store, fresh positions only.
  return query
  insert into public.delivery_quotes (
    customer_id, zone_id, kind, pickup_location, dropoff_location, distance_meters,
    distance_source, fare_config_id, fare_basis, fee_centavos, errand_id, rider_id,
    rider_leg_meters, expires_at
  )
  with riders as materialized (
    -- Filter first, price after: a rider who is filtered out is never priced.
    select m.rider_id,
           public.estimate_road_meters(pr.last_location, v_errand.pickup_location, v_fare.road_factor_permille) as leg_meters
    from public.match_riders_nearby(
      v_zone_slug,
      extensions.ST_X(v_errand.pickup_location::extensions.geometry),
      extensions.ST_Y(v_errand.pickup_location::extensions.geometry),
      v_errand.kind, v_errand.settlement_mode, v_errand.estimated_goods_centavos
    ) as m
    join public.rider_presence as pr on pr.rider_id = m.rider_id
    where pr.last_location is not null
      and pr.last_location_at > now() - interval '5 minutes'
  ),
  priced as materialized (
    select r.rider_id, r.leg_meters,
           -- ADR-031: a store leg under 150 m counts as 0 m, as in quote_delivery.
           public.fare_for_config(v_fare, public.pricing_meters(v_errand.distance_meters) + r.leg_meters) as fee
    from riders as r
  )
  select
    v_customer_id, v_errand.zone_id, v_errand.kind, v_errand.pickup_location,
    v_errand.dropoff_location, v_errand.distance_meters + p.leg_meters, 'estimate',
    v_fare.id, 'rider_store_dropoff', p.fee, v_errand.id, p.rider_id, p.leg_meters,
    now() + interval '10 minutes'
  from priced as p
  where p.fee is not null -- beyond the longest delivery: that rider is not offered
    -- ADR-028: the rider's credit covers the commission on their own fee.
    and public.rider_credit_available_centavos(p.rider_id) >= public.commission_for_delivery_fee(p.fee)
  returning *;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6b. Receipt re-prices the service fee (body from 20251129130000)
-- ---------------------------------------------------------------------------
create or replace function public.rider_submit_receipt(
  p_errand_id uuid,
  p_storage_path text,
  p_mime_type text,
  p_goods_total_centavos bigint
)
returns public.errands
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
  v_row public.errands;
  v_from text;
begin
  if v_rider_id is null then
    raise exception 'not authenticated';
  end if;

  select * into v_row
  from public.errands
  where id = p_errand_id and rider_id = v_rider_id
  for update;

  if not found then
    raise exception 'errand not found';
  end if;

  if v_row.kind != 'pabili' then
    raise exception 'receipts are only required for pabili';
  end if;

  if v_row.status != 'purchasing' then
    raise exception 'errand not in purchasing';
  end if;

  if p_goods_total_centavos is null or p_goods_total_centavos <= 0 then
    raise exception 'goods total required';
  end if;

  if p_storage_path is null
    or split_part(p_storage_path, '/', 1) != p_errand_id::text then
    raise exception 'receipt path must live under the errand folder';
  end if;

  if p_mime_type not in ('image/jpeg', 'image/jpg', 'image/png', 'image/webp') then
    raise exception 'unsupported receipt image type';
  end if;

  insert into public.errand_receipts (
    errand_id,
    rider_id,
    storage_path,
    mime_type,
    goods_total_centavos
  )
  values (
    p_errand_id,
    v_rider_id,
    p_storage_path,
    p_mime_type,
    p_goods_total_centavos
  );

  v_from := v_row.status;

  update public.errands
  set
    status = 'in_transit',
    -- ADR-029: the service fee follows what was actually bought, never below the
    -- quoted fee, on the errand's own fare version (a low budget can't avoid it).
    service_fee_centavos = greatest(
      v_row.service_fee_centavos,
      coalesce((
        select public.service_fee_for_goods(f.service_fee_bands, p_goods_total_centavos)
        from public.zone_fare_config as f where f.id = v_row.fare_config_id
      ), 0)
    ),
    updated_at = now()
  where id = p_errand_id
  returning * into v_row;

  perform public.log_errand_status_event(p_errand_id, v_from, 'in_transit', v_rider_id);
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Door settlement (body from 20251204170000)
-- ---------------------------------------------------------------------------
create or replace function public.rider_settle_errand(
  p_errand_id uuid,
  p_cash_collected_centavos bigint,
  p_tip_centavos bigint default 0
)
returns public.errands
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
  v_row public.errands;
  v_receipt_id uuid;
  v_goods bigint := 0;
  v_tip bigint := coalesce(p_tip_centavos, 0);
  v_due bigint;
  v_commission bigint;
  v_from text;
  v_hold bigint;
begin
  if v_rider_id is null then
    raise exception 'not authenticated';
  end if;

  select * into v_row
  from public.errands
  where id = p_errand_id and rider_id = v_rider_id
  for update;

  if not found then
    raise exception 'errand not found';
  end if;

  if v_row.status != 'in_transit' then
    raise exception 'errand not in transit';
  end if;

  if p_cash_collected_centavos is null or p_cash_collected_centavos < 0 then
    raise exception 'cash collected required';
  end if;

  if v_tip < 0 then
    raise exception 'tip cannot be negative';
  end if;

  if v_row.kind = 'pabili' and v_row.settlement_mode = 'rider_fronts_cod' then
    select r.id, r.goods_total_centavos
    into v_receipt_id, v_goods
    from public.errand_receipts as r
    where r.errand_id = p_errand_id;

    if v_receipt_id is null then
      raise exception 'receipt required before settlement';
    end if;
  end if;

  -- ADR-029: the Pabili service fee is collected at the door, 100% to the rider.
  v_due := v_goods + v_row.delivery_fee_centavos + v_row.service_fee_centavos + v_tip;
  -- Pilot commission: 12% of delivery fee only (PHASE1_LOCKED.md).
  v_commission := public.commission_for_delivery_fee(v_row.delivery_fee_centavos);

  if p_cash_collected_centavos < v_due then
    raise exception 'cash collected is below the amount due';
  end if;

  insert into public.errand_settlements (
    errand_id,
    rider_id,
    customer_id,
    receipt_id,
    goods_centavos,
    delivery_fee_centavos,
    service_fee_centavos,
    tip_centavos,
    commission_centavos,
    cash_collected_centavos,
    change_centavos
  )
  values (
    p_errand_id,
    v_rider_id,
    v_row.customer_id,
    v_receipt_id,
    v_goods,
    v_row.delivery_fee_centavos,
    v_row.service_fee_centavos,
    v_tip,
    v_commission,
    p_cash_collected_centavos,
    p_cash_collected_centavos - v_due
  );

  v_from := v_row.status;

  update public.errands
  set
    status = 'delivered',
    updated_at = now()
  where id = p_errand_id
  returning * into v_row;

  perform public.release_errand_float(p_errand_id);

  -- ADR-028 (after the float, same lock order as accept / cancel): the hold becomes the charge (release + commission). An errand
  -- accepted before credit existed has no hold and is not charged.
  v_hold := public.credit_release_job_hold('errand', p_errand_id, v_rider_id);
  if v_hold > 0 and v_commission > 0 then
    insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, job_kind, job_id, actor_id)
    values (v_rider_id, 'commission', -v_commission, 'errand', p_errand_id, v_rider_id);
  end if;
  select * into v_row from public.errands where id = p_errand_id;

  perform public.log_errand_status_event(p_errand_id, v_from, 'delivered', v_rider_id);
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. No quote, no errand (ADR-031)
-- ---------------------------------------------------------------------------
revoke all on function public.create_errand(
  text, text, text, bigint, text, text, text, text, text, boolean
) from public, anon, authenticated;
grant execute on function public.create_errand(
  text, text, text, bigint, text, text, text, text, text, boolean
) to service_role;
