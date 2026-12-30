-- F4.1 / F4.5 — Pasakay part 1: zone ride settings, append-only ride fares, the ride discount
-- (docs/superpowers/specs/2026-12-30-pasakay-design.md; ADR-069).
--
-- Switched-off groundwork for tricycle and motorcycle passenger rides. Nobody can book a ride yet.
--   - zone_ride_settings      one row per zone and ride type: the switch (off by default), platform
--                             authorisation (motorcycles need it before they can be switched on) and
--                             Norte's commission rate in permille (default 120, 0–300).
--   - zone_ride_fare_config   every version of a zone's official ride fare (ordinance for tricycles,
--                             LTFRB circular for motorcycles). Append-only like zone_fare_config; the
--                             newest row per (zone, ride type) is the one in force.
--   - payment_settings.ride_discount_permille   the senior / PWD / student discount (default 200).
--   - ride_fare_for / ride_commission_for   the pricing rules; computeRideFare and
--                             rideCommissionCentavos in @norte/shared mirror them, both checked against
--                             packages/shared/src/domain/ride-fare-cases.json
--                             (supabase/tests/ride_fares_generated.test.sql).
--   - admin_set_zone_ride_fare / admin_set_zone_ride_settings / admin_set_ride_discount   ops writes
--                             (service_role only, after assert_admin_actor).
--   - zone_ride_types         the enabled ride types of a zone, for Part 2's booking screen.
--
-- No errand, KYC or delivery fare behaviour changes. Apps read nothing from the two tables directly:
-- RLS is on with no policy, and only service_role (the admin server) may select.
-- Tests: supabase/tests/ride_settings_fares.test.sql, ride_fares_generated.test.sql, permission_matrix.

-- ---------------------------------------------------------------------------
-- 1. Zone ride settings
-- ---------------------------------------------------------------------------
create table public.zone_ride_settings (
  -- restrict: a zone's ride history must outlive any attempt to delete the zone
  zone_id uuid not null references public.service_zones (id) on delete restrict,
  ride_type text not null check (ride_type in ('tricycle', 'motorcycle')),
  enabled boolean not null default false,
  -- Motorcycle taxis run only where the platform is authorised (LTFRB); ops records it per zone.
  platform_authorized boolean not null default false,
  commission_permille integer not null default 120 check (commission_permille between 0 and 300),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (zone_id, ride_type),
  constraint zone_ride_settings_motorcycle_authorized
    check (ride_type <> 'motorcycle' or not enabled or platform_authorized)
);

comment on table public.zone_ride_settings is
  'F4.1 Pasakay: per zone and ride type, the switch (off by default), platform authorisation and commission permille.';

alter table public.zone_ride_settings enable row level security;
-- No policy: customers and riders read nothing here; zone_ride_types() lists the enabled types.
revoke all on table public.zone_ride_settings from public, anon, authenticated, service_role;
grant select on table public.zone_ride_settings to service_role;

-- Every zone starts with both types present and off.
insert into public.zone_ride_settings (zone_id, ride_type)
select z.id, t.ride_type
from public.service_zones as z
cross join (values ('tricycle'), ('motorcycle')) as t (ride_type)
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 2. Ride fares (append-only; mirrors validateRideFareConfig)
-- ---------------------------------------------------------------------------
create table public.zone_ride_fare_config (
  id uuid primary key default gen_random_uuid(),
  -- restrict: deleting a zone must not erase the fares rides were charged
  zone_id uuid not null references public.service_zones (id) on delete restrict,
  ride_type text not null check (ride_type in ('tricycle', 'motorcycle')),
  -- The distance price: the same columns and ranges as zone_fare_config (no minimum or maximum).
  pricing_model text not null check (pricing_model in ('flat', 'per_km', 'bands')),
  base_fee_centavos bigint not null check (base_fee_centavos between 0 and 1000000),
  included_meters integer not null default 0 check (included_meters between 0 and 100000),
  per_km_centavos bigint not null default 0 check (per_km_centavos between 0 and 1000000),
  -- [{"up_to_meters": int, "fee_centavos": int}, …] ascending; only for 'bands'
  bands jsonb not null default '[]'::jsonb check (jsonb_typeof(bands) = 'array'),
  rounding_step_centavos bigint not null default 100 check (rounding_step_centavos between 1 and 10000),
  max_distance_meters integer not null default 20000 check (max_distance_meters between 1000 and 100000),
  -- Tricycle fares are per passenger; a motorcycle fare is for the ride.
  per_passenger boolean not null,
  -- Tricycle special trip: added once to the distance price. null = not offered.
  special_trip_fee_centavos bigint
    check (special_trip_fee_centavos is null or special_trip_fee_centavos between 0 and 1000000),
  -- The ordinance or circular the fare comes from, with its date.
  source_reference text not null check (char_length(btrim(source_reference)) between 1 and 200),
  note text check (note is null or char_length(note) <= 500),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  constraint zone_ride_fare_config_shape check (
    (ride_type = 'motorcycle' and not per_passenger and special_trip_fee_centavos is null)
    or (ride_type = 'tricycle' and per_passenger)
  )
);

