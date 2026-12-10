-- F7.5 / ADR-026 — distance-based delivery fees, configured per zone by ops.
--
-- `zone_fare_config` holds every version of a zone's fare rules (append-only,
-- enforced by a trigger; the newest row is current). `fare_for_distance()` is
-- the one pricing rule: quotes (step 3) price with it, and
-- `computeDeliveryFeeCentavos()` in @norte/shared mirrors it for previews —
-- both run the cases in packages/shared/src/domain/fare-cases.json.
--
-- Every zone is seeded as flat at its current `delivery_fee_base_centavos`, so
-- nothing changes until ops edits it. Until distance quotes ship,
-- `create_errand` still charges `service_zones.delivery_fee_base_centavos`;
-- `admin_set_zone_fare` keeps it at the new config's fee for the shortest
-- distance, so a bands or per-km config never leaves errands at ₱0.

-- ---------------------------------------------------------------------------
-- 1. Table
-- ---------------------------------------------------------------------------
create table public.zone_fare_config (
  id uuid primary key default gen_random_uuid(),
  -- restrict: deleting a zone must not erase the prices errands were charged
  zone_id uuid not null references public.service_zones (id) on delete restrict,
  pricing_model text not null check (pricing_model in ('flat', 'per_km', 'bands')),
  base_fee_centavos bigint not null check (base_fee_centavos between 0 and 1000000),
  included_meters integer not null default 0 check (included_meters between 0 and 100000),
  per_km_centavos bigint not null default 0 check (per_km_centavos between 0 and 1000000),
  -- [{"up_to_meters": int, "fee_centavos": int}, …] ascending; only for 'bands'
  bands jsonb not null default '[]'::jsonb check (jsonb_typeof(bands) = 'array'),
  min_fee_centavos bigint not null default 0 check (min_fee_centavos between 0 and 1000000),
  max_fee_centavos bigint check (max_fee_centavos is null or max_fee_centavos between 0 and 1000000),
  rounding_step_centavos bigint not null default 100 check (rounding_step_centavos between 1 and 10000),
  max_distance_meters integer not null default 20000 check (max_distance_meters between 1000 and 100000),
  distance_basis text not null default 'store_to_dropoff'
    check (distance_basis in ('store_to_dropoff', 'rider_store_dropoff')),
  no_store_fee_centavos bigint not null check (no_store_fee_centavos between 0 and 1000000),
  road_factor_permille integer not null default 1300 check (road_factor_permille between 1000 and 2000),
  note text check (note is null or length(note) <= 500),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  constraint zone_fare_config_max_over_min
    check (max_fee_centavos is null or max_fee_centavos >= min_fee_centavos)
);

create index zone_fare_config_zone_created_idx
  on public.zone_fare_config (zone_id, created_at desc, id desc);

alter table public.zone_fare_config enable row level security;

-- Fares are public information for enabled zones (customers see how a fee is made).
create policy zone_fare_config_select_enabled
  on public.zone_fare_config
  for select
  to authenticated
  using (
    exists (
      select 1 from public.service_zones as z
      where z.id = zone_fare_config.zone_id and z.enabled
    )
  );

revoke all on table public.zone_fare_config from anon, authenticated, service_role;
-- Apps read the rules, not who set them or ops' notes.
grant select (
  id, zone_id, pricing_model, base_fee_centavos, included_meters, per_km_centavos, bands,
  min_fee_centavos, max_fee_centavos, rounding_step_centavos, max_distance_meters,
  distance_basis, no_store_fee_centavos, road_factor_permille, created_at
) on table public.zone_fare_config to authenticated;
grant select on table public.zone_fare_config to service_role;

-- Versions are history: not even the owner may change or remove one.
create or replace function public.zone_fare_config_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Fare versions cannot be changed or deleted; save a new version instead.'
    using errcode = '42501';
end;
$$;

create trigger zone_fare_config_append_only
  before update or delete on public.zone_fare_config
  for each row
  execute function public.zone_fare_config_append_only();

create trigger zone_fare_config_no_truncate
  before truncate on public.zone_fare_config
  for each statement
  execute function public.zone_fare_config_append_only();

-- ---------------------------------------------------------------------------
-- 2. The pricing rule (mirrors computeDeliveryFeeCentavos)
--    price by model → round up to the step → minimum → maximum.
--    null = beyond the distance this zone serves.
-- ---------------------------------------------------------------------------
create or replace function public.fare_for_distance(
  p_pricing_model text,
  p_base_fee_centavos bigint,
  p_included_meters integer,
  p_per_km_centavos bigint,
  p_bands jsonb,
  p_min_fee_centavos bigint,
  p_max_fee_centavos bigint,
  p_rounding_step_centavos bigint,
  p_max_distance_meters integer,
  p_meters integer
)
returns bigint
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_fee bigint;
  v_extra bigint;
