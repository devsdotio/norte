-- F5.2 — nearby riders on the customer Home map (preview only)
--
-- The customer Home header shows a small map of riders online around the
-- customer's place, so they can see Norte is live before ordering. This is a
-- picture, not a picker: matching and the rider list stay in
-- match_riders_nearby, which is unchanged.
--
-- Privacy (SCALABILITY.md "do not broadcast all rider locations"):
--   - no rider ids, names, tiers or cash come back;
--   - positions are snapped to a ~250 m grid and returned per cell with a
--     count; the caller's origin is snapped to the same grid and the 5 km cut
--     is made cell-to-cell, so moving the origin can't reveal exact points;
--   - a cell is shown only when it holds 2+ riders (k = 2), so one rider is
--     never a dot that can be followed; `total` still counts every rider
--     (a number with no position). With no shown cell, one row comes back
--     with null lng/lat carrying only the total;
--   - only riders who are online, approved, taking Pabili or Padeliver, in
--     the zone, with a location from the last 10 minutes (last_location_at);
--     at most 12 cells.
-- Read only; no trust or money state changes (ADR-016).
-- Hot path: uses the rider_presence partial index on online + GIST on
-- last_location (same filters as match_riders_nearby).

create or replace function public.nearby_riders_preview(
  p_zone_slug text,
  p_lng double precision,
  p_lat double precision
)
returns table (
  lng double precision,
  lat double precision,
  riders integer,
  total integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  -- ~250 m in latitude; longitude cells are a little narrower near Bogo (11° N).
  v_grid constant double precision := 0.00225;
  v_zone_id uuid;
  v_origin extensions.geography;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;

  if p_lng is null or p_lat is null
     or p_lng not between -180 and 180
     or p_lat not between -90 and 90 then
    raise exception 'invalid point';
  end if;

  select z.id into v_zone_id
  from public.service_zones as z
  where z.slug = p_zone_slug and z.enabled = true;

  if v_zone_id is null then
    raise exception 'zone not found';
  end if;

  -- Snap the origin: the answer depends only on grid cells, never on exact points.
  v_origin := extensions.ST_SetSRID(
    extensions.ST_MakePoint(round(p_lng / v_grid) * v_grid, round(p_lat / v_grid) * v_grid),
    4326
  )::extensions.geography;

  return query
  with near as (
    select
      round(extensions.ST_X(pr.last_location::extensions.geometry) / v_grid) * v_grid as cell_lng,
      round(extensions.ST_Y(pr.last_location::extensions.geometry) / v_grid) * v_grid as cell_lat
    from public.rider_presence as pr
    inner join public.rider_profiles as rp on rp.profile_id = pr.rider_id
    where pr.online = true
      and pr.zone_id = v_zone_id
      and pr.last_location is not null
      and pr.last_location_at > now() - interval '10 minutes'
      and rp.kyc_status = 'approved'
      and (rp.pabili_enabled or rp.padeliver_enabled)
      -- Index prefilter only: wider than 5 km by a cell diagonal, so it never decides the edge.
      and extensions.ST_DWithin(pr.last_location, v_origin, 5400)
  ),
  cells as (
    select n.cell_lng, n.cell_lat, count(*)::integer as riders
    from near as n
    group by n.cell_lng, n.cell_lat
  ),
  inside as (
    -- The real 5 km cut: snapped cell to snapped origin.
    select c.*
    from cells as c
    where extensions.ST_DWithin(
      extensions.ST_SetSRID(extensions.ST_MakePoint(c.cell_lng, c.cell_lat), 4326)::extensions.geography,
      v_origin,
      5000
    )
  ),
  counted as (
    select coalesce(sum(i.riders), 0)::integer as n from inside as i
  ),
  shown as (
    select i.cell_lng, i.cell_lat, i.riders
    from inside as i
    where i.riders >= 2
    order by i.riders desc, i.cell_lng, i.cell_lat
    limit 12
  )
  select s.cell_lng, s.cell_lat, s.riders, k.n
  from shown as s cross join counted as k
  union all
  select null::double precision, null::double precision, 0, k.n
  from counted as k
  where not exists (select 1 from shown);
end;
$$;

revoke all on function public.nearby_riders_preview(text, double precision, double precision)
  from public, anon;
grant execute on function public.nearby_riders_preview(text, double precision, double precision)
  to authenticated;