comment on table public.zone_ride_fare_config is
  'F4.5 Pasakay: every version of a zone''s official ride fare; append-only, newest per (zone_id, ride_type) counts.';

create index zone_ride_fare_config_zone_type_created_idx
  on public.zone_ride_fare_config (zone_id, ride_type, created_at desc, id desc);

alter table public.zone_ride_fare_config enable row level security;
-- No policy: apps read fares through RPCs (Part 2); the admin reads through the service client.
revoke all on table public.zone_ride_fare_config from public, anon, authenticated, service_role;
grant select on table public.zone_ride_fare_config to service_role;

-- Versions are history: not even the owner may change or remove one.
create or replace function public.zone_ride_fare_config_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Ride fare versions cannot be changed or deleted; save a new version instead.'
    using errcode = '42501';
end;
$$;

create trigger zone_ride_fare_config_append_only
  before update or delete on public.zone_ride_fare_config
  for each row
  execute function public.zone_ride_fare_config_append_only();

create trigger zone_ride_fare_config_no_truncate
  before truncate on public.zone_ride_fare_config
  for each statement
  execute function public.zone_ride_fare_config_append_only();

-- ---------------------------------------------------------------------------
-- 3. The ride discount (one setting for every zone)
-- ---------------------------------------------------------------------------
alter table public.payment_settings
  add column ride_discount_permille integer not null default 200
    constraint payment_settings_ride_discount_range check (ride_discount_permille between 0 and 1000);

comment on column public.payment_settings.ride_discount_permille is
  'F4.5 Pasakay: the senior / PWD / student discount on one passenger''s fare, in permille (200 = 20%).';

-- ---------------------------------------------------------------------------
-- 4. The pricing rules (mirror computeRideFare and rideCommissionCentavos)
-- ---------------------------------------------------------------------------
-- No row where computeRideFare returns null: too far, the wrong number of passengers, more
-- discounted passengers than passengers, or a special trip that isn't offered.
--   unit     = the distance price (fare_for_distance with no minimum or maximum)
--   regular  = unit × passengers (tricycle) or unit (motorcycle); discount = floor(unit × permille / 1000) × discounted
--   special  = special_trip_fee + unit; discount = floor(floor(gross / passengers) × permille / 1000) × discounted
-- Every value is a non-negative integer, so integer division floors.
create or replace function public.ride_fare_for(
  p_config public.zone_ride_fare_config,
  p_ride_type text,
  p_meters integer,
  p_passengers integer,
  p_passenger_limit integer,
  p_trip text,
  p_discounted integer,
  p_discount_permille integer
)
returns table (gross_centavos bigint, discount_centavos bigint, fare_centavos bigint)
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_unit bigint;
  v_limit integer;
  v_gross bigint;
  v_share bigint;
  v_discount bigint;
begin
  if p_ride_type is null or p_ride_type not in ('tricycle', 'motorcycle') then
    raise exception 'unknown ride type %', p_ride_type;
  end if;
  if p_trip is null or p_trip not in ('regular', 'special') then
    raise exception 'unknown trip %', p_trip;
  end if;
  if p_discount_permille is null or p_discount_permille not between 0 and 1000 then
    raise exception 'discount must be 0 to 1000 permille';
  end if;

  -- Raises on a negative distance, as distanceFareCentavos throws.
  v_unit := public.fare_for_distance(
    p_config.pricing_model, p_config.base_fee_centavos, p_config.included_meters,
    p_config.per_km_centavos, p_config.bands, 0, null,
    p_config.rounding_step_centavos, p_config.max_distance_meters, p_meters
  );
  if v_unit is null then
    return;
  end if;

  v_limit := case when p_ride_type = 'motorcycle' then 1 else coalesce(p_passenger_limit, 0) end;
  if p_passengers is null or p_passengers < 1 or p_passengers > v_limit then
    return;
  end if;
  if p_discounted is null or p_discounted < 0 or p_discounted > p_passengers then
    return;
  end if;

  if p_trip = 'special' then
    if p_ride_type = 'motorcycle' or p_config.special_trip_fee_centavos is null then
      return;
    end if;
    v_gross := p_config.special_trip_fee_centavos + v_unit;
    v_share := v_gross / p_passengers;
  else
    v_gross := case when p_ride_type = 'tricycle' then v_unit * p_passengers else v_unit end;
    v_share := v_unit;
  end if;

  v_discount := (v_share * p_discount_permille / 1000) * p_discounted;
  gross_centavos := v_gross;
  discount_centavos := v_discount;
  fare_centavos := v_gross - v_discount;
  return next;
