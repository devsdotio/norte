-- F2.6 — door settlement: actual goods (receipt) + delivery fee + tip, COD
-- Mirrors `doorSettlementDueCentavos` / `commissionOnDeliveryCentavos` in @norte/shared.

-- ---------------------------------------------------------------------------
-- errand_settlements (one per errand, written by RPC only)
-- ---------------------------------------------------------------------------
create table public.errand_settlements (
  id uuid primary key default gen_random_uuid(),
  errand_id uuid not null unique references public.errands (id) on delete cascade,
  rider_id uuid not null references public.profiles (id) on delete restrict,
  customer_id uuid not null references public.profiles (id) on delete restrict,
  receipt_id uuid references public.errand_receipts (id) on delete set null,
  goods_centavos bigint not null default 0 check (goods_centavos >= 0),
  delivery_fee_centavos bigint not null check (delivery_fee_centavos >= 0),
  tip_centavos bigint not null default 0 check (tip_centavos >= 0),
  commission_centavos bigint not null default 0 check (commission_centavos >= 0),
  cash_collected_centavos bigint not null check (cash_collected_centavos >= 0),
  change_centavos bigint not null default 0 check (change_centavos >= 0),
  created_at timestamptz not null default now()
);

create index errand_settlements_rider_created_idx
  on public.errand_settlements (rider_id, created_at desc);

alter table public.errand_settlements enable row level security;

create policy errand_settlements_select_participant
  on public.errand_settlements
  for select
  to authenticated
  using (
    customer_id = (select auth.uid())
    or rider_id = (select auth.uid())
  );

grant select on table public.errand_settlements to authenticated;

-- ---------------------------------------------------------------------------
-- RPC: rider settles cash at the door — in_transit → delivered (F2.6)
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
  v_tip bigint := coalesce(p_tip_centavos, 0);
  v_due bigint;
  v_commission bigint;
  v_from text;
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
  v_commission := round(v_row.delivery_fee_centavos * 0.12)::bigint;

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
  select * into v_row from public.errands where id = p_errand_id;

  perform public.log_errand_status_event(p_errand_id, v_from, 'delivered', v_rider_id);
  return v_row;
end;
$$;

revoke all on function public.rider_settle_errand(uuid, bigint, bigint) from public;
grant execute on function public.rider_settle_errand(uuid, bigint, bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- `delivered` now only happens through settlement — keeps a cash record per trip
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

revoke all on function public.rider_advance_errand(uuid, text) from public;
grant execute on function public.rider_advance_errand(uuid, text) to authenticated;
