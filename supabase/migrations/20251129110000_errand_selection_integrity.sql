-- Phase B — job selection integrity (security review item 4)
--
-- `customer_select_rider` only checked "online + KYC approved + float". It did
-- not check the rider's zone, their Pabili/Padeliver toggles, or whether that
-- rider already had an active errand — and it locked only the errand row, so
-- two customers could select the same rider concurrently.
--
-- Fixes:
--   1. Unique partial index: one active errand per rider (db-level backstop).
--   2. Select rider under a row lock on rider_presence (serialises picks).
--   3. Validate zone, kind toggle, and existing active job before assignment.

-- ---------------------------------------------------------------------------
-- 1. One active errand per rider
-- ---------------------------------------------------------------------------
create unique index if not exists errands_one_active_per_rider_idx
  on public.errands (rider_id)
  where rider_id is not null
    and status not in ('delivered', 'cancelled', 'disputed');

-- ---------------------------------------------------------------------------
-- 2 + 3. Customer picks a rider — validated and serialised
-- ---------------------------------------------------------------------------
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

revoke all on function public.customer_select_rider(uuid, uuid) from public;
grant execute on function public.customer_select_rider(uuid, uuid) to authenticated;
