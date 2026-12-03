-- F3.3 — fare zones: a municipality split into groups of barangays, each with
-- its own delivery rates, plus a per-km charge.
--
--   fee = base (covers the first included_meters of road)
--       + per_km × road km beyond that, pro-rated by the metre
--       then rounded UP to the next ₱5.
--
-- The drop-off barangay's fare zone sets the rates. Road distance is
-- straight-line × 1.3 from the zone's fare hub (city-proper centre, where
-- Pabili stores are) to the customer's pinned drop-off. A pin inside the
-- service zone is required to create an errand (decided 2026-12-04), so
-- leaving it off can't make a trip cheaper. Pickup pins (F3.1) will replace
-- the hub.
--
-- The drop-off is the customer's default saved place (ADR-023), read server
-- side so a client can't pick its own price. Mirrors computeDeliveryFare()
-- in @norte/shared (domain/fares.ts) — keep the arithmetic identical.
--
-- Pilot defaults (PHASE1_BOGO): one fare zone "Bogo City" holding all 29
-- barangays at ₱55 / 3 km / ₱7 per km. Ops splits it from the admin.

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------
create table if not exists public.fare_zones (
  id uuid primary key default gen_random_uuid(),
  service_zone_id uuid not null references public.service_zones (id) on delete cascade,
  name text not null
    check (char_length(btrim(name)) between 2 and 60),
  base_fee_centavos bigint not null
    check (base_fee_centavos between 0 and 100000),
  included_meters integer not null
    check (included_meters between 0 and 50000),
  per_km_centavos bigint not null
    check (per_km_centavos between 0 and 10000),
  sort_order smallint not null default 0,
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Target of the composite FK below: a barangay's fare zone must belong to
  -- the same service zone as the barangay row.
  constraint fare_zones_id_service_zone_unique unique (id, service_zone_id)
);

create unique index if not exists fare_zones_name_unique
  on public.fare_zones (service_zone_id, lower(btrim(name)));

create trigger fare_zones_set_updated_at
  before update on public.fare_zones
  for each row
  execute function public.set_updated_at();

create table if not exists public.fare_zone_barangays (
  service_zone_id uuid not null references public.service_zones (id) on delete cascade,
  barangay text not null
    check (char_length(btrim(barangay)) between 2 and 80),
  fare_zone_id uuid not null,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint fare_zone_barangays_zone_fk
    foreign key (fare_zone_id, service_zone_id)
    references public.fare_zones (id, service_zone_id)
);

-- One fare zone per barangay; lookups match the way addresses are typed.
create unique index if not exists fare_zone_barangays_unique
  on public.fare_zone_barangays (service_zone_id, lower(btrim(barangay)));

create index if not exists fare_zone_barangays_fare_zone_idx
  on public.fare_zone_barangays (fare_zone_id);

-- Hub the per-km distance is measured from (until pickups carry a pin).
alter table public.service_zones
  add column if not exists fare_hub extensions.geography(Point, 4326);

-- What each errand was priced on, for receipts and disputes.
alter table public.errands
  add column if not exists dropoff_barangay text,
  add column if not exists fare_zone_id uuid references public.fare_zones (id),
  add column if not exists fare_road_meters integer
    check (fare_road_meters is null or fare_road_meters >= 0);

-- A fare zone used by an errand can't be deleted; the index keeps that check cheap.
create index if not exists errands_fare_zone_idx
  on public.errands (fare_zone_id)
  where fare_zone_id is not null;

-- ---------------------------------------------------------------------------
-- 2. RLS: rates are public to signed-in users (customers see the rate card);
--    writes only through the admin RPCs below (ADR-016).
-- ---------------------------------------------------------------------------
alter table public.fare_zones enable row level security;
alter table public.fare_zone_barangays enable row level security;

create policy fare_zones_select_authenticated
  on public.fare_zones
  for select
  to authenticated
  using (true);

create policy fare_zone_barangays_select_authenticated
  on public.fare_zone_barangays
  for select
  to authenticated
  using (true);

revoke all on table public.fare_zones from anon, authenticated;
revoke all on table public.fare_zone_barangays from anon, authenticated;
-- Column grants: staff ids (updated_by) stay hidden, as in 20251202090000.
grant select (id, service_zone_id, name, base_fee_centavos, included_meters, per_km_centavos, sort_order, created_at, updated_at)
  on table public.fare_zones to authenticated;