end;
$$;

-- Norte's cut of the discounted fare: numeric round() is half away from zero, like
-- commission_for_delivery_fee and Math.round on these non-negative values.
create or replace function public.ride_commission_for(p_fare_centavos bigint, p_permille integer)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select round(p_fare_centavos::numeric * p_permille / 1000)::bigint;
$$;

-- ---------------------------------------------------------------------------
-- 5. Ops writes a ride fare version (same confirmation and conflict rules as admin_set_zone_fare)
-- ---------------------------------------------------------------------------
create or replace function public.admin_set_zone_ride_fare(
  p_admin_id uuid,
  p_zone_id uuid,
  p_ride_type text,
  p_config jsonb,
  p_note text,
  p_expected_version_id uuid,
  p_confirm_zone_name text
)
returns public.zone_ride_fare_config
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_model text := p_config ->> 'pricing_model';
  v_bands jsonb := coalesce(p_config -> 'bands', '[]'::jsonb);
  v_note text := btrim(coalesce(p_note, ''));
  v_source text := btrim(coalesce(p_config ->> 'source_reference', ''));
  v_zone_name text;
  v_key text;
  v_max_distance integer;
  v_prev integer := 0;
  v_band jsonb;
  v_up numeric;
  v_fee numeric;
  v_special numeric;
  v_cur public.zone_ride_fare_config;
  v_new public.zone_ride_fare_config;
  v_row public.zone_ride_fare_config;
