-- Audit fixes 2026-12-21 (rider safety + errand integrity). No new tables.
--
--   1. customer_match_riders  as in 20251230090000, but `available_float_centavos` no longer reports the rider's
--      cash: it returns what THIS errand needs fronted (the item budget on a rider-fronts-COD Pabili, else 0).
--      Every listed rider can already cover it (match_riders_nearby filters on float), so the customer learns
--      nothing new, and a customer can no longer see which nearby rider carries the most cash. The column is
--      kept so installed app builds still parse the row. The caller's own rider account is left out of the list.
--   2. fastest_make_offers    as in 20251230090000, plus: never offers an errand to its own customer
--      (one app, ADR-043: a customer can also be an online rider). customer_select_rider already refuses this.
--   3. rider_accept_offer     as in 20251230090000, plus the same own-order refusal, so self-orders can't inflate
--      the delivered count that lifts the new-customer cap (ADR-033), the track record or ratings.
--   4. rider_advance_errand   as in 20251129140000, but purchasing → in_transit is only for a Pabili the rider
--      did not pay for. A rider-fronts-COD Pabili moves on through rider_submit_receipt (receipt, 110% check,
--      service-fee band); skipping it left the errand stuck, since settling then needs a receipt.
-- Copied bodies are verbatim except the lines marked "audit 2026-12-21".

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. customer_match_riders
-- ---------------------------------------------------------------------------
create or replace function public.customer_match_riders(p_errand_id uuid)
returns table (
  rider_id uuid,
  vehicle_tier smallint,
  distance_meters double precision,
  available_float_centavos bigint,
  snap_lng double precision,
  snap_lat double precision
)
language plpgsql
security definer
set search_path = ''
set statement_timeout = '3s'
as $$
declare
  -- Same ~250 m grid as nearby_riders_preview (F5.2).
  v_grid constant double precision := 0.00225;
  v_customer_id uuid := auth.uid();
  v_errand public.errands;
  v_zone_slug text;
  v_origin extensions.geography;
begin
  if v_customer_id is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  select * into v_errand
  from public.errands as e
  where e.id = p_errand_id and e.customer_id = v_customer_id;

  if not found then
    raise exception 'errand not found';
  end if;

  if v_errand.status <> 'awaiting_rider' then
    raise exception 'errand not awaiting rider';
  end if;

  v_origin := coalesce(v_errand.pickup_location, v_errand.dropoff_location);
  if v_origin is null then
    raise exception 'errand has no pickup or drop-off pin';
  end if;

  select z.slug into v_zone_slug from public.service_zones as z where z.id = v_errand.zone_id;

  return query
  select
    m.rider_id,
    m.vehicle_tier,
    (round(m.distance_meters / 100.0) * 100)::double precision,
    -- audit 2026-12-21: what this errand needs fronted, never the rider's cash.
    case
      when v_errand.kind = 'pabili' and v_errand.settlement_mode = 'rider_fronts_cod'
        then v_errand.estimated_goods_centavos
      else 0::bigint
    end,
    (round(extensions.ST_X(pr.last_location::extensions.geometry) / v_grid) * v_grid)::double precision,
    (round(extensions.ST_Y(pr.last_location::extensions.geometry) / v_grid) * v_grid)::double precision
  from public.match_riders_nearby(
    v_zone_slug,
    extensions.ST_X(v_origin::extensions.geometry),
    extensions.ST_Y(v_origin::extensions.geometry),
    v_errand.kind,
    v_errand.settlement_mode,
    v_errand.estimated_goods_centavos,
    p_limit => 50,
    p_delivery_fee_centavos => case
      when v_errand.fare_basis = 'rider_store_dropoff' then null
      else v_errand.delivery_fee_centavos
    end
  ) as m
  join public.rider_presence as pr on pr.rider_id = m.rider_id
  where m.rider_id <> v_customer_id  -- audit 2026-12-21: never the caller's own rider account
    and not exists (
      select 1 from public.errand_rider_releases as rr
      where rr.errand_id = p_errand_id and rr.rider_id = m.rider_id
    )
    and not exists (
      select 1 from public.errands as e
      where e.rider_id = m.rider_id
        and e.id <> p_errand_id
        and e.status not in ('delivered', 'cancelled', 'disputed')
    )
  order by round(m.distance_meters / 100.0) asc, m.rider_id
  limit 20;
end;
$$;

comment on function public.customer_match_riders(uuid) is
  'F2.2 / F5.2 / F2.8 (audit 2026-12-21: no rider cash, no own rider account): eligible riders for the caller''s own errand awaiting a rider, nearest first, distance rounded to 100 m, position snapped to ~250 m for the picker map.';