grant select (service_zone_id, barangay, fare_zone_id, updated_at)
  on table public.fare_zone_barangays to authenticated;
-- Service role reads for the admin; it writes only through the RPCs.
grant select on table public.fare_zones to service_role;
grant select on table public.fare_zone_barangays to service_role;
revoke insert, update, delete, truncate on table public.fare_zones from service_role;
revoke insert, update, delete, truncate on table public.fare_zone_barangays from service_role;

-- ---------------------------------------------------------------------------
-- 3. Fare arithmetic (mirror of computeDeliveryFare)
-- ---------------------------------------------------------------------------
create or replace function public.delivery_fare_centavos(
  p_base_fee_centavos bigint,
  p_included_meters integer,
  p_per_km_centavos bigint,
  p_straight_meters double precision
)
returns table (road_meters integer, total_centavos bigint)
language sql
immutable
set search_path = ''
as $$
  with road as (
    select case
      when p_straight_meters is null or p_straight_meters = 'NaN'::double precision
        or p_straight_meters <= 0 then 0
      else ((ceil(p_straight_meters)::bigint * 13 + 9) / 10)::integer
    end as m
  ),
  priced as (
    select
      road.m,
      p_base_fee_centavos
        + (greatest(0, road.m - p_included_meters)::bigint * p_per_km_centavos + 999) / 1000 as raw
    from road
  )
  select priced.m, ((priced.raw + 499) / 500) * 500
  from priced;
$$;