begin
  if p_meters is null or p_meters < 0 then
    raise exception 'distance must be 0 metres or more';
  end if;
  if p_pricing_model is null then
    raise exception 'no fare is set for this zone';
  end if;
  if p_base_fee_centavos is null or p_min_fee_centavos is null
     or p_max_distance_meters is null or coalesce(p_rounding_step_centavos, 0) < 1 then
    raise exception 'incomplete fare config';
  end if;

  if p_meters > p_max_distance_meters then
    return null;
  end if;

  if p_pricing_model = 'flat' then
    v_fee := p_base_fee_centavos;
  elsif p_pricing_model = 'per_km' then
    if p_included_meters is null or p_per_km_centavos is null then
      raise exception 'incomplete fare config';
    end if;
    v_extra := greatest(0, p_meters - p_included_meters);
    -- Pro rata per metre, rounded up to the centavo (integer ceil division).
    v_fee := p_base_fee_centavos + (v_extra * p_per_km_centavos + 999) / 1000;
  elsif p_pricing_model = 'bands' then
    select (b ->> 'fee_centavos')::numeric::bigint into v_fee
    from jsonb_array_elements(coalesce(p_bands, '[]'::jsonb)) as b
    where p_meters <= (b ->> 'up_to_meters')::numeric
    order by (b ->> 'up_to_meters')::numeric
    limit 1;
    if v_fee is null then
      return null;
    end if;
  else
    raise exception 'unknown pricing model %', p_pricing_model;
  end if;

  v_fee := ((v_fee + p_rounding_step_centavos - 1) / p_rounding_step_centavos) * p_rounding_step_centavos;
  v_fee := greatest(v_fee, p_min_fee_centavos);
  if p_max_fee_centavos is not null then
    v_fee := least(v_fee, p_max_fee_centavos);
  end if;
  return v_fee;
end;
$$;

-- Same rule, read from a stored version.
create or replace function public.fare_for_config(p_config public.zone_fare_config, p_meters integer)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select public.fare_for_distance(
    p_config.pricing_model, p_config.base_fee_centavos, p_config.included_meters,
    p_config.per_km_centavos, p_config.bands, p_config.min_fee_centavos,
    p_config.max_fee_centavos, p_config.rounding_step_centavos,
    p_config.max_distance_meters, p_meters
  );
$$;

-- The version in force for a zone (caller's own privileges apply).
create or replace function public.zone_current_fare(p_zone_id uuid)
returns public.zone_fare_config
language sql
stable
security invoker
set search_path = ''
as $$
  select c.*
  from public.zone_fare_config as c
  where c.zone_id = p_zone_id
  order by c.created_at desc, c.id desc
  limit 1;
$$;

-- ---------------------------------------------------------------------------
-- 3. Ops writes a new version (mirrors validateFareConfig)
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

  -- Column checks enforce the remaining ranges; the admin UI validates the
  -- same rules first (validateFareConfig).
  insert into public.zone_fare_config (
    zone_id, pricing_model, base_fee_centavos, included_meters, per_km_centavos, bands,
    min_fee_centavos, max_fee_centavos, rounding_step_centavos, max_distance_meters,
    distance_basis, no_store_fee_centavos, road_factor_permille, note, created_by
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
-- 4. Grants
-- ---------------------------------------------------------------------------
revoke all on function public.zone_fare_config_append_only() from public, anon, authenticated;
revoke all on function public.fare_for_distance(text, bigint, integer, bigint, jsonb, bigint, bigint, bigint, integer, integer) from public, anon, authenticated;
revoke all on function public.fare_for_config(public.zone_fare_config, integer) from public, anon, authenticated;
revoke all on function public.zone_current_fare(uuid) from public, anon, authenticated;
revoke all on function public.admin_set_zone_fare(uuid, uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.admin_set_zone_fare(uuid, uuid, jsonb, text) to service_role;

-- ---------------------------------------------------------------------------
-- 5. Seed: today's flat fee for every zone
-- ---------------------------------------------------------------------------
insert into public.zone_fare_config (
  zone_id, pricing_model, base_fee_centavos, no_store_fee_centavos, note
)
select z.id, 'flat', z.delivery_fee_base_centavos, z.delivery_fee_base_centavos,
       'Seeded from the flat zone fee (ADR-026)'
from public.service_zones as z;
