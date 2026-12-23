-- F7.5 — fare change confirmation (docs/superpowers/specs/2026-12-23-fare-change-confirmation-design.md).
--
-- The Bogo fare is not final yet, so it stays editable in the admin, but a change takes a deliberate,
-- confirmed action, and the database enforces it so a direct call (a developer, a script) needs the
-- same confirmation as the admin page.
--
-- admin_set_zone_fare gets two required arguments and refuses:
--   - a missing reason, or one under 10 or over 500 characters (trimmed);
--   - p_confirm_zone_name that isn't the zone's name (input trimmed, case-sensitive);
--   - p_expected_version_id that isn't the zone's newest version (created_at desc, id desc), or null:
--     two admins (or two tabs, or a double-clicked Save) never silently overwrite each other;
--   - a config equal to the current version (every pricing column and service_fee_bands).
-- The old 4-argument function is dropped, so no caller can skip the checks. Everything else is
-- unchanged (body from 20251204180000_fare_guards_service_fee.sql): validation, append-only versions,
-- service_zones.delivery_fee_base_centavos kept at the shortest-distance fee.
-- No change to fare_for_distance, quotes or errand pricing.
--
-- Grants: service_role only (web-admin server). Tests: supabase/tests/fare_change_confirmation.test.sql.

drop function if exists public.admin_set_zone_fare(uuid, uuid, jsonb, text);

create function public.admin_set_zone_fare(
  p_admin_id uuid,
  p_zone_id uuid,
  p_config jsonb,
  p_note text,
  p_expected_version_id uuid,
  p_confirm_zone_name text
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
  v_note text := btrim(coalesce(p_note, ''));
  v_zone_name text;
  v_over numeric;
  v_prev_over numeric := -1;
  v_key text;
  v_max_distance integer;
  v_prev integer := 0;
  v_band jsonb;
  v_up numeric;
  v_fee numeric;
  v_cur public.zone_fare_config;
  v_new public.zone_fare_config;
  v_row public.zone_fare_config;
begin
  perform public.assert_admin_profile(p_admin_id, null);

  -- A reason is required, so every version says why the fare changed.
  if char_length(v_note) < 10 then
    raise exception 'Write why you''re changing the fare (at least 10 characters).';
  end if;
  if char_length(v_note) > 500 then
    raise exception 'Keep the reason under 500 characters.';
  end if;

  -- One change per zone at a time, so the zone fee and the newest version agree.
  select z.name into v_zone_name from public.service_zones as z where z.id = p_zone_id for update;
  if not found then
    raise exception 'Zone not found.';
  end if;
  if p_confirm_zone_name is null or v_zone_name is distinct from btrim(p_confirm_zone_name) then
    raise exception 'Type the zone''s name exactly to confirm.';
  end if;

  -- The admin reviewed the newest version; anything newer since (another admin, another tab,
  -- a second click of Save) means the review is stale.
  select c.* into v_cur
  from public.zone_fare_config as c
  where c.zone_id = p_zone_id
  order by c.created_at desc, c.id desc
  limit 1;
  if p_expected_version_id is null or v_cur.id is distinct from p_expected_version_id then
    raise exception 'The fare changed since you opened it. Reload and review again.';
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
  v_new.min_fee_centavos := coalesce((p_config ->> 'min_fee_centavos')::numeric::bigint, 0);
  v_new.max_fee_centavos := (p_config ->> 'max_fee_centavos')::numeric::bigint;
  v_new.rounding_step_centavos := coalesce((p_config ->> 'rounding_step_centavos')::numeric::bigint, 100);
  v_new.max_distance_meters := coalesce((p_config ->> 'max_distance_meters')::numeric::integer, 20000);
  v_new.distance_basis := coalesce(p_config ->> 'distance_basis', 'store_to_dropoff');
  v_new.no_store_fee_centavos := (p_config ->> 'no_store_fee_centavos')::numeric::bigint;
  v_new.road_factor_permille := coalesce((p_config ->> 'road_factor_permille')::numeric::integer, 1300);
  v_new.service_fee_bands := coalesce((
    select jsonb_agg(jsonb_build_object(
      'over_centavos', (b ->> 'over_centavos')::numeric::bigint,
      'fee_centavos', (b ->> 'fee_centavos')::numeric::bigint))
    from jsonb_array_elements(v_service_bands) as b
  ), '[]'::jsonb);

  -- A save that changes nothing is refused, so every version is a real change.
  if (v_new.pricing_model, v_new.base_fee_centavos, v_new.included_meters, v_new.per_km_centavos,
      v_new.bands, v_new.min_fee_centavos, v_new.max_fee_centavos, v_new.rounding_step_centavos,
      v_new.max_distance_meters, v_new.distance_basis, v_new.no_store_fee_centavos,
      v_new.road_factor_permille, v_new.service_fee_bands)
     is not distinct from
     (v_cur.pricing_model, v_cur.base_fee_centavos, v_cur.included_meters, v_cur.per_km_centavos,
      v_cur.bands, v_cur.min_fee_centavos, v_cur.max_fee_centavos, v_cur.rounding_step_centavos,
      v_cur.max_distance_meters, v_cur.distance_basis, v_cur.no_store_fee_centavos,
      v_cur.road_factor_permille, v_cur.service_fee_bands) then
    raise exception 'This is the same as the current fare.';
  end if;

  -- Column checks enforce the remaining ranges; the admin UI validates the
  -- same rules first (validateFareConfig).
  insert into public.zone_fare_config (
    zone_id, pricing_model, base_fee_centavos, included_meters, per_km_centavos, bands,
    min_fee_centavos, max_fee_centavos, rounding_step_centavos, max_distance_meters,
    distance_basis, no_store_fee_centavos, road_factor_permille, service_fee_bands, note, created_by
  )
  values (
    p_zone_id,
    v_new.pricing_model,
    v_new.base_fee_centavos,
    v_new.included_meters,
    v_new.per_km_centavos,
    v_new.bands,
    v_new.min_fee_centavos,
    v_new.max_fee_centavos,
    v_new.rounding_step_centavos,
    v_new.max_distance_meters,
    v_new.distance_basis,
    v_new.no_store_fee_centavos,
    v_new.road_factor_permille,
    v_new.service_fee_bands,
    v_note,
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

revoke all on function public.admin_set_zone_fare(uuid, uuid, jsonb, text, uuid, text)
  from public, anon, authenticated;
grant execute on function public.admin_set_zone_fare(uuid, uuid, jsonb, text, uuid, text) to service_role;
