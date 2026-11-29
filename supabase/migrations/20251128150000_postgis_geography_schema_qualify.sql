-- PostGIS types live in extensions schema; RPCs use search_path = ''.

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
begin
  if v_rider_id is null then
    raise exception 'not authenticated';
  end if;

  insert into public.rider_presence (rider_id)
  values (v_rider_id)
  on conflict (rider_id) do nothing;

  if p_online then
    if p_zone_id is null then
      raise exception 'zone_id required when going online';
    end if;

    if not exists (
      select 1 from public.service_zones as z
      where z.id = p_zone_id and z.enabled = true
    ) then
      raise exception 'invalid or disabled zone';
    end if;

    update public.rider_presence
    set
      online = true,
      zone_id = p_zone_id,
      last_location = case
        when p_lng is not null and p_lat is not null then
          extensions.ST_SetSRID(extensions.ST_MakePoint(p_lng, p_lat), 4326)::extensions.geography
        else last_location
      end,
      last_location_at = case
        when p_lng is not null and p_lat is not null then now()
        else last_location_at
      end,
      updated_at = now()
    where rider_id = v_rider_id;
  else
    update public.rider_presence
    set
      online = false,
      updated_at = now()
    where rider_id = v_rider_id;
  end if;

  select * into v_row from public.rider_presence where rider_id = v_rider_id;
  return v_row;
end;
$$;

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
begin
  if v_rider_id is null then
    raise exception 'not authenticated';
  end if;

  if p_lng is null or p_lat is null then
    raise exception 'lng and lat required';
  end if;

  update public.rider_presence
  set
    last_location = extensions.ST_SetSRID(extensions.ST_MakePoint(p_lng, p_lat), 4326)::extensions.geography,
    last_location_at = now(),
    updated_at = now()
  where rider_id = v_rider_id
    and online = true;

  if not found then
    raise exception 'go online before updating location';
  end if;

  select * into v_row from public.rider_presence where rider_id = v_rider_id;
  return v_row;
end;
$$;

-- match_riders_nearby origin point cast
create or replace function public.match_riders_nearby(
  p_zone_slug text,
  p_lng double precision,
  p_lat double precision,
  p_kind text,
  p_settlement_mode text default 'rider_fronts_cod',
  p_estimated_goods_centavos bigint default 0,
  p_radius_meters double precision default 8000,
  p_limit integer default 20
)
returns table (
  rider_id uuid,
  vehicle_tier smallint,
  distance_meters double precision,
  available_float_centavos bigint,
  pabili_enabled boolean,
  padeliver_enabled boolean
)
language plpgsql
security definer
set search_path = ''
set statement_timeout = '3s'
as $$
declare
  v_zone_id uuid;
  v_origin extensions.geography;
  v_needed bigint;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;

  if p_kind not in ('pabili', 'padeliver') then
    raise exception 'invalid kind';
  end if;

  select z.id into v_zone_id
  from public.service_zones as z
  where z.slug = p_zone_slug and z.enabled = true;

  if v_zone_id is null then
    raise exception 'zone not found';
  end if;

  v_origin := extensions.ST_SetSRID(extensions.ST_MakePoint(p_lng, p_lat), 4326)::extensions.geography;
  v_needed := case
    when p_kind = 'pabili' and p_settlement_mode = 'rider_fronts_cod' then
      public.float_reserve_centavos(p_estimated_goods_centavos)
    else 0::bigint
  end;

  return query
  select
    pr.rider_id,
    rp.vehicle_tier,
    extensions.ST_Distance(pr.last_location, v_origin) as distance_meters,
    public.rider_available_float_centavos(
      pr.declared_cash_centavos,
      pr.reserved_float_centavos,
      rp.vehicle_tier
    ) as available_float_centavos,
    rp.pabili_enabled,
    rp.padeliver_enabled
  from public.rider_presence as pr
  inner join public.rider_profiles as rp on rp.profile_id = pr.rider_id
  where pr.online = true
    and pr.zone_id = v_zone_id
    and pr.last_location is not null
    and rp.kyc_status = 'approved'
    and (
      (p_kind = 'pabili' and rp.pabili_enabled)
      or (p_kind = 'padeliver' and rp.padeliver_enabled)
    )
    and extensions.ST_DWithin(pr.last_location, v_origin, p_radius_meters)
    and (
      v_needed = 0
      or public.rider_available_float_centavos(
        pr.declared_cash_centavos,
        pr.reserved_float_centavos,
        rp.vehicle_tier
      ) >= v_needed
    )
  order by distance_meters asc
  limit least(greatest(p_limit, 1), 50);
end;
$$;