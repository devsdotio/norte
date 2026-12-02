-- F1.2 / ADR-023 — customer saved places (barangay + landmark, optional in-zone point)

create table public.customer_addresses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  label text not null default 'home'
    check (label in ('home', 'work', 'other')),
  barangay text not null
    check (char_length(btrim(barangay)) between 2 and 80),
  landmark text not null
    check (char_length(btrim(landmark)) between 5 and 200),
  location extensions.geography(Point, 4326),
  zone_id uuid references public.service_zones (id),
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- A point is only ever stored together with the zone that covers it.
  constraint customer_addresses_point_needs_zone
    check (location is null or zone_id is not null)
);

create index customer_addresses_user_idx
  on public.customer_addresses (user_id, created_at desc);

create unique index customer_addresses_one_default_idx
  on public.customer_addresses (user_id)
  where is_default;

create trigger customer_addresses_set_updated_at
  before update on public.customer_addresses
  for each row
  execute function public.set_updated_at();

alter table public.customer_addresses enable row level security;

create policy customer_addresses_select_own
  on public.customer_addresses
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy customer_addresses_delete_own
  on public.customer_addresses
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- Tables start closed since 20251202090000: grant explicitly. Writes only
-- through save_customer_address (zone_id is derived server-side).
revoke all on table public.customer_addresses from anon, authenticated;
grant select, delete on table public.customer_addresses to authenticated;

-- ---------------------------------------------------------------------------
-- customer_zone_at: which enabled zone covers a point (null = none)
-- ---------------------------------------------------------------------------
create or replace function public.customer_zone_at(
  p_lng double precision,
  p_lat double precision
)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select z.slug
  from public.service_zones z
  where z.enabled
    and extensions.ST_Covers(
      z.boundary,
      extensions.ST_SetSRID(extensions.ST_MakePoint(p_lng, p_lat), 4326)::extensions.geography
    )
  order by z.slug
  limit 1;
$$;

revoke execute on function public.customer_zone_at(double precision, double precision) from public, anon;
grant execute on function public.customer_zone_at(double precision, double precision) to authenticated;

-- ---------------------------------------------------------------------------
-- save_customer_address: insert a place and make it the default
-- A point outside every enabled zone is dropped, not rejected (ADR-023).
-- ---------------------------------------------------------------------------
create or replace function public.save_customer_address(
  p_barangay text,
  p_landmark text,
  p_label text default 'home',
  p_lng double precision default null,
  p_lat double precision default null
)
returns public.customer_addresses
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_point extensions.geography;
  v_zone_id uuid;
  v_row public.customer_addresses;
begin
  if v_user_id is null then
    raise exception 'not authenticated';
  end if;

  -- Phone-OTP sign-ups may reach this before any other profile write.
  perform public.ensure_user_profile();

  if (p_lng is null) <> (p_lat is null) then
    raise exception 'lng and lat must be given together';
  end if;

  if p_lng is not null then
    v_point := extensions.ST_SetSRID(extensions.ST_MakePoint(p_lng, p_lat), 4326)::extensions.geography;
    select z.id into v_zone_id
    from public.service_zones z
    where z.enabled and extensions.ST_Covers(z.boundary, v_point)
    order by z.slug
    limit 1;
    if v_zone_id is null then
      v_point := null;
    end if;
  end if;

  update public.customer_addresses
  set is_default = false
  where user_id = v_user_id and is_default;

  insert into public.customer_addresses (user_id, label, barangay, landmark, location, zone_id, is_default)
  values (v_user_id, coalesce(p_label, 'home'), btrim(p_barangay), btrim(p_landmark), v_point, v_zone_id, true)
  returning * into v_row;

  return v_row;
end;
$$;

revoke execute on function public.save_customer_address(text, text, text, double precision, double precision) from public, anon;
grant execute on function public.save_customer_address(text, text, text, double precision, double precision) to authenticated;