begin
  perform public.assert_admin_actor(p_admin_id);

  if p_ride_type is null or p_ride_type not in ('tricycle', 'motorcycle') then
    raise exception 'Choose tricycle or motorcycle.';
  end if;

  -- A reason is required, so every version says why the fare changed.
  if char_length(v_note) < 10 then
    raise exception 'Write why you''re changing the fare (at least 10 characters).';
  end if;
  if char_length(v_note) > 500 then
    raise exception 'Keep the reason under 500 characters.';
  end if;

  -- One change per zone at a time, so two saves can't both pass the version check.
  select z.name into v_zone_name from public.service_zones as z where z.id = p_zone_id for update;
  if not found then
    raise exception 'Zone not found.';
  end if;
  if p_confirm_zone_name is null or v_zone_name is distinct from btrim(p_confirm_zone_name) then
    raise exception 'Type the zone''s name exactly to confirm.';
  end if;

  -- The admin reviewed the newest version (or none, for the first fare); anything newer since
  -- means the review is stale and nothing is written.
  select c.* into v_cur
  from public.zone_ride_fare_config as c
  where c.zone_id = p_zone_id and c.ride_type = p_ride_type
  order by c.created_at desc, c.id desc
  limit 1;
  if v_cur.id is distinct from p_expected_version_id then
    raise exception 'The fare changed since you opened it. Reload and review again.';
  end if;

  if p_config is null or jsonb_typeof(p_config) is distinct from 'object' then
    raise exception 'Send the fare as an object.';
  end if;
  if v_model is null or v_model not in ('flat', 'per_km', 'bands') then
    raise exception 'Choose a pricing model.';
  end if;

  -- Every number must be a whole JSON number; the base fee must be present.
  foreach v_key in array array[
    'base_fee_centavos', 'included_meters', 'per_km_centavos', 'rounding_step_centavos', 'max_distance_meters'
  ] loop
    if p_config -> v_key is null or jsonb_typeof(p_config -> v_key) = 'null' then
      if v_key = 'base_fee_centavos' then
        raise exception 'Enter the base fee.';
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

  -- The ride-type shape (validateRideFareConfig).
  if jsonb_typeof(p_config -> 'per_passenger') is distinct from 'boolean' then
    raise exception 'Say whether the fare is per passenger.';
  end if;
  if p_config -> 'special_trip_fee_centavos' is not null
     and jsonb_typeof(p_config -> 'special_trip_fee_centavos') <> 'null' then
    if jsonb_typeof(p_config -> 'special_trip_fee_centavos') <> 'number' then
      raise exception 'Enter a special-trip fee from ₱0 to ₱10,000, or leave it empty.';
    end if;
    v_special := (p_config ->> 'special_trip_fee_centavos')::numeric;
  end if;
  if p_ride_type = 'motorcycle' then
    if (p_config ->> 'per_passenger')::boolean then
      raise exception 'A motorcycle fare is per ride, not per passenger.';
    end if;
    if v_special is not null then
      raise exception 'A motorcycle has no special trip.';
    end if;
  else
    if not (p_config ->> 'per_passenger')::boolean then
      raise exception 'A tricycle fare is per passenger.';
    end if;
    if v_special is not null and (v_special <> trunc(v_special) or v_special not between 0 and 1000000) then
      raise exception 'Enter a special-trip fee from ₱0 to ₱10,000, or leave it empty.';
    end if;
  end if;
  if char_length(v_source) not between 1 and 200 then
    raise exception 'Name the ordinance or circular, in 200 characters or fewer.';
  end if;

  -- The values as they would be stored (defaults filled, numbers as integers).
  v_new.pricing_model := v_model;
  v_new.base_fee_centavos := (p_config ->> 'base_fee_centavos')::numeric::bigint;
  v_new.included_meters := coalesce((p_config ->> 'included_meters')::numeric::integer, 0);
  v_new.per_km_centavos := coalesce((p_config ->> 'per_km_centavos')::numeric::bigint, 0);
  v_new.bands := case when v_model = 'bands' then (
    select jsonb_agg(jsonb_build_object(
      'up_to_meters', (b ->> 'up_to_meters')::numeric::integer,
      'fee_centavos', (b ->> 'fee_centavos')::numeric::bigint))
    from jsonb_array_elements(v_bands) as b
  ) else '[]'::jsonb end;
  v_new.rounding_step_centavos := coalesce((p_config ->> 'rounding_step_centavos')::numeric::bigint, 100);
  v_new.max_distance_meters := coalesce((p_config ->> 'max_distance_meters')::numeric::integer, 20000);
  v_new.per_passenger := (p_config ->> 'per_passenger')::boolean;
  v_new.special_trip_fee_centavos := v_special::bigint;
  v_new.source_reference := v_source;

  -- A save that changes nothing is refused, so every version is a real change.
  if (v_new.pricing_model, v_new.base_fee_centavos, v_new.included_meters, v_new.per_km_centavos,
      v_new.bands, v_new.rounding_step_centavos, v_new.max_distance_meters, v_new.per_passenger,
      v_new.special_trip_fee_centavos, v_new.source_reference)
     is not distinct from
     (v_cur.pricing_model, v_cur.base_fee_centavos, v_cur.included_meters, v_cur.per_km_centavos,
      v_cur.bands, v_cur.rounding_step_centavos, v_cur.max_distance_meters, v_cur.per_passenger,
      v_cur.special_trip_fee_centavos, v_cur.source_reference) then
    raise exception 'This is the same as the current fare.';
  end if;

  -- Column checks enforce the remaining ranges and the shape.
  insert into public.zone_ride_fare_config (
    zone_id, ride_type, pricing_model, base_fee_centavos, included_meters, per_km_centavos, bands,
    rounding_step_centavos, max_distance_meters, per_passenger, special_trip_fee_centavos,
    source_reference, note, created_by
  )
  values (
    p_zone_id, p_ride_type, v_new.pricing_model, v_new.base_fee_centavos, v_new.included_meters,
    v_new.per_km_centavos, v_new.bands, v_new.rounding_step_centavos, v_new.max_distance_meters,
    v_new.per_passenger, v_new.special_trip_fee_centavos, v_new.source_reference, v_note, p_admin_id
  )
  returning * into v_row;

  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Ops sets a zone's switch, authorisation and commission
-- ---------------------------------------------------------------------------
create or replace function public.admin_set_zone_ride_settings(
  p_admin_id uuid,
  p_zone_id uuid,
  p_ride_type text,
  p_enabled boolean,
  p_platform_authorized boolean,
  p_commission_permille integer,
  p_confirm_zone_name text
)
returns public.zone_ride_settings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_zone_name text;
  v_row public.zone_ride_settings;
