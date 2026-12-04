-- F6.3 — rider commission credit (ADR-028), part 2: credit per job.
--
--   go online            needs available credit >= payment_settings.min_online_credit_centavos
--   rider list / pick    hides / refuses a rider whose credit can't cover the job's commission
--   rider accepts        holds the commission (12% of the locked delivery fee)
--   delivered            releases the hold and charges the commission
--   cancelled after accept  releases the hold (rider drop or ops, via release_errand_float_on_cancel)
-- Bodies are otherwise unchanged from the migrations noted on each function.
-- match_riders_nearby gains p_delivery_fee_centavos (the app passes the errand's fee).

-- ---------------------------------------------------------------------------
-- Helper: close a job's open hold. Returns what was released (0 if none).
-- ---------------------------------------------------------------------------
create or replace function public.credit_release_job_hold(p_job_kind text, p_job_id uuid, p_actor uuid)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hold public.rider_credit_ledger;
begin
  select * into v_hold from public.rider_credit_ledger
  where job_kind = p_job_kind and job_id = p_job_id and entry = 'hold';
  if not found then
    return 0;
  end if;

  perform public.rider_credit_lock(v_hold.rider_id);
  if exists (select 1 from public.rider_credit_ledger
             where job_kind = p_job_kind and job_id = p_job_id and entry = 'release') then
    return 0;
  end if;

  insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, job_kind, job_id, actor_id)
  values (v_hold.rider_id, 'release', -v_hold.amount_centavos, p_job_kind, p_job_id, p_actor);
  return -v_hold.amount_centavos;
end;
$$;

revoke all on function public.credit_release_job_hold(text, uuid, uuid) from public, anon, authenticated, service_role;

-- Going online (body from 20251202090000) --------------------------------------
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

  insert into public.rider_presence (rider_id)
  values (v_rider_id)
  on conflict (rider_id) do nothing;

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
  where rider_id = v_rider_id
  returning * into v_row;

  return v_row;
end;
$$;

-- Rider list (body from 20251128150000; one new trailing parameter) -------------
drop function if exists public.match_riders_nearby(
  text, double precision, double precision, text, text, bigint, double precision, integer
);
create or replace function public.match_riders_nearby(
  p_zone_slug text,
  p_lng double precision,
  p_lat double precision,
  p_kind text,
  p_settlement_mode text default 'rider_fronts_cod',
  p_estimated_goods_centavos bigint default 0,
  p_radius_meters double precision default 8000,
  p_limit integer default 20,
  p_delivery_fee_centavos bigint default null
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
  v_hold bigint := public.commission_for_delivery_fee(p_delivery_fee_centavos);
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
    -- ADR-028: credit covers this job's commission (0 when the fee isn't known yet).
    and public.rider_credit_available_centavos(pr.rider_id) >= v_hold
  order by distance_meters asc
  limit least(greatest(p_limit, 1), 50);
end;
$$;

revoke all on function public.match_riders_nearby(
  text, double precision, double precision, text, text, bigint, double precision, integer, bigint
) from public, anon;
grant execute on function public.match_riders_nearby(
  text, double precision, double precision, text, text, bigint, double precision, integer, bigint
) to authenticated;