revoke all on function public.customer_match_riders(uuid) from public, anon;
grant execute on function public.customer_match_riders(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. fastest_make_offers
-- ---------------------------------------------------------------------------
create or replace function public.fastest_make_offers(p_errand_id uuid, p_round smallint)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_errand public.errands;
  v_zone_slug text;
  v_origin extensions.geography;
  v_radius double precision;
  v_count integer := 0;
  r record;
begin
  select * into v_errand from public.errands as e where e.id = p_errand_id;
  if not found then
    return 0;
  end if;
  if v_errand.status <> 'awaiting_rider' then
    return 0;
  end if;
  -- ADR-027: only the store → drop-off basis has one fee for every offered rider.
  if v_errand.fare_basis = 'rider_store_dropoff' then
    return 0;
  end if;
  v_origin := coalesce(v_errand.pickup_location, v_errand.dropoff_location);
  if v_origin is null then
    return 0;
  end if;
  -- Each round runs once per errand.
  insert into public.job_offer_rounds (job_kind, job_id, round)
  values ('errand', p_errand_id, p_round)
  on conflict do nothing;
  if not found then
    return 0;
  end if;
  select z.slug into v_zone_slug from public.service_zones as z where z.id = v_errand.zone_id;
  v_radius := case when p_round = 1 then 5000 else 8000 end;

  for r in
    select m.rider_id
    from public.match_riders_nearby(
      v_zone_slug,
      extensions.ST_X(v_origin::extensions.geometry),
      extensions.ST_Y(v_origin::extensions.geometry),
      v_errand.kind,
      v_errand.settlement_mode,
      v_errand.estimated_goods_centavos,
      v_radius,
      50,
      v_errand.delivery_fee_centavos
    ) as m
    where m.rider_id <> v_errand.customer_id  -- audit 2026-12-21: never the customer's own rider account
      and not exists (
        select 1 from public.errand_rider_releases as rr
        where rr.errand_id = p_errand_id and rr.rider_id = m.rider_id
      )
      and not exists (
        select 1 from public.errands as e
        where e.rider_id = m.rider_id
          and e.id <> p_errand_id
          and e.status not in ('delivered', 'cancelled', 'disputed')
      )
      -- Round 2 goes to riders who were not offered the job in round 1.
      and not exists (
        select 1 from public.job_offers as o
        where o.job_kind = 'errand' and o.job_id = p_errand_id and o.rider_id = m.rider_id
      )
    order by m.distance_meters asc, m.rider_id
    limit 5
  loop
    insert into public.job_offers (job_kind, job_id, rider_id, round, status, expires_at)
    values ('errand', p_errand_id, r.rider_id, p_round, 'open', now() + interval '45 seconds')
    on conflict (job_kind, job_id, rider_id, round) do nothing;
    if found then
      v_count := v_count + 1;
      perform public.push_enqueue(r.rider_id, 'job_offer',
        jsonb_build_object('errandId', p_errand_id, 'errandKind', v_errand.kind));
    end if;
  end loop;
  return v_count;
end;
$$;

revoke all on function public.fastest_make_offers(uuid, smallint) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. rider_accept_offer
-- ---------------------------------------------------------------------------
create or replace function public.rider_accept_offer(p_offer_id uuid)
returns public.errands
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
  v_offer public.job_offers;
  v_row public.errands;
  v_reserve bigint := 0;
  v_tier smallint;
  v_declared bigint;
  v_reserved bigint;
  v_hold bigint;
  v_zone uuid;
  v_online boolean;
  v_kyc text;
  v_pabili boolean;
  v_padeliver boolean;
  v_location_at timestamptz;
begin
  if v_rider_id is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  select * into v_offer
  from public.job_offers as o
  where o.id = p_offer_id and o.job_kind = 'errand';
  if not found or v_offer.rider_id <> v_rider_id then
    raise exception 'offer not found' using errcode = 'P0002';
  end if;

  perform public.rider_assert_approved(v_rider_id);

  -- Lock order: errand first, then the offer and the rider's presence (same as the pick paths).
  select * into v_row from public.errands as e where e.id = v_offer.job_id for update;
  if not found or v_row.status <> 'awaiting_rider' then
    raise exception 'This errand was already taken.' using errcode = '22023';
  end if;
  -- audit 2026-12-21: a customer who is also a rider never takes their own order.
  if v_row.customer_id = v_rider_id then
    raise exception 'You can''t take your own order.' using errcode = '42501';
  end if;

  select * into v_offer from public.job_offers as o where o.id = p_offer_id for update;
  if v_offer.status <> 'open' then
    raise exception 'This offer is no longer open.' using errcode = '22023';
  end if;
  if v_offer.expires_at <= now() then
    raise exception 'This offer has expired.' using errcode = '22023';
  end if;

  select pr.zone_id, pr.online, pr.declared_cash_centavos, pr.reserved_float_centavos,
         rp.vehicle_tier, rp.kyc_status, rp.pabili_enabled, rp.padeliver_enabled, pr.last_location_at
  into v_zone, v_online, v_declared, v_reserved, v_tier, v_kyc, v_pabili, v_padeliver, v_location_at
  from public.rider_presence as pr
  join public.rider_profiles as rp on rp.profile_id = pr.rider_id
  where pr.rider_id = v_rider_id
  for update of pr;
  if not found then
    raise exception 'rider not found';
  end if;
  if v_kyc <> 'approved' then
    raise exception 'rider not approved';
  end if;
  if not v_online then
    raise exception 'rider not online';
  end if;
  -- Same as the pick path (20251217090000): no job on a stale location.
  if not public.rider_location_is_fresh(v_location_at) then
    raise exception 'rider location is out of date';
  end if;
  if v_zone is distinct from v_row.zone_id then
    raise exception 'rider is outside this errand zone';
  end if;
  if v_row.kind = 'pabili' and not v_pabili then
    raise exception 'rider does not accept pabili';
  end if;
  if v_row.kind = 'padeliver' and not v_padeliver then
    raise exception 'rider does not accept padeliver';
  end if;
  if exists (
    select 1 from public.errand_rider_releases as rr
    where rr.errand_id = v_row.id and rr.rider_id = v_rider_id
  ) then
    raise exception 'This rider gave this errand back.';
  end if;
  if exists (
    select 1 from public.errands as e
    where e.rider_id = v_rider_id
      and e.id <> v_row.id
      and e.status not in ('delivered', 'cancelled', 'disputed')
  ) then
    raise exception 'rider already has an active errand';
  end if;

  if v_row.settlement_mode = 'rider_fronts_cod' and v_row.kind = 'pabili' then
    v_reserve := public.float_reserve_centavos(v_row.estimated_goods_centavos);
    if v_reserve > public.rider_available_float_centavos(v_declared, v_reserved, v_tier) then
      raise exception 'rider insufficient float for this job';
    end if;
  end if;

  -- ADR-028: hold this job's commission from the rider's credit.
  v_hold := public.commission_for_delivery_fee(v_row.delivery_fee_centavos);
  if v_hold > 0 then
    perform public.rider_credit_lock(v_rider_id);
    if public.rider_credit_available_centavos(v_rider_id) < v_hold then
      raise exception 'Not enough credit for this job''s commission. Top up, then accept.';
    end if;
    insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, job_kind, job_id, actor_id)
    values (v_rider_id, 'hold', -v_hold, 'errand', v_row.id, v_rider_id);
  end if;

  if v_reserve > 0 then
    update public.rider_presence
    set reserved_float_centavos = v_reserved + v_reserve, updated_at = now()
    where rider_id = v_rider_id;
  end if;

  update public.errands
  set
    rider_id = v_rider_id,
    status = 'confirmed',
    reserved_float_centavos = v_reserve,
    confirm_expires_at = null,
    updated_at = now()
  where id = v_row.id
  returning * into v_row;

  perform public.log_errand_status_event(v_row.id, 'awaiting_rider', 'confirmed', v_rider_id);

  update public.job_offers
  set status = 'accepted', responded_at = now()
  where id = v_offer.id;
  update public.job_offers
  set status = 'lost', responded_at = now()
  where job_kind = 'errand' and job_id = v_row.id and id <> v_offer.id and status = 'open';
  -- One active job per rider: their other open offers close too.
  update public.job_offers
  set status = 'lost', responded_at = now()
  where rider_id = v_rider_id and id <> v_offer.id and status = 'open';

  return v_row;
