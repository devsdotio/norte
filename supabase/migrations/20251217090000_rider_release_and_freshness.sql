-- F5.2 — a rider gives a job back; quiet riders aren't offered (plan docs/superpowers/plans/2026-12-13-pilot-safety.md, PR 2).
--
--   errand_rider_releases     who gave which errand back, why and from which status. Written only by rider_release_errand.
--   rider_release_errand      the errand's rider hands it back while nothing is in hand (confirmed, or picking_up for a
--                             Padeliver): float and commission hold come back, the errand returns to awaiting_rider and
--                             the customer picks someone else. While shopping or delivering, ops cancels instead.
--   rider_location_is_fresh   a location from the last 10 minutes (PHASE1_BOGO.riderLocationMaxAgeMinutes): used by the
--                             rider list, the pick and the Home map. No background GPS (F5.3), so a rider with Norte
--                             closed for 10 minutes is not offered. Distance fees keep their own 5 minutes.
--
-- Replaced from their latest definitions (named below each): the per-job credit hold can now exist once per rider, so a
-- job given back and taken by another rider holds and charges the new rider; the pick refuses a stale location and a
-- rider who gave the errand back; the customer gets a push when the job comes back; and the Messages preview shows only
-- the caller's own conversation, so a new rider doesn't see the last line written to the rider before.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. Releases
-- ---------------------------------------------------------------------------

create table public.errand_rider_releases (
  errand_id uuid not null references public.errands (id) on delete cascade,
  rider_id uuid not null references public.rider_profiles (profile_id) on delete cascade,
  reason text not null check (reason in ('vehicle', 'emergency', 'too_far', 'other')),
  from_status text not null check (from_status in ('confirmed', 'picking_up')),
  created_at timestamptz not null default now(),
  primary key (errand_id, rider_id)
);

comment on table public.errand_rider_releases is
  'F5.2: a rider gave an errand back before buying or picking anything up. Written only by rider_release_errand().';

-- Ops looks releases up by rider (who gives many jobs back).
create index errand_rider_releases_rider_idx on public.errand_rider_releases (rider_id, created_at desc);

alter table public.errand_rider_releases enable row level security;

create policy errand_rider_releases_select_own on public.errand_rider_releases
  for select to authenticated
  using (rider_id = (select auth.uid()));

revoke all on table public.errand_rider_releases from public, anon, authenticated;
grant select on table public.errand_rider_releases to authenticated;
revoke insert, update, delete, truncate on table public.errand_rider_releases from service_role;
grant select on table public.errand_rider_releases to service_role;

-- One hold, release and commission per job and rider (was per job): when a confirmed job changes rider, the new rider
-- gets their own hold. The note on the old index (20251204160000) asked for this.
drop index if exists public.rider_credit_ledger_job_entry_idx;
create unique index rider_credit_ledger_job_entry_idx
  on public.rider_credit_ledger (job_kind, job_id, rider_id, entry)
  where entry in ('hold', 'release', 'commission');

-- ---------------------------------------------------------------------------
-- 2. Location freshness (one place for the 10 minutes)
-- ---------------------------------------------------------------------------

create or replace function public.rider_location_is_fresh(p_at timestamptz)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_at is not null and p_at > now() - interval '10 minutes';
$$;

-- ---------------------------------------------------------------------------
-- 3. rider_release_errand
-- ---------------------------------------------------------------------------

create or replace function public.rider_release_errand(p_errand_id uuid, p_reason text)
returns public.errands
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
  v_row public.errands;
  v_from text;
begin
  if v_rider_id is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_reason is null or p_reason not in ('vehicle', 'emergency', 'too_far', 'other') then
    raise exception 'unknown reason' using errcode = '22023';
  end if;

  select * into v_row
  from public.errands
  where id = p_errand_id and rider_id = v_rider_id
  for update;
  if not found then
    raise exception 'errand not found' using errcode = 'P0002';
  end if;

  -- Only while nothing is in hand: no goods bought, no parcel picked up. Later, ops cancels and settles.
  if v_row.status not in ('confirmed', 'picking_up') then
    raise exception 'This job can''t be given back now. Contact Norte.' using errcode = '22023';
  end if;

  v_from := v_row.status;

  -- Same order as a cancel: the float, then the credit hold.
  perform public.release_errand_float(p_errand_id);
  perform public.credit_release_job_hold('errand', p_errand_id, v_rider_id);

  insert into public.errand_rider_releases (errand_id, rider_id, reason, from_status)
  values (p_errand_id, v_rider_id, p_reason, v_from);

  update public.errands
  set
    status = 'awaiting_rider',
    rider_id = null,
    confirm_expires_at = null,
    updated_at = now()
  where id = p_errand_id
  returning * into v_row;

  insert into public.errand_status_events (errand_id, from_status, to_status, actor_id, note)
  values (p_errand_id, v_from, 'awaiting_rider', v_rider_id, p_reason);

  return v_row;