-- Per-rider fees (body from 20251204100000) ------------------------------------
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
    select m.rider_id,
           public.estimate_road_meters(pr.last_location, v_errand.pickup_location, v_fare.road_factor_permille) as leg_meters
    from public.match_riders_nearby(
      v_zone_slug,
      extensions.ST_X(v_errand.pickup_location::extensions.geometry),
      extensions.ST_Y(v_errand.pickup_location::extensions.geometry),
      v_errand.kind, v_errand.settlement_mode, v_errand.estimated_goods_centavos
    ) as m
    join public.rider_presence as pr on pr.rider_id = m.rider_id
    where pr.last_location is not null
      and pr.last_location_at > now() - interval '5 minutes'
  ),
  priced as materialized (
    select r.rider_id, r.leg_meters,
           public.fare_for_config(v_fare, v_errand.distance_meters + r.leg_meters) as fee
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

-- Customer picks a rider (body from 20251129110000; v2 calls this too) ----------
create or replace function public.customer_select_rider(
  p_errand_id uuid,
  p_rider_id uuid
)
returns public.errands
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer_id uuid := auth.uid();
  v_row public.errands;
  v_rider_zone uuid;
  v_rider_online boolean;
  v_rider_tier smallint;
  v_rider_kyc text;
  v_rider_pabili boolean;
  v_rider_padeliver boolean;
  v_declared bigint;
  v_reserved bigint;
  v_available bigint;
  v_needed bigint;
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

  if v_row.status != 'awaiting_rider' then
    raise exception 'errand not awaiting rider';
  end if;

  if p_rider_id = v_customer_id then
    raise exception 'cannot select self as rider';
  end if;

  -- Lock the rider's presence row: two customers picking the same rider at the
  -- same time now take turns instead of both passing the checks.
  select
    pr.zone_id,
    pr.online,
    pr.declared_cash_centavos,
    pr.reserved_float_centavos,
    rp.vehicle_tier,
    rp.kyc_status,
    rp.pabili_enabled,
    rp.padeliver_enabled
  into
    v_rider_zone,
    v_rider_online,
    v_declared,
    v_reserved,
    v_rider_tier,
    v_rider_kyc,
    v_rider_pabili,
    v_rider_padeliver
  from public.rider_presence as pr
  inner join public.rider_profiles as rp on rp.profile_id = pr.rider_id
  where pr.rider_id = p_rider_id
  for update of pr;

  if not found then
    raise exception 'rider not found';
  end if;

  if v_rider_kyc != 'approved' then
    raise exception 'rider not approved';
  end if;

  if not v_rider_online then
    raise exception 'rider not online';
  end if;

  if v_rider_zone is distinct from v_row.zone_id then
    raise exception 'rider is outside this errand zone';
  end if;

  if v_row.kind = 'pabili' and not v_rider_pabili then
    raise exception 'rider does not accept pabili';
  end if;

  if v_row.kind = 'padeliver' and not v_rider_padeliver then
    raise exception 'rider does not accept padeliver';
  end if;

  if exists (
    select 1
    from public.errands as e
    where e.rider_id = p_rider_id
      and e.id <> p_errand_id
      and e.status not in ('delivered', 'cancelled', 'disputed')
  ) then
    raise exception 'rider already has an active errand';
  end if;

  if v_row.settlement_mode = 'rider_fronts_cod' and v_row.kind = 'pabili' then
    v_needed := public.float_reserve_centavos(v_row.estimated_goods_centavos);
    v_available := public.rider_available_float_centavos(v_declared, v_reserved, v_rider_tier);
    if v_needed > v_available then
      raise exception 'rider insufficient float for this job';
    end if;
  end if;

  -- ADR-028: the rider must be able to cover this job's commission when they accept.
  if public.rider_credit_available_centavos(p_rider_id)
     < public.commission_for_delivery_fee(v_row.delivery_fee_centavos) then
    raise exception 'rider insufficient credit for this job';
  end if;

  v_from := v_row.status;

  update public.errands
  set
    rider_id = p_rider_id,
    status = 'awaiting_confirm',
    confirm_expires_at = now() + interval '300 seconds',
    updated_at = now()
  where id = p_errand_id
  returning * into v_row;

  perform public.log_errand_status_event(p_errand_id, v_from, 'awaiting_confirm', v_customer_id);
  return v_row;
end;
$$;

-- Rider accepts (body from 20251202090000) -------------------------------------
create or replace function public.rider_accept_errand(p_errand_id uuid)
returns public.errands
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
  v_row public.errands;
  v_from text;
  v_reserve bigint := 0;
  v_tier smallint;
  v_declared bigint;
  v_reserved bigint;
  v_hold bigint;
begin
  if v_rider_id is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  perform public.rider_assert_approved(v_rider_id);

  select * into v_row
  from public.errands
  where id = p_errand_id and rider_id = v_rider_id
  for update;

  if not found then
    raise exception 'errand not found';
  end if;

  if v_row.status != 'awaiting_confirm' then
    raise exception 'errand not awaiting confirm';
  end if;

  if v_row.confirm_expires_at is not null and v_row.confirm_expires_at < now() then
    raise exception 'confirm window expired';
  end if;

  v_from := v_row.status;

  if v_row.settlement_mode = 'rider_fronts_cod' and v_row.kind = 'pabili' then
    v_reserve := public.float_reserve_centavos(v_row.estimated_goods_centavos);

    select rp.vehicle_tier into v_tier
    from public.rider_profiles as rp
    where rp.profile_id = v_rider_id;

    select pr.declared_cash_centavos, pr.reserved_float_centavos
    into v_declared, v_reserved
    from public.rider_presence as pr
    where pr.rider_id = v_rider_id
    for update;

    if v_reserve > public.rider_available_float_centavos(v_declared, v_reserved, v_tier) then
      raise exception 'insufficient float to accept';
    end if;

    update public.rider_presence
    set reserved_float_centavos = v_reserved + v_reserve, updated_at = now()
    where rider_id = v_rider_id;
  end if;

  -- ADR-028: hold this job's commission from the rider's credit.
  v_hold := public.commission_for_delivery_fee(v_row.delivery_fee_centavos);
  if v_hold > 0 then
    perform public.rider_credit_lock(v_rider_id);
    if public.rider_credit_available_centavos(v_rider_id) < v_hold then
      raise exception 'Not enough credit for this job''s commission. Top up, then accept.';
    end if;
    insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, job_kind, job_id, actor_id)
    values (v_rider_id, 'hold', -v_hold, 'errand', p_errand_id, v_rider_id);
  end if;

  update public.errands
  set
    status = 'confirmed',
    reserved_float_centavos = v_reserve,
    confirm_expires_at = null,
    updated_at = now()
  where id = p_errand_id
  returning * into v_row;

  perform public.log_errand_status_event(p_errand_id, v_from, 'confirmed', v_rider_id);
  return v_row;
