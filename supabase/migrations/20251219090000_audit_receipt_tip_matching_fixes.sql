-- Audit fixes (2026-12-16): four database bugs found in a code audit.
--
-- 1. rider_submit_receipt accepted any path under the errand folder without checking that the photo was uploaded, so a
--    rider could set the goods total the customer pays at the door with no receipt photo. It now looks the object up
--    in Storage (the rider's own upload in `errand-receipts`), as rider_submit_dropoff_proof already does.
-- 2. rider_settle_errand took a tip that only the rider typed and the customer never confirmed, so a rider could log
--    the customer's change as a tip. Tips are no longer recorded; the app no longer asks for one. Change stays
--    cash collected minus the amount due. p_tip_centavos stays so older apps still settle, and it is ignored.
-- 3. match_riders_nearby was callable by any signed-in user from any point and returned each rider's exact distance,
--    so a few calls from different points located any online rider. The app now calls customer_match_riders, bound to
--    the customer's own errand awaiting a rider, which rounds distance to 100 m. match_riders_nearby is internal.
-- 4. quote_rider_fees kept a 5-minute freshness rule while the rider list uses 10 minutes (rider_location_is_fresh,
--    20251217090000), so a rider last seen 5-10 minutes ago was listed but never priced. Its rider leg (on the
--    customer's own quote rows) is now rounded up to 100 m before pricing, for the same reason as point 3.
--
-- Function bodies are the latest ones (named per section) with only the changes above. create or replace keeps grants.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. rider_submit_receipt: from 20251218090000_goods_budget_requests.sql, plus the Storage check.
-- ---------------------------------------------------------------------------
create or replace function public.rider_submit_receipt(
  p_errand_id uuid,
  p_storage_path text,
  p_mime_type text,
  p_goods_total_centavos bigint,
  p_confirm_over_cap boolean default false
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
  v_over_cap boolean;
  v_object_mime text;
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

  if v_row.kind != 'pabili' then
    raise exception 'receipts are only required for pabili';
  end if;

  if v_row.status != 'purchasing' then
    raise exception 'errand not in purchasing';
  end if;

  if p_goods_total_centavos is null or p_goods_total_centavos <= 0 then
    raise exception 'goods total required';
  end if;

  if p_storage_path is null
    or split_part(p_storage_path, '/', 1) != p_errand_id::text then
    raise exception 'receipt path must live under the errand folder';
  end if;

  if p_mime_type not in ('image/jpeg', 'image/jpg', 'image/png', 'image/webp') then
    raise exception 'unsupported receipt image type';
  end if;

  -- The rider's own upload must be in Storage, as rider_submit_dropoff_proof checks. The type stored is the one
  -- Storage recorded when present.
  select coalesce(o.metadata ->> 'mimetype', p_mime_type) into v_object_mime
  from storage.objects as o
  where o.bucket_id = 'errand-receipts' and o.name = p_storage_path and o.owner_id = v_rider_id::text;

  if not found then
    raise exception 'The receipt photo didn''t upload. Please take it again.';
  end if;

  if v_object_mime not in ('image/jpeg', 'image/jpg', 'image/png', 'image/webp') then
    raise exception 'unsupported receipt image type';
  end if;

  -- F1.2: more than the cap this errand was created under needs the rider's confirmation.
  v_over_cap := v_row.goods_cap_centavos is not null
    and p_goods_total_centavos > v_row.goods_cap_centavos;

  if v_over_cap and not coalesce(p_confirm_over_cap, false) then
    raise exception 'over_new_customer_cap' using errcode = 'P0001';
  end if;

  -- F6.5: above 110% of the budget, the customer (or ops) must have approved the total first.
  if v_row.settlement_mode != 'customer_paid_seller'
    and p_goods_total_centavos > public.errand_goods_limit_centavos(p_errand_id) then
    raise exception 'over_budget_needs_approval' using errcode = 'P0001';
  end if;

  insert into public.errand_receipts (
    errand_id,
    rider_id,
    storage_path,
    mime_type,
    goods_total_centavos
  )
  values (
    p_errand_id,
    v_rider_id,
    p_storage_path,
    v_object_mime,
    p_goods_total_centavos
  );

  v_from := v_row.status;

  update public.errands
  set
    status = 'in_transit',
    -- ADR-029: the service fee follows what was actually bought, never below the
    -- quoted fee, on the errand's own fare version (a low budget can't avoid it).
    service_fee_centavos = greatest(
      v_row.service_fee_centavos,
      coalesce((
        select public.service_fee_for_goods(f.service_fee_bands, p_goods_total_centavos)
        from public.zone_fare_config as f where f.id = v_row.fare_config_id
      ), 0)
    ),
    -- F1.2: when the rider confirmed a receipt over the new customer's cap.
    receipt_over_cap_confirmed_at = case
      when v_over_cap then now()
      else v_row.receipt_over_cap_confirmed_at
    end,
    updated_at = now()
  where id = p_errand_id
  returning * into v_row;

  perform public.log_errand_status_event(p_errand_id, v_from, 'in_transit', v_rider_id);
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. rider_settle_errand: from 20251204190000_proof_of_delivery.sql, tip no longer recorded.
-- ---------------------------------------------------------------------------
create or replace function public.rider_settle_errand(
  p_errand_id uuid,
  p_cash_collected_centavos bigint,
  p_tip_centavos bigint default 0
)
returns public.errands
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
  v_row public.errands;
  v_receipt_id uuid;
  v_goods bigint := 0;
  -- Tips are no longer recorded: only the rider typed them and the customer never confirmed, so a rider could log
  -- the customer's change as a tip. Change is cash collected minus the amount due. p_tip_centavos stays so older
  -- apps still settle; it is ignored.
  v_tip bigint := 0;
  v_due bigint;
  v_commission bigint;
  v_from text;
  v_hold bigint;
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

  if v_row.status != 'in_transit' then
    raise exception 'errand not in transit';
  end if;

  if p_cash_collected_centavos is null or p_cash_collected_centavos < 0 then
    raise exception 'cash collected required';
  end if;

  -- ADR-031: a drop-off photo before the door payment (both kinds).
  if not exists (
    select 1 from public.job_proofs as jp
    where jp.job_kind = 'errand' and jp.job_id = p_errand_id and jp.kind = 'dropoff'
      and jp.rider_id = v_rider_id
  ) then
    raise exception 'Take the drop-off photo before you collect payment.';
  end if;

  if v_row.kind = 'pabili' and v_row.settlement_mode = 'rider_fronts_cod' then
    select r.id, r.goods_total_centavos
    into v_receipt_id, v_goods
    from public.errand_receipts as r
    where r.errand_id = p_errand_id;

    if v_receipt_id is null then
      raise exception 'receipt required before settlement';
    end if;
  end if;

  -- ADR-029: the Pabili service fee is collected at the door, 100% to the rider.
  v_due := v_goods + v_row.delivery_fee_centavos + v_row.service_fee_centavos + v_tip;
  -- Pilot commission: 12% of delivery fee only (PHASE1_LOCKED.md).
  v_commission := public.commission_for_delivery_fee(v_row.delivery_fee_centavos);

  if p_cash_collected_centavos < v_due then
    raise exception 'cash collected is below the amount due';
  end if;

  insert into public.errand_settlements (
    errand_id,
    rider_id,
    customer_id,
    receipt_id,
    goods_centavos,
    delivery_fee_centavos,
    service_fee_centavos,
    tip_centavos,
    commission_centavos,
    cash_collected_centavos,
    change_centavos
  )
  values (
    p_errand_id,
    v_rider_id,
    v_row.customer_id,
    v_receipt_id,
    v_goods,
    v_row.delivery_fee_centavos,
    v_row.service_fee_centavos,
    v_tip,
    v_commission,
    p_cash_collected_centavos,
    p_cash_collected_centavos - v_due
  );

  v_from := v_row.status;

  update public.errands
  set
    status = 'delivered',
    updated_at = now()
  where id = p_errand_id
  returning * into v_row;

  perform public.release_errand_float(p_errand_id);

  -- ADR-028 (after the float, same lock order as accept / cancel): the hold becomes the charge (release + commission). An errand
  -- accepted before credit existed has no hold and is not charged.
  v_hold := public.credit_release_job_hold('errand', p_errand_id, v_rider_id);
  if v_hold > 0 and v_commission > 0 then
    insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, job_kind, job_id, actor_id)
    values (v_rider_id, 'commission', -v_commission, 'errand', p_errand_id, v_rider_id);
  end if;
  select * into v_row from public.errands where id = p_errand_id;

  perform public.log_errand_status_event(p_errand_id, v_from, 'delivered', v_rider_id);
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. quote_rider_fees: from 20251204180000_fare_guards_service_fee.sql, the 10-minute freshness rule and a 100 m leg.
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
    -- The leg is rounded up to 100 m before pricing: the quote row is the customer's, and an exact leg would locate
    -- the rider (as customer_match_riders rounds the list).
    select m.rider_id,
           (ceil(public.estimate_road_meters(pr.last_location, v_errand.pickup_location, v_fare.road_factor_permille)
                 / 100.0) * 100)::integer as leg_meters
    from public.match_riders_nearby(
      v_zone_slug,
      extensions.ST_X(v_errand.pickup_location::extensions.geometry),
      extensions.ST_Y(v_errand.pickup_location::extensions.geometry),
      v_errand.kind, v_errand.settlement_mode, v_errand.estimated_goods_centavos
    ) as m
    join public.rider_presence as pr on pr.rider_id = m.rider_id
    where pr.last_location is not null
      and public.rider_location_is_fresh(pr.last_location_at)
  ),
  priced as materialized (
    select r.rider_id, r.leg_meters,
           -- ADR-031: a store leg under 150 m counts as 0 m, as in quote_delivery.
           public.fare_for_config(v_fare, public.pricing_meters(v_errand.distance_meters) + r.leg_meters) as fee
    from riders as r
  )
  select
    v_customer_id, v_errand.zone_id, v_errand.kind, v_errand.pickup_location,
    v_errand.dropoff_location, v_errand.distance_meters + p.leg_meters, 'estimate',
    v_fare.id, 'rider_store_dropoff', p.fee, v_errand.id, p.rider_id, p.leg_meters,
    now() + interval '10 minutes'
  from priced as p
  where p.fee is not null -- beyond the longest delivery: that rider is not offered
    -- ADR-028: the rider's credit covers the commission on their own fee.
    and public.rider_credit_available_centavos(p.rider_id) >= public.commission_for_delivery_fee(p.fee)
  returning *;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. customer_match_riders: the rider list for the customer's own errand (replaces client calls to