end;
$$;

comment on function public.rider_release_errand(uuid, text) is
  'F5.2: the errand''s rider gives it back while confirmed (or picking_up for a Padeliver); the customer picks again.';

-- ---------------------------------------------------------------------------
-- 4. Replaced functions
-- ---------------------------------------------------------------------------

-- credit_release_job_hold: from 20251204170000_rider_credit_per_job.sql.
create or replace function public.credit_release_job_hold(p_job_kind text, p_job_id uuid, p_actor uuid)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hold public.rider_credit_ledger;
  v_rider uuid;
begin
  -- The rider on the errand now, while they still are (every caller releases before clearing rider_id).
  if p_job_kind = 'errand' then
    select e.rider_id into v_rider from public.errands as e where e.id = p_job_id;
  end if;

  -- That rider's hold, not yet given back (a job given back and taken by another rider has two holds;
  -- with no rider on the errand, the newest one still held).
  select h.* into v_hold from public.rider_credit_ledger as h
  where h.job_kind = p_job_kind and h.job_id = p_job_id and h.entry = 'hold'
    and (v_rider is null or h.rider_id = v_rider)
    and not exists (
      select 1 from public.rider_credit_ledger as r
      where r.job_kind = h.job_kind and r.job_id = h.job_id and r.rider_id = h.rider_id and r.entry = 'release'
    )
  order by h.created_at desc
  limit 1;
  if not found then
    return 0;
  end if;

  perform public.rider_credit_lock(v_hold.rider_id);
  if exists (select 1 from public.rider_credit_ledger
             where job_kind = p_job_kind and job_id = p_job_id and rider_id = v_hold.rider_id
               and entry = 'release') then
    return 0;
  end if;

  insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, job_kind, job_id, actor_id)
  values (v_hold.rider_id, 'release', -v_hold.amount_centavos, p_job_kind, p_job_id, p_actor);
  return -v_hold.amount_centavos;
end;
$$;