end;
$$;

-- Settled at the door (body from 20251129140000) -------------------------------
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
  v_tip bigint := coalesce(p_tip_centavos, 0);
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

  if v_tip < 0 then
    raise exception 'tip cannot be negative';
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

  v_due := v_goods + v_row.delivery_fee_centavos + v_tip;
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

-- Cancel after accept (body from 20251204150000) -------------------------------
create or replace function public.release_errand_float_on_cancel(p_errand_id uuid, p_actor uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_errand public.errands;
  v_receipt public.errand_receipts;
  v_spent bigint;
begin
  select * into v_errand from public.errands where id = p_errand_id for update;
  if not found then
    raise exception 'errand not found';
  end if;
  -- Callers must run this before they change the status, or no case would open.
  if v_errand.status not in (
    'awaiting_rider', 'awaiting_confirm', 'confirmed', 'purchasing', 'picking_up', 'in_transit'
  ) then
    raise exception 'release_errand_float_on_cancel: errand is already %', v_errand.status;
  end if;

  perform public.release_errand_float(p_errand_id);
  -- ADR-028: give back the commission held at accept.
  perform public.credit_release_job_hold('errand', p_errand_id, p_actor);

  if v_errand.rider_id is null
     or v_errand.kind <> 'pabili'
     or v_errand.settlement_mode <> 'rider_fronts_cod'
     or v_errand.status not in ('purchasing', 'in_transit') then
    return;
  end if;

  select * into v_receipt from public.errand_receipts where errand_id = p_errand_id;
  v_spent := coalesce(v_receipt.goods_total_centavos, v_errand.estimated_goods_centavos, 0);

  -- Never below what is still reserved for other errands (one active job today).
  update public.rider_presence
  set
    declared_cash_centavos = greatest(declared_cash_centavos - v_spent, reserved_float_centavos),
    updated_at = now()
  where rider_id = v_errand.rider_id;

  insert into public.errand_cancel_cases (
    errand_id, rider_id, customer_id, cancelled_from, cancelled_by,
    receipt_id, receipt_goods_centavos, budget_goods_centavos, assumed_spent_centavos
  ) values (
    p_errand_id, v_errand.rider_id, v_errand.customer_id, v_errand.status, p_actor,
    v_receipt.id, v_receipt.goods_total_centavos, v_errand.estimated_goods_centavos, v_spent
  )
  on conflict (errand_id) do nothing;
end;
$$;

-- Riders online right now without enough credit go offline; they come back after a top-up.
update public.rider_presence as pr
set online = false, updated_at = now()
where pr.online
  and public.rider_credit_available_centavos(pr.rider_id)
      < (select s.min_online_credit_centavos from public.payment_settings as s where s.id);