-- Quote for one customer in one service zone. Internal: callers pass a
-- verified customer id (quote_delivery_fee, create_errand).
create or replace function public.fare_quote_for_customer(
  p_customer_id uuid,
  p_service_zone_id uuid
)
returns table (
  fare_zone_id uuid,
  fare_zone_name text,
  base_fee_centavos bigint,
  included_meters integer,
  per_km_centavos bigint,
  dropoff_barangay text,
  has_pin boolean,
  road_meters integer,
  total_centavos bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_barangay text;
  v_point extensions.geography;
  v_point_zone uuid;
  v_hub extensions.geography;
  v_zone public.fare_zones;
  v_flat bigint;
  v_straight double precision;
begin
  select a.barangay, a.location, a.zone_id
  into v_barangay, v_point, v_point_zone
  from public.customer_addresses as a
  where a.user_id = p_customer_id and a.is_default;

  -- Drop-off barangay's fare zone, else the zone's first (default) one.
  select fz.* into v_zone
  from public.fare_zone_barangays as b
  join public.fare_zones as fz on fz.id = b.fare_zone_id
  where b.service_zone_id = p_service_zone_id
    and v_barangay is not null
    and lower(btrim(b.barangay)) = lower(btrim(v_barangay));

  if v_zone.id is null then
    select fz.* into v_zone
    from public.fare_zones as fz
    where fz.service_zone_id = p_service_zone_id
    order by fz.sort_order, fz.created_at
    limit 1;
  end if;

  select z.fare_hub, z.delivery_fee_base_centavos into v_hub, v_flat
  from public.service_zones as z
  where z.id = p_service_zone_id;

  -- Only a pin inside this service zone counts.
  if v_point_zone is distinct from p_service_zone_id then
    v_point := null;
  end if;

  if v_point is not null and v_hub is not null then
    v_straight := extensions.ST_Distance(v_hub, v_point);
  end if;

  if v_zone.id is null then
    -- No fare zones configured: the service zone's flat fee.
    return query
      select null::uuid, null::text, v_flat, 0, 0::bigint, v_barangay,
             v_point is not null, 0, v_flat;
    return;
  end if;

  return query
    select v_zone.id, v_zone.name, v_zone.base_fee_centavos, v_zone.included_meters,
           v_zone.per_km_centavos, v_barangay, v_point is not null,
           f.road_meters, f.total_centavos
    from public.delivery_fare_centavos(
      v_zone.base_fee_centavos, v_zone.included_meters, v_zone.per_km_centavos, v_straight
    ) as f;
end;
$$;

revoke execute on function public.delivery_fare_centavos(bigint, integer, bigint, double precision) from public, anon;
grant execute on function public.delivery_fare_centavos(bigint, integer, bigint, double precision) to authenticated;
revoke execute on function public.fare_quote_for_customer(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Customer quote (shown before they confirm)
-- ---------------------------------------------------------------------------
create or replace function public.quote_delivery_fee(p_zone_slug text)
returns table (
  fare_zone_id uuid,
  fare_zone_name text,
  base_fee_centavos bigint,
  included_meters integer,
  per_km_centavos bigint,
  dropoff_barangay text,
  has_pin boolean,
  road_meters integer,
  total_centavos bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_customer_id uuid := auth.uid();
  v_zone_id uuid;
begin
  if v_customer_id is null then
    raise exception 'not authenticated';
  end if;

  select z.id into v_zone_id
  from public.service_zones as z
  where z.slug = p_zone_slug and z.enabled;

  if v_zone_id is null then
    raise exception 'zone not found or disabled';
  end if;

  return query select * from public.fare_quote_for_customer(v_customer_id, v_zone_id);
end;
$$;

revoke execute on function public.quote_delivery_fee(text) from public, anon;
grant execute on function public.quote_delivery_fee(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. create_errand: the fee is now priced server-side. New last parameter
--    p_expected_fee_centavos: the quote the customer saw; if rates or their
--    saved place changed since, the errand is refused instead of charging a
--    different amount. Null skips the check (older app builds).
-- ---------------------------------------------------------------------------
drop function if exists public.create_errand(text, text, text, bigint, text, text, text, text, text, boolean);

create function public.create_errand(
  p_zone_slug text,
  p_kind text,
  p_settlement_mode text,
  p_estimated_goods_centavos bigint,
  p_dropoff_landmark text,
  p_description text default null,
  p_category text default null,
  p_pickup_hint text default null,
  p_cargo_size text default null,
  p_requires_advance_payment boolean default false,
  p_expected_fee_centavos bigint default null
)
returns public.errands
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer_id uuid := auth.uid();
  v_zone_id uuid;
  v_quote record;
  v_row public.errands;
begin
  if v_customer_id is null then
    raise exception 'not authenticated';
  end if;

  select z.id into v_zone_id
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

  select * into v_quote
  from public.fare_quote_for_customer(v_customer_id, v_zone_id);

  if not coalesce(v_quote.has_pin, false) then
    raise exception 'Pin your drop-off on the map before requesting'
      using errcode = 'P0001', hint = 'pin_required';
  end if;

  if p_expected_fee_centavos is not null and p_expected_fee_centavos <> v_quote.total_centavos then
    raise exception 'The delivery fee changed to % centavos; review it and try again', v_quote.total_centavos
      using errcode = 'P0001', hint = 'fee_changed';
  end if;

  insert into public.errands (
    zone_id,
    customer_id,
    kind,
    status,
    settlement_mode,
    estimated_goods_centavos,
    delivery_fee_centavos,
    dropoff_barangay,
    fare_zone_id,
    fare_road_meters,
    description,
    category,
    pickup_hint,
    dropoff_landmark,
    cargo_size,
    requires_advance_payment
  )
  values (
    v_zone_id,
    v_customer_id,
    p_kind,
    'awaiting_rider',
    p_settlement_mode,
    case when p_kind = 'padeliver' then 0 else p_estimated_goods_centavos end,
    v_quote.total_centavos,
    v_quote.dropoff_barangay,
    v_quote.fare_zone_id,
    v_quote.road_meters,
    p_description,
    p_category,
    p_pickup_hint,
    p_dropoff_landmark,
    p_cargo_size,
    coalesce(p_requires_advance_payment, false)
  )
  returning * into v_row;

  perform public.log_errand_status_event(v_row.id, null, 'awaiting_rider', v_customer_id);
  return v_row;
end;
$$;

revoke execute on function public.create_errand(
  text, text, text, bigint, text, text, text, text, text, boolean, bigint
) from public, anon;
grant execute on function public.create_errand(
  text, text, text, bigint, text, text, text, text, text, boolean, bigint
) to authenticated;

-- ---------------------------------------------------------------------------
-- 5b. save_customer_address: barangay must be one the zone prices
--     (canonical spelling stored), so a typo can't land in a cheaper default.
--     Same signature and behaviour as 20251202120000 otherwise.
-- ---------------------------------------------------------------------------
create or replace function public.save_customer_address(
  p_barangay text,
  p_landmark text,
  p_label text default 'home',
  p_lng double precision default null,
  p_lat double precision default null
)
returns public.customer_addresses
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_point extensions.geography;
  v_zone_id uuid;
  v_barangay text;
  v_row public.customer_addresses;
begin
  if v_user_id is null then
    raise exception 'not authenticated';
  end if;

  perform public.ensure_user_profile();

  if (p_lng is null) <> (p_lat is null) then
    raise exception 'lng and lat must be given together';
  end if;

  -- Canonical name from the fare map (any enabled zone).
  select b.barangay into v_barangay
  from public.fare_zone_barangays as b
  join public.service_zones as z on z.id = b.service_zone_id and z.enabled
  where lower(btrim(b.barangay)) = lower(btrim(coalesce(p_barangay, '')))
  limit 1;

  if v_barangay is null then
    raise exception 'Choose a barangay from the list';
  end if;

  if p_lng is not null then
    v_point := extensions.ST_SetSRID(extensions.ST_MakePoint(p_lng, p_lat), 4326)::extensions.geography;
    select z.id into v_zone_id
    from public.service_zones z
    where z.enabled and extensions.ST_Covers(z.boundary, v_point)
    order by z.slug
    limit 1;
    if v_zone_id is null then
      v_point := null;
    end if;
  end if;

  update public.customer_addresses
  set is_default = false
  where user_id = v_user_id and is_default;

  insert into public.customer_addresses (user_id, label, barangay, landmark, location, zone_id, is_default)
  values (v_user_id, coalesce(p_label, 'home'), v_barangay, btrim(p_landmark), v_point, v_zone_id, true)
  returning * into v_row;

  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Admin RPCs (service role only; the admin app passes the signed-in admin)
-- ---------------------------------------------------------------------------
create or replace function public.fare_assert_admin(p_admin_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_admin_id is null or not exists (
    select 1 from public.profiles as p where p.id = p_admin_id and p.role = 'admin'
  ) then
    raise exception 'admin required' using errcode = '42501';
  end if;
end;
$$;

revoke execute on function public.fare_assert_admin(uuid) from public, anon, authenticated;

-- Create (p_fare_zone_id null) or update one fare zone's name and rates.
create or replace function public.admin_save_fare_zone(
  p_admin_id uuid,
  p_service_zone_slug text,
  p_fare_zone_id uuid,
  p_name text,
  p_base_fee_centavos bigint,
  p_included_meters integer,
  p_per_km_centavos bigint,
  p_sort_order smallint default null
)
returns public.fare_zones
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_service_zone_id uuid;
  v_row public.fare_zones;
begin
  perform public.fare_assert_admin(p_admin_id);

  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 60 then
    raise exception 'Name must be 2-60 characters';
  end if;

  select z.id into v_service_zone_id
  from public.service_zones as z
  where z.slug = p_service_zone_slug;

  if v_service_zone_id is null then
    raise exception 'Service zone not found';
  end if;

  if p_fare_zone_id is null then
    insert into public.fare_zones (
      service_zone_id, name, base_fee_centavos, included_meters, per_km_centavos,
      sort_order, updated_by
    )
    values (
      v_service_zone_id, btrim(p_name), p_base_fee_centavos, p_included_meters, p_per_km_centavos,
      coalesce(
        p_sort_order,
        (select coalesce(max(fz.sort_order), -1) + 1 from public.fare_zones as fz
         where fz.service_zone_id = v_service_zone_id)::smallint
      ),
      p_admin_id
    )
    returning * into v_row;
  else
    update public.fare_zones as fz
    set name = btrim(p_name),
        base_fee_centavos = p_base_fee_centavos,
        included_meters = p_included_meters,
        per_km_centavos = p_per_km_centavos,
        sort_order = coalesce(p_sort_order, fz.sort_order),
        updated_by = p_admin_id
    where fz.id = p_fare_zone_id and fz.service_zone_id = v_service_zone_id
    returning * into v_row;

    if v_row.id is null then
      raise exception 'Fare zone not found';
    end if;
  end if;

  return v_row;
exception
  when unique_violation then
    raise exception 'A fare zone with this name already exists';
  when check_violation then
    raise exception 'Rates are out of range';
end;
$$;

-- Move barangays into a fare zone (upsert, case-insensitive on the name).
create or replace function public.admin_assign_barangays_to_fare_zone(
  p_admin_id uuid,
  p_fare_zone_id uuid,
  p_barangays text[]
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_service_zone_id uuid;
  v_name text;
  v_count integer := 0;
begin
  perform public.fare_assert_admin(p_admin_id);

  select fz.service_zone_id into v_service_zone_id
  from public.fare_zones as fz
  where fz.id = p_fare_zone_id;

  if v_service_zone_id is null then
    raise exception 'Fare zone not found';
  end if;

  foreach v_name in array coalesce(p_barangays, array[]::text[]) loop
    v_name := btrim(v_name);
    if char_length(v_name) not between 2 and 80 then
      raise exception 'Barangay name must be 2-80 characters';
    end if;

    insert into public.fare_zone_barangays as b (service_zone_id, barangay, fare_zone_id, updated_by)
    values (v_service_zone_id, v_name, p_fare_zone_id, p_admin_id)
    on conflict (service_zone_id, lower(btrim(barangay)))
    do update set fare_zone_id = excluded.fare_zone_id, updated_by = excluded.updated_by, updated_at = now();

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

-- Delete an empty fare zone; the last one in a service zone stays.
create or replace function public.admin_delete_fare_zone(
  p_admin_id uuid,
  p_fare_zone_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_service_zone_id uuid;
begin
  perform public.fare_assert_admin(p_admin_id);

  select fz.service_zone_id into v_service_zone_id
  from public.fare_zones as fz
  where fz.id = p_fare_zone_id
  for update;

  if v_service_zone_id is null then
    raise exception 'Fare zone not found';
  end if;

  -- Serialise deletes within a service zone so the last-zone guard holds.
  perform 1 from public.service_zones as z where z.id = v_service_zone_id for update;

  if exists (select 1 from public.fare_zone_barangays as b where b.fare_zone_id = p_fare_zone_id) then
    raise exception 'Move this zone''s barangays to another zone first';
  end if;

  if exists (select 1 from public.errands as e where e.fare_zone_id = p_fare_zone_id) then
    raise exception 'Errands were priced with this zone; rename it instead of deleting';
  end if;

  if (select count(*) from public.fare_zones as fz where fz.service_zone_id = v_service_zone_id) <= 1 then
    raise exception 'A service zone needs at least one fare zone';
  end if;

  delete from public.fare_zones where id = p_fare_zone_id;
end;
$$;

revoke execute on function public.admin_save_fare_zone(uuid, text, uuid, text, bigint, integer, bigint, smallint) from public, anon, authenticated;
revoke execute on function public.admin_assign_barangays_to_fare_zone(uuid, uuid, text[]) from public, anon, authenticated;
revoke execute on function public.admin_delete_fare_zone(uuid, uuid) from public, anon, authenticated;
grant execute on function public.admin_save_fare_zone(uuid, text, uuid, text, bigint, integer, bigint, smallint) to service_role;
grant execute on function public.admin_assign_barangays_to_fare_zone(uuid, uuid, text[]) to service_role;
grant execute on function public.admin_delete_fare_zone(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 7. Pilot seed: Bogo as one fare zone, every barangay in it (PHASE1_BOGO)
-- ---------------------------------------------------------------------------
-- Approximate city-proper centre (same point as the mobile prototype);
-- confirm on the map before pricing goes live.
update public.service_zones
set fare_hub = extensions.ST_SetSRID(extensions.ST_MakePoint(124.0047, 11.0517), 4326)::extensions.geography
where slug = 'bogo-city' and fare_hub is null;

insert into public.fare_zones (service_zone_id, name, base_fee_centavos, included_meters, per_km_centavos, sort_order)
select z.id, 'Bogo City', 5500, 3000, 700, 0
from public.service_zones as z
where z.slug = 'bogo-city'
on conflict do nothing;

insert into public.fare_zone_barangays (service_zone_id, barangay, fare_zone_id)
select fz.service_zone_id, b.name, fz.id
from public.fare_zones as fz
join public.service_zones as z on z.id = fz.service_zone_id and z.slug = 'bogo-city'
cross join unnest(array[
  'Anonang Norte', 'Anonang Sur', 'Banban', 'Binabag', 'Bungtod', 'Carbon', 'Cayang',
  'Cogon', 'Dakit', 'Don Pedro Rodriguez', 'Gairan', 'Guadalupe', 'La Paz',
  'La Purisima Concepcion', 'Libertad', 'Lourdes', 'Malingin', 'Marangog', 'Nailon',
  'Odlot', 'Pandan', 'Polambato', 'Sambag', 'San Vicente', 'Santo Niño',
  'Santo Rosario', 'Siocon', 'Sudlonon', 'Taytayan'
]) as b(name)
where fz.name = 'Bogo City'
on conflict do nothing;
