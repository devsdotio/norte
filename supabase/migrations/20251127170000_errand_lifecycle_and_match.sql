-- F5.2 / F6.1 — float release, advance status, nearby riders, cancel active errand

-- ---------------------------------------------------------------------------
-- Release reserved float (idempotent per errand row)
-- ---------------------------------------------------------------------------
create or replace function public.release_errand_float(p_errand_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid;
  v_amount bigint;
begin
  select e.rider_id, e.reserved_float_centavos
  into v_rider_id, v_amount
  from public.errands as e
  where e.id = p_errand_id
  for update;

  if v_amount is null or v_amount <= 0 or v_rider_id is null then
    return;
  end if;

  update public.rider_presence
  set
    reserved_float_centavos = greatest(0, reserved_float_centavos - v_amount),
    updated_at = now()
  where rider_id = v_rider_id;

  update public.errands
  set
    reserved_float_centavos = 0,
    updated_at = now()
  where id = p_errand_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Rider advances errand (confirmed → … → delivered)
-- ---------------------------------------------------------------------------
create or replace function public.rider_advance_errand(
  p_errand_id uuid,
  p_to_status text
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
  v_allowed boolean := false;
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

  v_from := v_row.status;

  v_allowed := (
    v_from = 'confirmed' and p_to_status = 'purchasing' and v_row.kind = 'pabili'
  ) or (
    v_from = 'confirmed' and p_to_status = 'picking_up' and v_row.kind = 'padeliver'
  ) or (
    v_from = 'purchasing' and p_to_status = 'in_transit'
  ) or (
    v_from = 'picking_up' and p_to_status = 'in_transit'
  ) or (
    v_from = 'in_transit' and p_to_status = 'delivered'
  );

  if not v_allowed then
    raise exception 'invalid status transition';
  end if;

  update public.errands
  set
    status = p_to_status,
    updated_at = now()
  where id = p_errand_id
  returning * into v_row;

  if p_to_status = 'delivered' then
    perform public.release_errand_float(p_errand_id);
    select * into v_row from public.errands where id = p_errand_id;
  end if;

  perform public.log_errand_status_event(p_errand_id, v_from, p_to_status, v_rider_id);
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- Cancel active trip — customer or rider; releases float if reserved
-- ---------------------------------------------------------------------------
create or replace function public.cancel_active_errand(p_errand_id uuid)
returns public.errands
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_row public.errands;
  v_from text;
begin
  if v_actor is null then
    raise exception 'not authenticated';
  end if;

  select * into v_row
  from public.errands
  where id = p_errand_id
    and (customer_id = v_actor or rider_id = v_actor)
  for update;

  if not found then
    raise exception 'errand not found';
  end if;

  if v_row.status not in ('confirmed', 'purchasing', 'picking_up', 'in_transit') then
    raise exception 'cannot cancel errand in current status';
  end if;

  v_from := v_row.status;

  perform public.release_errand_float(p_errand_id);

  update public.errands
  set
    status = 'cancelled',
    confirm_expires_at = null,
    updated_at = now()
  where id = p_errand_id
  returning * into v_row;

  perform public.log_errand_status_event(p_errand_id, v_from, 'cancelled', v_actor);
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- Expire stale awaiting_confirm (customer re-pick) — callable by customer
-- ---------------------------------------------------------------------------
create or replace function public.customer_expire_rider_confirm(p_errand_id uuid)
returns public.errands
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer_id uuid := auth.uid();
  v_row public.errands;
  v_from text;
begin
  if v_customer_id is null then
    raise exception 'not authenticated';
  end if;

  select * into v_row
  from public.errands
  where id = p_errand_id and customer_id = v_customer_id
  for update;

  if not found then
    raise exception 'errand not found';
  end if;

  if v_row.status != 'awaiting_confirm' then
    raise exception 'errand not awaiting confirm';
  end if;

  if v_row.confirm_expires_at is null or v_row.confirm_expires_at > now() then
    raise exception 'confirm window still active';
  end if;

  v_from := v_row.status;

  update public.errands
  set
    status = 'awaiting_rider',
    rider_id = null,
    confirm_expires_at = null,
    updated_at = now()
  where id = p_errand_id
  returning * into v_row;

  perform public.log_errand_status_event(p_errand_id, v_from, 'awaiting_rider', v_customer_id);
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- F5.2 — nearby eligible riders (PostGIS)
-- ---------------------------------------------------------------------------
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

grant execute on function public.release_errand_float(uuid) to authenticated;
grant execute on function public.rider_advance_errand(uuid, text) to authenticated;
grant execute on function public.cancel_active_errand(uuid) to authenticated;
grant execute on function public.customer_expire_rider_confirm(uuid) to authenticated;
grant execute on function public.match_riders_nearby(
  text,
  double precision,
  double precision,
  text,
  text,
  bigint,
  double precision,
  integer
) to authenticated;