--    match_riders_nearby). Same eligibility, from the errand's store pin (or drop-off), distance rounded to 100 m.
--    Riders who gave this errand back or already have an active errand are left out, since customer_select_rider
--    would refuse them.
-- ---------------------------------------------------------------------------
create or replace function public.customer_match_riders(p_errand_id uuid)
returns table (
  rider_id uuid,
  vehicle_tier smallint,
  distance_meters double precision,
  available_float_centavos bigint
)
language plpgsql
security definer
set search_path = ''
set statement_timeout = '3s'
as $$
declare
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
    m.available_float_centavos
  from public.match_riders_nearby(
    v_zone_slug,
    extensions.ST_X(v_origin::extensions.geometry),
    extensions.ST_Y(v_origin::extensions.geometry),
    v_errand.kind,
    v_errand.settlement_mode,
    v_errand.estimated_goods_centavos,
    -- The most it returns: busy and released riders are filtered out below, then the list is cut to 20.
    p_limit => 50,
    p_delivery_fee_centavos => case
      -- Per-rider fees are checked in quote_rider_fees instead.
      when v_errand.fare_basis = 'rider_store_dropoff' then null
      else v_errand.delivery_fee_centavos
    end
  ) as m
  where not exists (
      select 1 from public.errand_rider_releases as rr
      where rr.errand_id = p_errand_id and rr.rider_id = m.rider_id
    )
    and not exists (
      select 1 from public.errands as e
      where e.rider_id = m.rider_id
        and e.id <> p_errand_id
        and e.status not in ('delivered', 'cancelled', 'disputed')
    )
  -- By the rounded distance, so the order doesn't tell riders in the same 100 m band apart.
  order by round(m.distance_meters / 100.0) asc, m.rider_id
  limit 20;
end;
$$;

comment on function public.customer_match_riders(uuid) is
  'F2.2 / F5.2: eligible riders for the caller''s own errand awaiting a rider, nearest first, distance rounded to 100 m.';

revoke all on function public.customer_match_riders(uuid) from public, anon;
grant execute on function public.customer_match_riders(uuid) to authenticated, service_role;

-- match_riders_nearby is now internal: called only by customer_match_riders and quote_rider_fees (both SECURITY
-- DEFINER, run as the owner).
revoke all on function public.match_riders_nearby(
  text, double precision, double precision, text, text, bigint, double precision, integer, bigint
) from public, anon, authenticated, service_role;
