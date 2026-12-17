-- F5.2 / F5.3 — the server checks every rider location before storing it.
--
-- rider_update_location stored any point sent, as often as it was sent. A rider could place themselves anywhere (or
-- outside the zone), and a phone could rewrite the hot rider_presence row and its GIST index every second.
-- Now, for rider_update_location and the position sent with rider_set_online:
--   - coordinates must be real numbers in range (no NaN, no infinity);
--   - the point must be inside the rider's zone (still enabled) or within 1 km of its boundary
--     (PHASE1_BOGO.riderZoneBufferMeters: GPS drift and roads along the edge). Outside it, nothing is stored and the
--     rider sees why; after 10 minutes without a location they stop being offered (rider_location_is_fresh);
--   - an update within 5 seconds of the last stored one is skipped without an error
--     (PHASE1_BOGO.riderLocationMinWriteSeconds; the app sends at most every 15 s, LOCATION_PUSH_RULES).
-- "Online" already means approved: suspension or send-back forces the rider offline (rider_profiles_force_offline).

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. rider_checked_point: the stored point, or an error the rider can act on. Internal.
-- ---------------------------------------------------------------------------
create or replace function public.rider_checked_point(
  p_zone_id uuid,
  p_lng double precision,
  p_lat double precision
)
returns extensions.geography
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_point extensions.geography;
  v_zone public.service_zones;
begin
  if p_lng is null or p_lat is null then
    raise exception 'lng and lat required';
  end if;

  -- NaN compares above every number in Postgres, so it fails these ranges too.
  if not (p_lng between -180 and 180 and p_lat between -90 and 90) then
    raise exception 'That location isn''t valid. Please try again.';
  end if;

  -- A zone ops turned off takes no new positions (riders there stop being fresh, then offered).
  select * into v_zone from public.service_zones as z where z.id = p_zone_id and z.enabled;
  if not found then
    raise exception 'invalid or disabled zone';
  end if;

  v_point := extensions.ST_SetSRID(extensions.ST_MakePoint(p_lng, p_lat), 4326)::extensions.geography;

  if not extensions.ST_DWithin(v_zone.boundary, v_point, 1000) then
    raise exception 'You''re outside %. Norte works only inside it, so you won''t get jobs from there.', v_zone.name;
  end if;

  return v_point;
end;
$$;

comment on function public.rider_checked_point(uuid, double precision, double precision) is
  'F5.2: a rider position checked before it is stored: valid coordinates, inside the zone or within 1 km of it.';

revoke all on function public.rider_checked_point(uuid, double precision, double precision)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. rider_update_location: from 20251128150000_postgis_geography_schema_qualify.sql, with the checks; a skipped
--    update reads only (no lock), a stored one is a single conditional write.
-- ---------------------------------------------------------------------------
create or replace function public.rider_update_location(
  p_lng double precision,
  p_lat double precision
)
returns public.rider_presence
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
  v_row public.rider_presence;
  v_point extensions.geography;
begin
  if v_rider_id is null then
    raise exception 'not authenticated';
  end if;

  if p_lng is null or p_lat is null then
    raise exception 'lng and lat required';
  end if;

  -- Read without a lock: a skipped update must not lock the hot row (customer picks and accepts lock it).
  select * into v_row
  from public.rider_presence
  where rider_id = v_rider_id and online = true;

  if not found then
    raise exception 'go online before updating location';
  end if;

  -- Too soon after the last stored position: keep it, no write (the app treats this as sent).
  if v_row.last_location_at > now() - interval '5 seconds' then
    return v_row;
  end if;

  v_point := public.rider_checked_point(v_row.zone_id, p_lng, p_lat);

  -- Conditional write: still online, in the same zone, and nothing newer was stored in between.
  update public.rider_presence
  set
    last_location = v_point,
    last_location_at = now(),
    updated_at = now()
  where rider_id = v_rider_id
    and online = true
    and zone_id = v_row.zone_id
    and (last_location_at is null or last_location_at <= now() - interval '5 seconds')
  returning * into v_row;

  if not found then
    select * into v_row from public.rider_presence where rider_id = v_rider_id;
    if not coalesce(v_row.online, false) then
      raise exception 'go online before updating location';
    end if;
  end if;

  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. rider_set_online: from 20251204170000_rider_credit_per_job.sql, the position checked the same way.
-- ---------------------------------------------------------------------------

create or replace function public.rider_set_online(
  p_online boolean,
  p_zone_id uuid default null,
  p_lng double precision default null,
  p_lat double precision default null
)
returns public.rider_presence
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
  v_row public.rider_presence;
  v_min bigint;
  v_point extensions.geography;
begin
  if v_rider_id is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  -- Going offline is always allowed (sign-out, suspension).
  if not coalesce(p_online, false) then
    update public.rider_presence
    set online = false, updated_at = now()
    where rider_id = v_rider_id
    returning * into v_row;
    return v_row;
  end if;

  perform public.rider_assert_approved(v_rider_id);

  -- ADR-028: enough prepaid commission credit to go online.
  select s.min_online_credit_centavos into v_min from public.payment_settings as s where s.id;
  if public.rider_credit_available_centavos(v_rider_id) < coalesce(v_min, 0) then
    raise exception 'Top up at least ₱% of credit to go online.', to_char(v_min / 100.0, 'FM999,999,990');
  end if;

  if p_zone_id is null then
    raise exception 'zone_id required when going online';
  end if;

  if not exists (
    select 1 from public.service_zones as z
    where z.id = p_zone_id and z.enabled = true
  ) then
    raise exception 'invalid or disabled zone';
  end if;

  -- A position sent with going online is checked like every later update (valid, inside the zone).
  if p_lng is not null and p_lat is not null then
    v_point := public.rider_checked_point(p_zone_id, p_lng, p_lat);
  end if;

  insert into public.rider_presence (rider_id)
  values (v_rider_id)
  on conflict (rider_id) do nothing;

  update public.rider_presence
  set
    online = true,
    zone_id = p_zone_id,
    last_location = coalesce(v_point, last_location),
    last_location_at = case when v_point is not null then now() else last_location_at end,
    updated_at = now()
  where rider_id = v_rider_id
  returning * into v_row;

  return v_row;
end;
$$;
