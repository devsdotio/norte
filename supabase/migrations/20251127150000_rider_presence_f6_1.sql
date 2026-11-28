-- F6.1 — rider_presence, float fields, tier cap helpers (docs/DATABASE.md, docs/PAYMENTS.md)

-- ---------------------------------------------------------------------------
-- Tier caps in centavos (locked pilot — keep aligned with PHASE1_BOGO)
-- ---------------------------------------------------------------------------
create or replace function public.tier_cap_centavos(p_tier smallint)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select case p_tier
    when 1 then 50000
    when 2 then 150000
    when 3 then 250000
    when 4 then 500000
    else 0::bigint
  end;
$$;

create or replace function public.rider_available_float_centavos(
  p_declared_centavos bigint,
  p_reserved_centavos bigint,
  p_vehicle_tier smallint
)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select greatest(
    0::bigint,
    least(p_declared_centavos, public.tier_cap_centavos(p_vehicle_tier)) - p_reserved_centavos
  );
$$;

-- ---------------------------------------------------------------------------
-- rider_presence (one row per rider)
-- ---------------------------------------------------------------------------
create table public.rider_presence (
  rider_id uuid primary key
    references public.rider_profiles (profile_id) on delete cascade,
  zone_id uuid references public.service_zones (id),
  online boolean not null default false,
  last_location geography(Point, 4326),
  last_location_at timestamptz,
  declared_cash_centavos bigint not null default 0
    check (declared_cash_centavos >= 0),
  reserved_float_centavos bigint not null default 0
    check (reserved_float_centavos >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (reserved_float_centavos <= declared_cash_centavos)
);

create index rider_presence_last_location_gist
  on public.rider_presence using gist (last_location);

create index rider_presence_zone_online_idx
  on public.rider_presence (zone_id, online)
  where online = true;

create trigger rider_presence_set_updated_at
  before update on public.rider_presence
  for each row
  execute function public.set_updated_at();

alter table public.rider_presence enable row level security;

create policy rider_presence_select_own
  on public.rider_presence
  for select
  to authenticated
  using (rider_id = (select auth.uid()));

-- Customer rider picker (F5.2): approved + online riders only
create policy rider_presence_select_online_for_matching
  on public.rider_presence
  for select
  to authenticated
  using (
    online = true
    and exists (
      select 1
      from public.rider_profiles as rp
      where rp.profile_id = rider_presence.rider_id
        and rp.kyc_status = 'approved'
    )
  );

create policy rider_presence_insert_own
  on public.rider_presence
  for insert
  to authenticated
  with check (rider_id = (select auth.uid()));

create policy rider_presence_update_own
  on public.rider_presence
  for update
  to authenticated
  using (rider_id = (select auth.uid()))
  with check (rider_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Auto-create presence row when rider profile is created
-- ---------------------------------------------------------------------------
create or replace function public.ensure_rider_presence_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.rider_presence (rider_id)
  values (new.profile_id)
  on conflict (rider_id) do nothing;
  return new;
end;
$$;

create trigger rider_profiles_ensure_presence
  after insert on public.rider_profiles
  for each row
  execute function public.ensure_rider_presence_row();

-- ---------------------------------------------------------------------------
-- RPC: declare cash on hand (server-enforced tier cap)
-- ---------------------------------------------------------------------------
create or replace function public.rider_update_declared_cash(p_declared_centavos bigint)
returns public.rider_presence
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
  v_tier smallint;
  v_cap bigint;
  v_row public.rider_presence;
begin
  if v_rider_id is null then
    raise exception 'not authenticated';
  end if;

  select rp.vehicle_tier into v_tier
  from public.rider_profiles as rp
  where rp.profile_id = v_rider_id;

  if not found then
    raise exception 'rider profile required';
  end if;

  v_cap := public.tier_cap_centavos(v_tier);

  if p_declared_centavos < 0 or p_declared_centavos > v_cap then
    raise exception 'declared cash exceeds tier cap or is negative';
  end if;

  insert into public.rider_presence (rider_id, declared_cash_centavos)
  values (v_rider_id, p_declared_centavos)
  on conflict (rider_id) do nothing;

  update public.rider_presence
  set
    declared_cash_centavos = p_declared_centavos,
    updated_at = now()
  where rider_id = v_rider_id
    and reserved_float_centavos <= p_declared_centavos;

  if not found then
    raise exception 'reserved float exceeds declared cash';
  end if;

  select * into v_row from public.rider_presence where rider_id = v_rider_id;
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: go online / offline (+ optional location)
-- ---------------------------------------------------------------------------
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

grant select, insert, update on table public.rider_presence to authenticated;
grant execute on function public.tier_cap_centavos(smallint) to authenticated;
grant execute on function public.rider_available_float_centavos(bigint, bigint, smallint) to authenticated;
grant execute on function public.rider_update_declared_cash(bigint) to authenticated;
grant execute on function public.rider_set_online(boolean, uuid, double precision, double precision) to authenticated;

insert into public.rider_presence (rider_id)
select profile_id from public.rider_profiles
on conflict (rider_id) do nothing;