-- rider_credit_summary: from 20251204160000_rider_credit.sql.
create or replace function public.rider_credit_summary()
returns table (
  available_centavos bigint,
  held_centavos bigint,
  min_online_centavos bigint,
  pending_topup_centavos bigint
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
    public.rider_credit_available_centavos(v_rider_id),
    coalesce((
      select -sum(h.amount_centavos)
      from public.rider_credit_ledger as h
      where h.rider_id = v_rider_id and h.entry = 'hold'
        and not exists (
          select 1 from public.rider_credit_ledger as r
          where r.job_kind = h.job_kind and r.job_id = h.job_id and r.rider_id = h.rider_id and r.entry = 'release'
        )
    ), 0)::bigint,
    (select s.min_online_credit_centavos from public.payment_settings as s where s.id),
    coalesce((
      select sum(t.amount_centavos) from public.rider_credit_topups as t
      where t.rider_id = v_rider_id and t.status = 'pending'
    ), 0)::bigint;
end;
$$;

-- admin_rider_credit_balances: from 20251204160000_rider_credit.sql.
create or replace function public.admin_rider_credit_balances(p_rider_ids uuid[])
returns table (rider_id uuid, available_centavos bigint, held_centavos bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select
    r.id,
    coalesce((select sum(l.amount_centavos) from public.rider_credit_ledger as l where l.rider_id = r.id), 0)::bigint,
    coalesce((
      select -sum(h.amount_centavos)
      from public.rider_credit_ledger as h
      where h.rider_id = r.id and h.entry = 'hold'
        and not exists (
          select 1 from public.rider_credit_ledger as x
          where x.job_kind = h.job_kind and x.job_id = h.job_id and x.rider_id = h.rider_id and x.entry = 'release'
        )
    ), 0)::bigint
  from unnest(coalesce(p_rider_ids, '{}'::uuid[])) as r(id);
$$;

-- customer_select_rider: from 20251204170000_rider_credit_per_job.sql.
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
  v_location_at timestamptz;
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
    rp.padeliver_enabled,
    pr.last_location_at
  into
    v_rider_zone,
    v_rider_online,
    v_declared,
    v_reserved,
    v_rider_tier,
    v_rider_kyc,
    v_rider_pabili,
    v_rider_padeliver,
    v_location_at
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

  -- F5.2: a rider whose app hasn't sent a location for 10 minutes is likely away (no background GPS, F5.3).
  if not public.rider_location_is_fresh(v_location_at) then
    raise exception 'rider location is out of date';
  end if;

  -- F5.2: a rider who gave this errand back isn't picked for it again.
  if exists (
    select 1 from public.errand_rider_releases as rr
    where rr.errand_id = p_errand_id and rr.rider_id = p_rider_id
  ) then
    raise exception 'This rider gave this errand back. Pick another one.';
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

-- match_riders_nearby: from 20251204170000_rider_credit_per_job.sql.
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
    and public.rider_location_is_fresh(pr.last_location_at)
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

-- nearby_riders_preview: from 20251210090000_nearby_riders_preview.sql.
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
      and public.rider_location_is_fresh(pr.last_location_at)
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

-- push_on_errand_change: from 20251211090000_push_notifications.sql.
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
  -- Picked (or picked again after a decline): the rider confirms within the window.
  if new.status = 'awaiting_confirm' and new.rider_id is not null
     and (old.status is distinct from 'awaiting_confirm' or old.rider_id is distinct from new.rider_id) then
    perform public.push_enqueue(new.rider_id, 'job_picked', v_data);
  end if;

  if old.status is not distinct from new.status then
    return null;
  end if;

  if old.status = 'awaiting_confirm' and new.status = 'confirmed' then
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

-- errand_threads: from 20251212090000_errand_chat.sql.
create or replace function public.errand_threads(p_side text)
returns table (
  errand_id uuid,
  errand_kind text,
  errand_status text,
  description text,
  is_open boolean,
  other_name text,
  last_body text,
  last_has_photo boolean,
  last_is_mine boolean,
  last_at timestamptz,
  unread integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_side is null or p_side not in ('customer', 'rider') then
    raise exception 'side must be customer or rider' using errcode = '22023';
  end if;

  return query
  with recent as (
    select e.id, e.kind, e.status, e.description, e.customer_id, e.updated_at,
      public.errand_chat_is_open(e.status) as chat_open
    from (
      -- Two branches, so each side uses its own index.
      (select c.* from public.errands as c
        where p_side = 'customer' and c.customer_id = v_uid and c.rider_id is not null
          and c.status in ('confirmed', 'purchasing', 'picking_up', 'in_transit', 'disputed', 'delivered', 'cancelled')
        order by c.created_at desc limit 100)
      union all
      (select d.* from public.errands as d
        where p_side = 'rider' and d.rider_id = v_uid
          and d.status in ('confirmed', 'purchasing', 'picking_up', 'in_transit', 'disputed', 'delivered', 'cancelled')
        order by d.created_at desc limit 100)
    ) as e
  )
  select r.id, r.kind, r.status, r.description, r.chat_open,
    -- The rider already sees the customer's name on the job (rider_errand_customer). Customers don't get the rider's.
    case when p_side = 'rider' then nullif(btrim(p.display_name), '') end,
    last.body, last.photo_path is not null, last.sender_id = v_uid, last.created_at,
    (select count(*)::integer from public.errand_messages as u
      where u.recipient_id = v_uid and u.errand_id = r.id and u.read_at is null)
  from recent as r
  join public.profiles as p on p.id = r.customer_id
  left join lateral (
    select m.body, m.photo_path, m.sender_id, m.created_at
    from public.errand_messages as m
    where m.errand_id = r.id
      -- Only the caller's own conversation: after a change of rider, the new rider doesn't see the last line
      -- between the customer and the rider before (F5.2).
      and (m.sender_id = v_uid or m.recipient_id = v_uid)
    order by m.id desc
    limit 1
  ) as last on true
  where r.chat_open or last.created_at is not null
  order by r.chat_open desc, coalesce(last.created_at, r.updated_at) desc
  limit 50;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Grants (supabase/tests/permission_matrix.test.sql)
-- ---------------------------------------------------------------------------

revoke all on function public.rider_location_is_fresh(timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.rider_release_errand(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.rider_release_errand(uuid, text) to authenticated, service_role;