end;
$$;

revoke all on function public.rider_accept_offer(uuid) from public, anon, authenticated, service_role;
grant execute on function public.rider_accept_offer(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. rider_advance_errand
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

  if p_to_status = 'delivered' then
    raise exception 'settle the door payment with rider_settle_errand';
  end if;

  select * into v_row
  from public.errands
  where id = p_errand_id and rider_id = v_rider_id
  for update;

  if not found then
    raise exception 'errand not found';
  end if;

  v_from := v_row.status;

  -- audit 2026-12-21: a rider-fronts-COD Pabili leaves `purchasing` only through rider_submit_receipt.
  if v_from = 'purchasing' and p_to_status = 'in_transit'
     and v_row.kind = 'pabili' and v_row.settlement_mode = 'rider_fronts_cod' then
    raise exception 'Take the receipt photo first, then head to the drop-off.' using errcode = '22023';
  end if;

  v_allowed := (
    v_from = 'confirmed' and p_to_status = 'purchasing' and v_row.kind = 'pabili'
  ) or (
    v_from = 'confirmed' and p_to_status = 'picking_up' and v_row.kind = 'padeliver'
  ) or (
    v_from = 'purchasing' and p_to_status = 'in_transit'
  ) or (
    v_from = 'picking_up' and p_to_status = 'in_transit'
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

  perform public.log_errand_status_event(p_errand_id, v_from, p_to_status, v_rider_id);
  return v_row;
end;
$$;

revoke all on function public.rider_advance_errand(uuid, text) from public, anon;
grant execute on function public.rider_advance_errand(uuid, text) to authenticated, service_role;
