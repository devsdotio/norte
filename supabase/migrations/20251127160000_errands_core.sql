-- F2.1 / F2.3 / F6.1 — errands core + status events + pick / accept / decline RPCs

-- ---------------------------------------------------------------------------
-- errands
-- ---------------------------------------------------------------------------
create table public.errands (
  id uuid primary key default gen_random_uuid(),
  zone_id uuid not null references public.service_zones (id),
  customer_id uuid not null references public.profiles (id) on delete restrict,
  rider_id uuid references public.profiles (id) on delete set null,
  kind text not null check (kind in ('pabili', 'padeliver')),
  status text not null default 'awaiting_rider'
    check (status in (
      'draft',
      'awaiting_rider',
      'awaiting_confirm',
      'confirmed',
      'purchasing',
      'picking_up',
      'in_transit',
      'delivered',
      'cancelled',
      'disputed'
    )),
  settlement_mode text not null
    check (settlement_mode in (
      'rider_fronts_cod',
      'customer_prefund_rider',
      'customer_paid_seller'
    )),
  estimated_goods_centavos bigint not null default 0
    check (estimated_goods_centavos >= 0),
  reserved_float_centavos bigint not null default 0
    check (reserved_float_centavos >= 0),
  delivery_fee_centavos bigint not null default 5500
    check (delivery_fee_centavos >= 0),
  description text,
  category text check (category is null or category in ('food', 'grocery', 'pharmacy', 'other')),
  pickup_hint text,
  dropoff_landmark text not null,
  cargo_size text check (cargo_size is null or cargo_size in ('backpack', 'backseat', 'multicab_sedan')),
  requires_advance_payment boolean not null default false,
  confirm_expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint errands_pabili_description_check check (
    kind != 'pabili' or (description is not null and length(description) >= 3)
  ),
  constraint errands_padeliver_settlement_check check (
    kind != 'padeliver' or settlement_mode = 'customer_paid_seller'
  )
);

create index errands_customer_created_idx
  on public.errands (customer_id, created_at desc);

create index errands_rider_active_idx
  on public.errands (rider_id)
  where status not in ('delivered', 'cancelled', 'disputed');

create index errands_zone_status_created_idx
  on public.errands (zone_id, status, created_at)
  where status in ('awaiting_rider', 'awaiting_confirm', 'confirmed', 'purchasing', 'picking_up', 'in_transit');

create trigger errands_set_updated_at
  before update on public.errands
  for each row
  execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- errand_status_events (append-only audit)
-- ---------------------------------------------------------------------------
create table public.errand_status_events (
  id uuid primary key default gen_random_uuid(),
  errand_id uuid not null references public.errands (id) on delete cascade,
  from_status text,
  to_status text not null,
  actor_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index errand_status_events_errand_created_idx
  on public.errand_status_events (errand_id, created_at);

alter table public.errands enable row level security;
alter table public.errand_status_events enable row level security;

create policy errands_select_participant
  on public.errands
  for select
  to authenticated
  using (
    customer_id = (select auth.uid())
    or rider_id = (select auth.uid())
  );

create policy errand_events_select_participant
  on public.errand_status_events
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.errands as e
      where e.id = errand_status_events.errand_id
        and (
          e.customer_id = (select auth.uid())
          or e.rider_id = (select auth.uid())
        )
    )
  );

-- ---------------------------------------------------------------------------
-- Internal helpers
-- ---------------------------------------------------------------------------
create or replace function public.float_reserve_centavos(p_estimated_goods_centavos bigint)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select ceil(p_estimated_goods_centavos * 1.1)::bigint;
$$;