begin
  perform public.assert_admin_actor(p_admin_id);

  if p_ride_type is null or p_ride_type not in ('tricycle', 'motorcycle') then
    raise exception 'Choose tricycle or motorcycle.';
  end if;
  if p_enabled is null or p_platform_authorized is null then
    raise exception 'Choose on or off.';
  end if;
  if p_commission_permille is null or p_commission_permille not between 0 and 300 then
    raise exception 'Set a commission from 0%% to 30%%.';
  end if;

  -- Locks the zone, so a fare save and a switch for it run one after the other.
  select z.name into v_zone_name from public.service_zones as z where z.id = p_zone_id for update;
  if not found then
    raise exception 'Zone not found.';
  end if;
  if p_confirm_zone_name is null or v_zone_name is distinct from btrim(p_confirm_zone_name) then
    raise exception 'Type the zone''s name exactly to confirm.';
  end if;

  if p_enabled then
    if p_ride_type = 'motorcycle' and not p_platform_authorized then
      raise exception 'Motorcycle rides need platform authorisation for this zone before they can be switched on.';
    end if;
    if not exists (
      select 1 from public.zone_ride_fare_config as c
      where c.zone_id = p_zone_id and c.ride_type = p_ride_type
    ) then
      raise exception 'Set the % fare for this zone before switching it on.', p_ride_type;
    end if;
  end if;

  insert into public.zone_ride_settings as s (
    zone_id, ride_type, enabled, platform_authorized, commission_permille, updated_by, updated_at
  )
  values (p_zone_id, p_ride_type, p_enabled, p_platform_authorized, p_commission_permille, p_admin_id, now())
  on conflict (zone_id, ride_type) do update
  set enabled = excluded.enabled,
      platform_authorized = excluded.platform_authorized,
      commission_permille = excluded.commission_permille,
      updated_by = excluded.updated_by,
      updated_at = excluded.updated_at
  returning * into v_row;

  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Ops sets the ride discount
-- ---------------------------------------------------------------------------
create or replace function public.admin_set_ride_discount(p_admin_id uuid, p_permille integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin_actor(p_admin_id);

  if p_permille is null or p_permille not between 0 and 1000 then
    raise exception 'Set a discount from 0%% to 100%%.';
  end if;

  update public.payment_settings
  set ride_discount_permille = p_permille,
      updated_by = p_admin_id,
      updated_at = now()
  where id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. The enabled ride types of a zone (signed-in apps; Part 2's booking screen)
-- ---------------------------------------------------------------------------
create or replace function public.zone_ride_types(p_zone_id uuid)
returns table (ride_type text, enabled boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select s.ride_type, s.enabled
  from public.zone_ride_settings as s
  where s.zone_id = p_zone_id and s.enabled
  order by s.ride_type;
$$;

-- ---------------------------------------------------------------------------
-- 9. Grants
-- ---------------------------------------------------------------------------
-- internal: the trigger and the pricing rules (only other functions call them)
revoke all on function public.zone_ride_fare_config_append_only() from public, anon, authenticated, service_role;
revoke all on function public.ride_fare_for(public.zone_ride_fare_config, text, integer, integer, integer, text, integer, integer)
  from public, anon, authenticated, service_role;
revoke all on function public.ride_commission_for(bigint, integer) from public, anon, authenticated, service_role;

-- service: the admin server, after its own admin check
revoke all on function public.admin_set_zone_ride_fare(uuid, uuid, text, jsonb, text, uuid, text) from public, anon, authenticated;
grant execute on function public.admin_set_zone_ride_fare(uuid, uuid, text, jsonb, text, uuid, text) to service_role;
revoke all on function public.admin_set_zone_ride_settings(uuid, uuid, text, boolean, boolean, integer, text) from public, anon, authenticated;
grant execute on function public.admin_set_zone_ride_settings(uuid, uuid, text, boolean, boolean, integer, text) to service_role;
revoke all on function public.admin_set_ride_discount(uuid, integer) from public, anon, authenticated;
grant execute on function public.admin_set_ride_discount(uuid, integer) to service_role;

-- client: signed-in apps
revoke all on function public.zone_ride_types(uuid) from public, anon;
grant execute on function public.zone_ride_types(uuid) to authenticated, service_role;
