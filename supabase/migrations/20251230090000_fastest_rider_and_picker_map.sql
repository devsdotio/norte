-- Pabili flow v3, PR 5 (F2.2 / F2.8, ADR-027): Fastest rider offers and the rider map in the picker.
--
--   job_offers                 offers to the closest eligible riders (job_kind + job_id, ADR-027/028 contract).
--                              Written only by customer_request_fastest_rider / fastest_advance_offers /
--                              rider_accept_offer / rider_decline_offer; the rider reads their own rows.
--   customer_request_fastest_rider  offers the errand to the closest 5 eligible riders within 5 km, 45 s.
--                              No eligible rider in round 1: widens once to 8 km at once.
--   fastest_advance_offers     internal: expires timed-out offers; when none are open, widens round 1 → 2 once;
--                              after round 2 the customer falls back to the pick list (errand stays awaiting_rider).
--   customer_fastest_offer_state    customer poll: advances the sweep, says offers_open / fallback / assigned.
--   rider_open_offers          the rider's open, unexpired offers with the errand details.
--   rider_accept_offer         first accept wins (errand row locked); checks one active job, float and credit like
--                              rider_accept_errand, confirms the errand, closes the other offers.
--   rider_decline_offer        the rider passes on an offer.
--   expire_job_offers          internal, every minute by pg_cron ('expire-job-offers'): the sweep when no app polls.
--   rider_errand_customer, item photo policies   an offered rider (open, unexpired offer) also reads the
--                              customer line and the item photos, to check the customer before accepting (§12).
--   customer_match_riders      also returns the rider's snapped position (~250 m grid, like nearby_riders_preview)
--                              for the picker map: proximity, never the exact spot.
--
-- Constants mirror PHASE1_BOGO (fastestRiderOffers 5, fastestRiderRadiusMeters 5000, fastestRiderWidenRadiusMeters
-- 8000, fastestRiderOfferSeconds 45). Fastest rider is offered only on the store → drop-off (or flat) fare basis.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. Job offers
-- ---------------------------------------------------------------------------
create table public.job_offers (
  id uuid primary key default gen_random_uuid(),
  job_kind text not null check (job_kind in ('errand')),
  job_id uuid not null,
  rider_id uuid not null references public.rider_profiles (profile_id) on delete cascade,
  round smallint not null check (round in (1, 2)),
  status text not null default 'open' check (status in ('open', 'accepted', 'lost', 'expired', 'declined')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  unique (job_kind, job_id, rider_id, round)
);

comment on table public.job_offers is
  'F2.8 (ADR-027): Fastest rider offers. Keyed by job_kind + job_id so later modules reuse dispatch. Written only by the dispatch RPCs.';

-- The rider's open offers, and closing a job's offers.
create index job_offers_rider_open_idx on public.job_offers (rider_id, status, expires_at);
create index job_offers_job_idx on public.job_offers (job_kind, job_id, status);

alter table public.job_offers enable row level security;

create policy job_offers_select_own on public.job_offers
  for select to authenticated
  using (rider_id = (select auth.uid()));

revoke all on table public.job_offers from public, anon, authenticated;
grant select on table public.job_offers to authenticated;
revoke insert, update, delete, truncate on table public.job_offers from service_role;
grant select on table public.job_offers to service_role;

-- Each round tried, whether or not it found a rider: round 2 is tried once and never again (a round that found
-- nobody leaves no job_offers row, so the offers alone cannot say it was tried).
create table public.job_offer_rounds (
  job_kind text not null check (job_kind in ('errand')),
  job_id uuid not null,
  round smallint not null check (round in (1, 2)),
  tried_at timestamptz not null default now(),
  primary key (job_kind, job_id, round)
);
comment on table public.job_offer_rounds is
  'F2.8 (ADR-027): the Fastest rider rounds tried per job. Written only by fastest_make_offers; no client access.';
alter table public.job_offer_rounds enable row level security;
revoke all on table public.job_offer_rounds from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Push kind 'job_offer' (must match packages/shared/src/domain/push.ts)
-- ---------------------------------------------------------------------------
alter table public.push_outbox drop constraint push_outbox_kind_check;
alter table public.push_outbox add constraint push_outbox_kind_check check (kind in (
  'job_picked', 'job_cancelled', 'topup_approved', 'topup_rejected',
  'kyc_approved', 'kyc_resubmit', 'kyc_rejected', 'budget_answer',
  'rider_accepted', 'rider_unavailable', 'shopping', 'picking_up', 'on_the_way', 'delivered', 'errand_cancelled',
  'budget_request',
  'message',
  'rider_arrived',
  'job_offer'
));

-- ---------------------------------------------------------------------------
-- 3. customer_match_riders: add the snapped position for the picker map
--    (returns more columns: drop and recreate; old app builds ignore extras)
-- ---------------------------------------------------------------------------
drop function if exists public.customer_match_riders(uuid);

create function public.customer_match_riders(p_errand_id uuid)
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
    m.available_float_centavos,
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
  order by round(m.distance_meters / 100.0) asc, m.rider_id
  limit 20;
end;
$$;

comment on function public.customer_match_riders(uuid) is
  'F2.2 / F5.2 / F2.8: eligible riders for the caller''s own errand awaiting a rider, nearest first, distance rounded to 100 m, position snapped to ~250 m for the picker map.';

revoke all on function public.customer_match_riders(uuid) from public, anon;
grant execute on function public.customer_match_riders(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Fastest rider: making offers (internal)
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

-- ---------------------------------------------------------------------------
-- 5. Fastest rider: expiry and the one widening (internal)
-- ---------------------------------------------------------------------------
create or replace function public.fastest_advance_offers(p_errand_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_errand public.errands;
  v_round smallint;
begin
  -- skip locked: an accept or another sweep holds the errand and will settle it; waiting could deadlock the sweep.
  select * into v_errand from public.errands as e where e.id = p_errand_id for update skip locked;
  if not found then
    return;
  end if;

  -- The errand moved on (taken, cancelled): close whatever is still open.
  if v_errand.status <> 'awaiting_rider' then
    update public.job_offers
    set status = 'lost', responded_at = now()
    where job_kind = 'errand' and job_id = p_errand_id and status = 'open';
    return;
  end if;

  update public.job_offers
  set status = 'expired', responded_at = now()
  where job_kind = 'errand' and job_id = p_errand_id and status = 'open' and expires_at <= now();

  if exists (
    select 1 from public.job_offers as o
    where o.job_kind = 'errand' and o.job_id = p_errand_id and o.status = 'open'
  ) then
    return;
  end if;

  select max(t.round) into v_round
  from public.job_offer_rounds as t
  where t.job_kind = 'errand' and t.job_id = p_errand_id;

  -- Round 1 done with no taker: widen once. After round 2 the pick list is the fallback.
  if v_round is null or v_round >= 2 then
    return;
  end if;
  perform public.fastest_make_offers(p_errand_id, 2::smallint);
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Customer RPCs
-- ---------------------------------------------------------------------------
create or replace function public.customer_request_fastest_rider(p_errand_id uuid)
returns table (offer_count integer, round smallint, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer_id uuid := auth.uid();
  v_errand public.errands;
begin
  if v_customer_id is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  select * into v_errand
  from public.errands as e
  where e.id = p_errand_id and e.customer_id = v_customer_id
  for update;
  if not found then
    raise exception 'errand not found';
  end if;
  if v_errand.status <> 'awaiting_rider' then
    raise exception 'errand not awaiting rider';
  end if;
  if v_errand.fare_basis = 'rider_store_dropoff' then
    raise exception 'This errand''s fee depends on the rider. Pick from the list.' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.job_offer_rounds as t
    where t.job_kind = 'errand' and t.job_id = p_errand_id
  ) then
    raise exception 'Fastest rider was already tried for this errand. Pick from the list.' using errcode = '22023';
  end if;

  -- Nobody within 5 km: widen to 8 km at once (the one widening, ADR-027).
  if public.fastest_make_offers(p_errand_id, 1::smallint) = 0 then
    perform public.fastest_make_offers(p_errand_id, 2::smallint);
  end if;

  return query
  select count(*)::integer,
         (select max(t.round) from public.job_offer_rounds as t where t.job_kind = 'errand' and t.job_id = p_errand_id),
         max(o.expires_at)
  from public.job_offers as o
  where o.job_kind = 'errand' and o.job_id = p_errand_id and o.status = 'open';
end;
$$;

create or replace function public.customer_fastest_offer_state(p_errand_id uuid)
returns table (status text, round smallint, offer_count integer, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer_id uuid := auth.uid();
  v_errand public.errands;
  v_state text;
  v_round smallint;
  v_open integer;
  v_expires timestamptz;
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

  perform public.fastest_advance_offers(p_errand_id);

  select * into v_errand from public.errands as e where e.id = p_errand_id;
  select count(*) filter (where o.status = 'open')::integer,
         max(o.expires_at) filter (where o.status = 'open')
  into v_open, v_expires
  from public.job_offers as o
  where o.job_kind = 'errand' and o.job_id = p_errand_id;
  select max(t.round) into v_round
  from public.job_offer_rounds as t
  where t.job_kind = 'errand' and t.job_id = p_errand_id;

  v_state := case
    when v_errand.status <> 'awaiting_rider' then 'assigned'
    when v_open > 0 then 'offers_open'
    when v_round is null then 'none'
    else 'fallback'
  end;

  return query select v_state, v_round, v_open, v_expires;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Rider RPCs
-- ---------------------------------------------------------------------------
create or replace function public.rider_open_offers()
returns table (
  offer_id uuid,
  expires_at timestamptz,
  errand_id uuid,
  kind text,
  description text,
  dropoff_landmark text,
  pickup_hint text,
  settlement_mode text,
  estimated_goods_centavos bigint,
  delivery_fee_centavos bigint,
  service_fee_centavos bigint,
  goods_cap_centavos bigint,
  fare_basis text,
  distance_meters double precision,
  pickup_location extensions.geography,
  dropoff_location extensions.geography
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
begin
  if v_rider_id is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  return query
  select
    o.id,
    o.expires_at,
    e.id,
    e.kind,
    e.description,
    e.dropoff_landmark,
    e.pickup_hint,
    e.settlement_mode,
    e.estimated_goods_centavos,
    e.delivery_fee_centavos,
    coalesce(e.service_fee_centavos, 0)::bigint,
    e.goods_cap_centavos,
    e.fare_basis,
    e.distance_meters::double precision,
    e.pickup_location,
    e.dropoff_location
  from public.job_offers as o
  join public.errands as e on e.id = o.job_id
  join public.rider_presence as pr on pr.rider_id = v_rider_id
  where o.job_kind = 'errand'
    and o.rider_id = v_rider_id
    and o.status = 'open'
    and o.expires_at > now()
    and e.status = 'awaiting_rider'
    and pr.online = true
  order by o.expires_at asc;
end;
$$;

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

create or replace function public.rider_decline_offer(p_offer_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
  v_offer public.job_offers;
begin
  if v_rider_id is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  select * into v_offer
  from public.job_offers as o
  where o.id = p_offer_id and o.job_kind = 'errand'
  for update;
  if not found or v_offer.rider_id <> v_rider_id then
    raise exception 'offer not found' using errcode = 'P0002';
  end if;
  if v_offer.status <> 'open' then
    raise exception 'This offer is no longer open.' using errcode = '22023';
  end if;

  update public.job_offers
  set status = 'declined', responded_at = now()
  where id = v_offer.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. The sweep (internal, every minute by pg_cron)
-- ---------------------------------------------------------------------------
create or replace function public.expire_job_offers()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_done integer := 0;
begin
  for v_id in
    -- Offers past their window, or left open on an errand that moved on.
    select distinct e.id
    from public.errands as e
    join public.job_offers as o on o.job_kind = 'errand' and o.job_id = e.id
    where o.status = 'open'
      and (e.status <> 'awaiting_rider' or o.expires_at <= now())
    union
    -- Round 1 over with nobody accepting and no widening tried yet.
    select e.id
    from public.errands as e
    where e.status = 'awaiting_rider'
      and exists (
        select 1 from public.job_offer_rounds as t
        where t.job_kind = 'errand' and t.job_id = e.id and t.round = 1
      )
      and not exists (
        select 1 from public.job_offer_rounds as t
        where t.job_kind = 'errand' and t.job_id = e.id and t.round = 2
      )
      and not exists (
        select 1 from public.job_offers as o
        where o.job_kind = 'errand' and o.job_id = e.id and o.status = 'open'
      )
    order by 1
  loop
    perform public.fastest_advance_offers(v_id);
    v_done := v_done + 1;
  end loop;

  return jsonb_build_object('errands', v_done);
end;
$$;

-- ---------------------------------------------------------------------------
-- 9. Errand push trigger: a Fastest-rider accept confirms straight from
--    awaiting_rider (was: only awaiting_confirm → confirmed)
-- ---------------------------------------------------------------------------
create or replace function public.push_on_errand_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_data jsonb := jsonb_build_object('errandId', new.id, 'errandKind', new.kind);
  v_rider uuid := coalesce(old.rider_id, new.rider_id);
begin
  if new.status = 'awaiting_confirm' and new.rider_id is not null
     and (old.status is distinct from 'awaiting_confirm' or old.rider_id is distinct from new.rider_id) then
    perform public.push_enqueue(new.rider_id, 'job_picked', v_data);
  end if;

  if old.status is not distinct from new.status then
    return null;
  end if;

  if new.status = 'confirmed' and old.status in ('awaiting_confirm', 'awaiting_rider') then
    perform public.push_enqueue(new.customer_id, 'rider_accepted', v_data);
  elsif old.status = 'awaiting_confirm' and new.status = 'awaiting_rider' then
    -- Declined, or the confirm window ran out.
    perform public.push_enqueue(new.customer_id, 'rider_unavailable', v_data);
  elsif old.status in ('confirmed', 'picking_up') and new.status = 'awaiting_rider' then
    -- F5.2: the rider gave the job back (rider_release_errand); the customer picks someone else.
    perform public.push_enqueue(new.customer_id, 'rider_unavailable', v_data);
  elsif new.status = 'purchasing' then
    perform public.push_enqueue(new.customer_id, 'shopping', v_data);
  elsif new.status = 'picking_up' then
    perform public.push_enqueue(new.customer_id, 'picking_up', v_data);
  elsif new.status = 'in_transit' then
    perform public.push_enqueue(new.customer_id, 'on_the_way', v_data);
  elsif new.status = 'delivered' then
    perform public.push_enqueue(new.customer_id, 'delivered', v_data);
  elsif new.status = 'cancelled' then
    perform public.push_enqueue(new.customer_id, 'errand_cancelled', v_data);
    if old.status in ('awaiting_confirm', 'confirmed', 'purchasing', 'picking_up', 'in_transit', 'disputed') then
      perform public.push_enqueue(v_rider, 'job_cancelled', v_data);
    end if;
  end if;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- 10. Every minute (pg_cron)
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron not enabled — fastest-rider offer expiry is not scheduled';
    return;
  end if;

  perform cron.unschedule(jobid)
  from cron.job
  where jobname = 'expire-job-offers';

  perform cron.schedule('expire-job-offers', '* * * * *', 'select public.expire_job_offers();');
end;
$$;

-- ---------------------------------------------------------------------------
-- 11. Grants (supabase/tests/permission_matrix.test.sql)
-- ---------------------------------------------------------------------------
revoke all on function public.fastest_make_offers(uuid, smallint) from public, anon, authenticated, service_role;
revoke all on function public.fastest_advance_offers(uuid) from public, anon, authenticated, service_role;
revoke all on function public.expire_job_offers() from public, anon, authenticated, service_role;

revoke all on function public.customer_request_fastest_rider(uuid) from public, anon, authenticated, service_role;
revoke all on function public.customer_fastest_offer_state(uuid) from public, anon, authenticated, service_role;
revoke all on function public.rider_open_offers() from public, anon, authenticated, service_role;
revoke all on function public.rider_accept_offer(uuid) from public, anon, authenticated, service_role;
revoke all on function public.rider_decline_offer(uuid) from public, anon, authenticated, service_role;

grant execute on function public.customer_request_fastest_rider(uuid) to authenticated, service_role;
grant execute on function public.customer_fastest_offer_state(uuid) to authenticated, service_role;
grant execute on function public.rider_open_offers() to authenticated, service_role;
grant execute on function public.rider_accept_offer(uuid) to authenticated, service_role;
grant execute on function public.rider_decline_offer(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 12. An offered rider sees who is asking, and their photos, before accepting
-- ---------------------------------------------------------------------------
-- Spec 2026-12-19 §5: the customer line (rider_errand_customer, the TODO(F2.8) in 20251206120000) and the item
-- photos (20251229090000) are readable by the rider picked for, offered or assigned to the errand. "Offered" means an
-- open, unexpired job_offers row for this rider on an errand still awaiting a rider; it ends when the offer closes.

create or replace function public.rider_errand_customer(p_errand_id uuid)
returns table (display_name text, delivered_count int, at_fault_cancel_count int)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
  v_customer_id uuid;
begin
  if v_rider_id is null then
    return;
  end if;

  select e.customer_id into v_customer_id
  from public.errands as e
  where e.id = p_errand_id
    and (
      e.rider_id = v_rider_id
      or (
        e.status = 'awaiting_rider'
        and exists (
          select 1 from public.job_offers as o
          where o.job_kind = 'errand'
            and o.job_id = e.id
            and o.rider_id = v_rider_id
            and o.status = 'open'
            and o.expires_at > now()
        )
        -- A rider suspended or sent back to KYC during the offer window stops reading at once.
        and exists (
          select 1 from public.rider_profiles as rp
          where rp.profile_id = v_rider_id and rp.kyc_status = 'approved'
        )
      )
    );

  if v_customer_id is null then
    return;
  end if;

  return query
  select p.display_name, t.delivered_count, t.at_fault_cancel_count
  from public.profiles as p
  cross join public.customer_track_record(v_customer_id) as t
  where p.id = v_customer_id;
end;
$$;
revoke all on function public.rider_errand_customer(uuid) from public, anon;
grant execute on function public.rider_errand_customer(uuid) to authenticated;

-- Item photos: the same rule. An offered rider cannot read the errand row itself (errands RLS), so the policies ask
-- one SECURITY DEFINER helper instead of joining errands.
create or replace function public.can_read_errand_item_photos(p_errand_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.errands as e
    where e.id = p_errand_id
      and (
        e.customer_id = auth.uid()
        or e.rider_id = auth.uid()
        or (
          e.status = 'awaiting_rider'
          and exists (
            select 1 from public.job_offers as o
            where o.job_kind = 'errand'
              and o.job_id = e.id
              and o.rider_id = auth.uid()
              and o.status = 'open'
              and o.expires_at > now()
          )
          and exists (
            select 1 from public.rider_profiles as rp
            where rp.profile_id = auth.uid() and rp.kyc_status = 'approved'
          )
        )
      )
  );
$$;
revoke all on function public.can_read_errand_item_photos(uuid) from public, anon;
grant execute on function public.can_read_errand_item_photos(uuid) to authenticated;

drop policy if exists errand_item_photos_select_participant on public.errand_item_photos;
create policy errand_item_photos_select_participant
  on public.errand_item_photos
  for select
  to authenticated
  using (public.can_read_errand_item_photos(errand_id));

-- The photo object: its owner, or anyone who may read the photo row it is attached to.
drop policy if exists errand_item_photos_storage_select on storage.objects;
create policy errand_item_photos_storage_select
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'errand-item-photos'
    and (
      owner_id = (select auth.uid())::text
      or exists (
        select 1 from public.errand_item_photos as p
        where p.path = storage.objects.name
          and public.can_read_errand_item_photos(p.errand_id)
      )
    )
  );
