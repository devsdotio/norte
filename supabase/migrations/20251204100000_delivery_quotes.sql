-- F3.3 / ADR-025, ADR-026 — delivery quotes: the fee is measured, priced and
-- locked by the server before the customer commits.
--
-- Distance today = straight line between the pins (PostGIS geography) × the
-- zone's road factor, recorded as distance_source = 'estimate'. A road router
-- (OSRM or Google) can later fill the same columns from an Edge Function.
--
-- Flow
--   store → drop-off basis:  quote_delivery → create_errand_v2 (fee locked).
--   rider → store → drop-off: quote_delivery → create_errand_v2 (fee for the
--     store leg only, provisional) → quote_rider_fees (one fee per nearby
--     rider) → customer_select_rider_v2 (that rider's fee locked).
-- The old create_errand / customer_select_rider keep working for old app
-- builds, except that a rider-basis errand can only be picked through v2.

-- ---------------------------------------------------------------------------
-- 1. Quotes
-- ---------------------------------------------------------------------------
create table public.delivery_quotes (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles (id) on delete cascade,
  zone_id uuid not null references public.service_zones (id),
  kind text not null check (kind in ('pabili', 'padeliver')),
  -- null = Pabili "any nearby store" (no store pin)
  pickup_location extensions.geography(Point, 4326),
  dropoff_location extensions.geography(Point, 4326) not null,
  -- store/pickup → drop-off, after the road factor; null without a store pin
  distance_meters integer check (distance_meters >= 0),
  distance_source text not null default 'estimate'
    check (distance_source in ('estimate', 'osrm', 'google', 'none')),
  fare_config_id uuid not null references public.zone_fare_config (id),
  fare_basis text not null check (fare_basis in ('store_to_dropoff', 'rider_store_dropoff')),
  fee_centavos bigint not null check (fee_centavos >= 0),
  -- Rider quotes (rider basis): one row per rider, for one errand.
  errand_id uuid,
  rider_id uuid references public.profiles (id) on delete cascade,
  rider_leg_meters integer check (rider_leg_meters >= 0),
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now(),
  constraint delivery_quotes_rider_fields
    check ((rider_id is null) = (errand_id is null) and (rider_id is null) = (rider_leg_meters is null))
);

create index delivery_quotes_customer_created_idx
  on public.delivery_quotes (customer_id, created_at desc);
create index delivery_quotes_errand_idx
  on public.delivery_quotes (errand_id) where errand_id is not null;

alter table public.delivery_quotes enable row level security;

create policy delivery_quotes_select_own
  on public.delivery_quotes
  for select
  to authenticated
  using (customer_id = (select auth.uid()));

revoke all on table public.delivery_quotes from anon, authenticated, service_role;
grant select on table public.delivery_quotes to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Errands carry what they were priced with
-- ---------------------------------------------------------------------------
alter table public.errands
  add column pickup_location extensions.geography(Point, 4326),
  add column dropoff_location extensions.geography(Point, 4326),
  add column distance_meters integer check (distance_meters >= 0),
  add column fare_basis text check (fare_basis in ('store_to_dropoff', 'rider_store_dropoff')),
  add column fare_config_id uuid references public.zone_fare_config (id),
  add column quote_id uuid references public.delivery_quotes (id) on delete set null,
  add column rider_quote_id uuid references public.delivery_quotes (id) on delete set null,
  -- Last quote_rider_fees call, for its rate limit (counts calls, not rows).
  add column rider_fees_quoted_at timestamptz;

alter table public.delivery_quotes
  add constraint delivery_quotes_errand_fk foreign key (errand_id) references public.errands (id) on delete cascade;

-- ---------------------------------------------------------------------------
-- 3. Helpers (internal)
-- ---------------------------------------------------------------------------
-- Mirrors estimateRoadMeters() in @norte/shared.
create or replace function public.estimate_road_meters(
  p_from extensions.geography,
  p_to extensions.geography,
  p_road_factor_permille integer
)
returns integer
language sql
immutable
set search_path = ''
as $$
  select ceil(extensions.ST_Distance(p_from, p_to) * p_road_factor_permille / 1000.0)::integer;
$$;

create or replace function public.point_or_null(p_lng double precision, p_lat double precision)
returns extensions.geography
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_lng is null and p_lat is null then
    return null;
  end if;
  if p_lng is null or p_lat is null or p_lng not between -180 and 180 or p_lat not between -90 and 90 then
    raise exception 'Send both coordinates of the pin.';
  end if;
  return extensions.ST_SetSRID(extensions.ST_MakePoint(p_lng, p_lat), 4326)::extensions.geography;
end;
$$;

-- Quotes are cheap today but will call a paid router later; keep the habit.
create or replace function public.assert_quote_rate(p_customer_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Serialise per customer so parallel calls cannot slip past the count.
  perform pg_advisory_xact_lock(hashtext('quote:' || p_customer_id::text));
  if (
    select count(*) from public.delivery_quotes as q
    where q.customer_id = p_customer_id
      and q.rider_id is null
      and q.created_at > now() - interval '1 hour'
  ) >= 30 then
    raise exception 'Too many fee checks in the last hour. Try again later.' using errcode = '54000';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. quote_delivery — the customer's fee before ordering
-- ---------------------------------------------------------------------------
create or replace function public.quote_delivery(
  p_zone_slug text,
  p_kind text,
  p_dropoff_lng double precision,
  p_dropoff_lat double precision,
  p_pickup_lng double precision default null,
  p_pickup_lat double precision default null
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
    v_fee := public.fare_for_config(v_fare, v_meters);
    if v_fee is null then
      raise exception 'That''s farther than we deliver in % (up to % km).',
        v_zone.name, round(v_fare.max_distance_meters / 1000.0, 1);
    end if;
  end if;

  insert into public.delivery_quotes (
    customer_id, zone_id, kind, pickup_location, dropoff_location, distance_meters,
    distance_source, fare_config_id, fare_basis, fee_centavos, expires_at
  )
  values (
    v_customer_id, v_zone.id, p_kind, v_pickup, v_dropoff, v_meters,
    case when v_pickup is null then 'none' else 'estimate' end,
    v_fare.id,
    -- Without a store pin there is no rider leg to add.
    case when v_pickup is null then 'store_to_dropoff' else v_fare.distance_basis end,
    v_fee, now() + interval '10 minutes'
  )
  returning * into v_row;

  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. create_errand_v2 — the errand takes the quote's fee, points and distance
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

  update public.delivery_quotes set used_at = now() where id = v_quote.id;

  insert into public.errands (
    zone_id, customer_id, kind, status, settlement_mode, estimated_goods_centavos,
    delivery_fee_centavos, description, category, pickup_hint, dropoff_landmark, cargo_size,
    requires_advance_payment, pickup_location, dropoff_location, distance_meters, fare_basis,
    fare_config_id, quote_id
  )
  values (
    v_quote.zone_id, v_customer_id, v_quote.kind, 'awaiting_rider', p_settlement_mode,
    case when v_quote.kind = 'padeliver' then 0 else p_estimated_goods_centavos end,
    v_quote.fee_centavos, p_description, p_category, p_pickup_hint, p_dropoff_landmark,
    p_cargo_size, coalesce(p_requires_advance_payment, false), v_quote.pickup_location,
    v_quote.dropoff_location, v_quote.distance_meters, v_quote.fare_basis,
    v_quote.fare_config_id, v_quote.id
  )
  returning * into v_row;

  perform public.log_errand_status_event(v_row.id, null, 'awaiting_rider', v_customer_id);
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Rider basis: one fee per nearby rider, locked when the customer picks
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
           public.fare_for_config(v_fare, v_errand.distance_meters + r.leg_meters) as fee
    from riders as r
  )
  select
    v_customer_id, v_errand.zone_id, v_errand.kind, v_errand.pickup_location,
    v_errand.dropoff_location, v_errand.distance_meters + p.leg_meters, 'estimate',
    v_fare.id, 'rider_store_dropoff', p.fee, v_errand.id, p.rider_id, p.leg_meters,
    now() + interval '10 minutes'
  from priced as p
  where p.fee is not null -- beyond the longest delivery: that rider is not offered
  returning *;
end;
$$;

create or replace function public.customer_select_rider_v2(p_errand_id uuid, p_rider_quote_id uuid)
returns public.errands
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer_id uuid := auth.uid();
  v_quote public.delivery_quotes;
begin
  if v_customer_id is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  select * into v_quote from public.delivery_quotes as q
  where q.id = p_rider_quote_id and q.errand_id = p_errand_id and q.customer_id = v_customer_id
  for update;
  if not found then
    raise exception 'That rider''s fee was not found. Refresh the rider list.';
  end if;
  if v_quote.used_at is not null then
    raise exception 'That rider''s fee was already used. Refresh the rider list.';
  end if;
  if v_quote.expires_at < now() then
    raise exception 'That rider''s fee expired. Refresh the rider list.';
  end if;

  update public.delivery_quotes set used_at = now() where id = v_quote.id;

  -- Lock the fee first; customer_select_rider re-checks the errand and rider
  -- under its own locks, and the trigger below ties the pick to this quote.
  update public.errands
  set delivery_fee_centavos = v_quote.fee_centavos,
      rider_quote_id = v_quote.id,
      updated_at = now()
  where id = p_errand_id and customer_id = v_customer_id and status = 'awaiting_rider';
  if not found then
    raise exception 'errand not awaiting rider';
  end if;

  return public.customer_select_rider(p_errand_id, v_quote.rider_id);
end;
$$;

-- A rider-basis errand may only move to a rider through that rider's quote;
-- going back to the customer (decline, timeout) forgets the rider's quote.
create or replace function public.errands_rider_fee_lock()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.fare_basis = 'rider_store_dropoff' then
    if new.status = 'awaiting_confirm' and old.status = 'awaiting_rider' then
      if new.rider_quote_id is null or not exists (
        select 1 from public.delivery_quotes as q
        where q.id = new.rider_quote_id
          and q.errand_id = new.id
          and q.rider_id = new.rider_id
          and q.used_at is not null
      ) then
        raise exception 'Pick a rider from the fee list (each rider''s fee differs).'
          using errcode = '42501';
      end if;
    elsif new.status = 'awaiting_rider' and old.status <> 'awaiting_rider' then
      -- Back to the customer: forget that rider's fee and show the quoted one.
      new.rider_quote_id := null;
      new.delivery_fee_centavos := coalesce(
        (select q.fee_centavos from public.delivery_quotes as q where q.id = new.quote_id),
        new.delivery_fee_centavos);
    end if;
  end if;
  return new;
end;
$$;

create trigger errands_rider_fee_lock
  before update of status, rider_id on public.errands
  for each row
  execute function public.errands_rider_fee_lock();

-- ---------------------------------------------------------------------------
-- 7. Housekeeping: quotes are short-lived; keep 30 days for disputes
-- ---------------------------------------------------------------------------
create or replace function public.purge_delivery_quotes()
returns integer
language sql
security definer
set search_path = ''
as $$
  with gone as (
    delete from public.delivery_quotes as q
    where q.created_at < now() - interval '30 days'
      and not exists (
        select 1 from public.errands as e where e.quote_id = q.id or e.rider_quote_id = q.id
      )
    returning 1
  )
  select count(*)::integer from gone;
$$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'purge-delivery-quotes';
    perform cron.schedule('purge-delivery-quotes', '17 3 * * *', 'select public.purge_delivery_quotes();');
  else
    raise notice 'pg_cron not enabled — purge_delivery_quotes() is not scheduled';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Grants
-- ---------------------------------------------------------------------------
revoke all on function public.estimate_road_meters(extensions.geography, extensions.geography, integer) from public, anon, authenticated;
revoke all on function public.point_or_null(double precision, double precision) from public, anon, authenticated;
revoke all on function public.assert_quote_rate(uuid) from public, anon, authenticated;
revoke all on function public.errands_rider_fee_lock() from public, anon, authenticated;
revoke all on function public.purge_delivery_quotes() from public, anon, authenticated;
revoke all on function public.quote_delivery(text, text, double precision, double precision, double precision, double precision) from public, anon;
revoke all on function public.create_errand_v2(uuid, text, bigint, text, text, text, text, text, boolean) from public, anon;
revoke all on function public.quote_rider_fees(uuid) from public, anon;
revoke all on function public.customer_select_rider_v2(uuid, uuid) from public, anon;
grant execute on function public.quote_delivery(text, text, double precision, double precision, double precision, double precision) to authenticated;
grant execute on function public.create_errand_v2(uuid, text, bigint, text, text, text, text, text, boolean) to authenticated;
grant execute on function public.quote_rider_fees(uuid) to authenticated;
grant execute on function public.customer_select_rider_v2(uuid, uuid) to authenticated;