create or replace function public.log_errand_status_event(
  p_errand_id uuid,
  p_from text,
  p_to text,
  p_actor uuid
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.errand_status_events (errand_id, from_status, to_status, actor_id)
  values (p_errand_id, p_from, p_to, p_actor);
$$;

-- ---------------------------------------------------------------------------
-- RPC: customer creates errand (F2.1)
-- ---------------------------------------------------------------------------
create or replace function public.create_errand(
  p_zone_slug text,
  p_kind text,
  p_settlement_mode text,
  p_estimated_goods_centavos bigint,
  p_dropoff_landmark text,
  p_description text default null,
  p_category text default null,
  p_pickup_hint text default null,
  p_cargo_size text default null,
  p_requires_advance_payment boolean default false
)
returns public.errands
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer_id uuid := auth.uid();
  v_zone_id uuid;
  v_delivery_fee bigint := 5500;
  v_row public.errands;
begin
  if v_customer_id is null then
    raise exception 'not authenticated';
  end if;

  select z.id, z.delivery_fee_base_centavos into v_zone_id, v_delivery_fee
  from public.service_zones as z
  where z.slug = p_zone_slug and z.enabled = true;

  if v_zone_id is null then
    raise exception 'zone not found or disabled';
  end if;

  if p_kind not in ('pabili', 'padeliver') then
    raise exception 'invalid kind';
  end if;

  if p_kind = 'padeliver' and p_settlement_mode != 'customer_paid_seller' then
    raise exception 'padeliver requires customer_paid_seller';
  end if;

  if p_kind = 'pabili' and p_estimated_goods_centavos <= 0 then
    raise exception 'estimated goods required for pabili';
  end if;

  insert into public.errands (
    zone_id,
    customer_id,
    kind,
    status,
    settlement_mode,
    estimated_goods_centavos,
    delivery_fee_centavos,
    description,
    category,
    pickup_hint,
    dropoff_landmark,
    cargo_size,
    requires_advance_payment
  )
  values (
    v_zone_id,
    v_customer_id,
    p_kind,
    'awaiting_rider',
    p_settlement_mode,
    case when p_kind = 'padeliver' then 0 else p_estimated_goods_centavos end,
    v_delivery_fee,
    p_description,
    p_category,
    p_pickup_hint,
    p_dropoff_landmark,
    p_cargo_size,
    coalesce(p_requires_advance_payment, false)
  )
  returning * into v_row;

  perform public.log_errand_status_event(v_row.id, null, 'awaiting_rider', v_customer_id);
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: customer picks rider (F2.2)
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
  v_tier smallint;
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

  if not exists (
    select 1
    from public.rider_profiles as rp
    where rp.profile_id = p_rider_id and rp.kyc_status = 'approved'
  ) then
    raise exception 'rider not approved';
  end if;

  if not exists (
    select 1
    from public.rider_presence as pr
    where pr.rider_id = p_rider_id and pr.online = true
  ) then
    raise exception 'rider not online';
  end if;

  if v_row.settlement_mode = 'rider_fronts_cod' and v_row.kind = 'pabili' then
    v_needed := public.float_reserve_centavos(v_row.estimated_goods_centavos);
    select rp.vehicle_tier into v_tier from public.rider_profiles as rp where rp.profile_id = p_rider_id;
    select pr.declared_cash_centavos, pr.reserved_float_centavos
    into v_declared, v_reserved
    from public.rider_presence as pr
    where pr.rider_id = p_rider_id;
    v_available := public.rider_available_float_centavos(v_declared, v_reserved, v_tier);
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

-- ---------------------------------------------------------------------------
-- RPC: rider accepts (F2.3) — reserve float on confirm
-- ---------------------------------------------------------------------------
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
  v_reserve bigint;
  v_tier smallint;
  v_declared bigint;
  v_reserved bigint;
  v_available bigint;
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

  if v_row.status != 'awaiting_confirm' then
    raise exception 'errand not awaiting confirm';
  end if;

  if v_row.confirm_expires_at is not null and v_row.confirm_expires_at < now() then
    raise exception 'confirm window expired';
  end if;

  v_from := v_row.status;
  v_reserve := 0;

  if v_row.settlement_mode = 'rider_fronts_cod' and v_row.kind = 'pabili' then
    v_reserve := public.float_reserve_centavos(v_row.estimated_goods_centavos);
    select rp.vehicle_tier into v_tier from public.rider_profiles as rp where rp.profile_id = v_rider_id;
    select pr.declared_cash_centavos, pr.reserved_float_centavos
    into v_declared, v_reserved
    from public.rider_presence as pr
    where pr.rider_id = v_rider_id
    for update;

    v_available := public.rider_available_float_centavos(v_declared, v_reserved, v_tier);
    if v_reserve > v_available then
      raise exception 'insufficient float to accept';
    end if;

    update public.rider_presence
    set
      reserved_float_centavos = v_reserved + v_reserve,
      updated_at = now()
    where rider_id = v_rider_id;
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

-- ---------------------------------------------------------------------------
-- RPC: rider declines — customer re-picks (F2.3)
-- ---------------------------------------------------------------------------
create or replace function public.rider_decline_errand(p_errand_id uuid)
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
    raise exception 'not authenticated';
  end if;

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

  v_from := v_row.status;

  update public.errands
  set
    status = 'awaiting_rider',
    rider_id = null,
    confirm_expires_at = null,
    updated_at = now()
  where id = p_errand_id
  returning * into v_row;

  perform public.log_errand_status_event(p_errand_id, v_from, 'awaiting_rider', v_rider_id);
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: customer cancels before trip progresses
-- ---------------------------------------------------------------------------
create or replace function public.customer_cancel_errand(p_errand_id uuid)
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

  if v_row.status not in ('awaiting_rider', 'awaiting_confirm') then
    raise exception 'cannot cancel in current status';
  end if;

  v_from := v_row.status;

  update public.errands
  set
    status = 'cancelled',
    rider_id = null,
    confirm_expires_at = null,
    updated_at = now()
  where id = p_errand_id
  returning * into v_row;

  perform public.log_errand_status_event(p_errand_id, v_from, 'cancelled', v_customer_id);
  return v_row;
end;
$$;

grant select on table public.errands to authenticated;
grant select on table public.errand_status_events to authenticated;
grant execute on function public.float_reserve_centavos(bigint) to authenticated;
grant execute on function public.create_errand(
  text, text, text, bigint, text, text, text, text, text, boolean
) to authenticated;
grant execute on function public.customer_select_rider(uuid, uuid) to authenticated;
grant execute on function public.rider_accept_errand(uuid) to authenticated;
grant execute on function public.rider_decline_errand(uuid) to authenticated;
grant execute on function public.customer_cancel_errand(uuid) to authenticated;