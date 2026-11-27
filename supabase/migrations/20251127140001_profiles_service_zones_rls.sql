-- F1.2 — profiles, service_zones, rider_profiles + RLS

-- ---------------------------------------------------------------------------
-- profiles (1:1 with auth.users)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role text not null default 'customer'
    check (role in ('customer', 'driver', 'merchant', 'admin')),
  display_name text not null default '',
  phone text,
  locale text not null default 'en',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index profiles_role_idx on public.profiles (role);

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row
  execute function public.set_updated_at();

alter table public.profiles enable row level security;

create policy profiles_select_own
  on public.profiles
  for select
  to authenticated
  using ((select auth.uid()) = id);

create policy profiles_update_own
  on public.profiles
  for update
  to authenticated
  using ((select auth.uid()) = id)
  with check (
    (select auth.uid()) = id
    and role = (
      select p.role
      from public.profiles as p
      where p.id = (select auth.uid())
    )
  );

-- ---------------------------------------------------------------------------
-- service_zones
-- ---------------------------------------------------------------------------
create table public.service_zones (
  id uuid primary key default gen_random_uuid(),
  slug text not null,
  name text not null,
  municipality_code text not null,
  enabled boolean not null default false,
  phase smallint not null default 1
    check (phase in (1, 2)),
  delivery_fee_base_centavos bigint not null default 0
    check (delivery_fee_base_centavos >= 0),
  boundary geography(Polygon, 4326) not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint service_zones_slug_unique unique (slug)
);

create index service_zones_boundary_gist
  on public.service_zones using gist (boundary);

create index service_zones_enabled_idx
  on public.service_zones (enabled)
  where enabled = true;

create trigger service_zones_set_updated_at
  before update on public.service_zones
  for each row
  execute function public.set_updated_at();

alter table public.service_zones enable row level security;

create policy service_zones_select_enabled
  on public.service_zones
  for select
  to authenticated
  using (enabled = true);

-- ---------------------------------------------------------------------------
-- rider_profiles (rider extension of profiles)
-- ---------------------------------------------------------------------------
create table public.rider_profiles (
  profile_id uuid primary key
    references public.profiles (id) on delete cascade,
  vehicle_tier smallint not null default 2 check (vehicle_tier between 1 and 4),
  kyc_status text not null default 'pending'
    check (kyc_status in ('pending', 'approved', 'rejected', 'resubmit')),
  pabili_enabled boolean not null default true,
  padeliver_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index rider_profiles_kyc_status_idx
  on public.rider_profiles (kyc_status);

create trigger rider_profiles_set_updated_at
  before update on public.rider_profiles
  for each row
  execute function public.set_updated_at();

alter table public.rider_profiles enable row level security;

create policy rider_profiles_select_own
  on public.rider_profiles
  for select
  to authenticated
  using (profile_id = (select auth.uid()));

create policy rider_profiles_insert_own
  on public.rider_profiles
  for insert
  to authenticated
  with check (profile_id = (select auth.uid()));

create policy rider_profiles_update_own
  on public.rider_profiles
  for update
  to authenticated
  using (profile_id = (select auth.uid()))
  with check (profile_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- auth signup → profile
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, phone, display_name)
  values (
    new.id,
    new.phone,
    coalesce(new.raw_user_meta_data ->> 'display_name', '')
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Bogo pilot zone (PHASE1_BOGO.zoneSlug, ₱55 delivery = 5500 centavos)
-- Approximate municipality boundary — refine polygon before production GIS.
-- ---------------------------------------------------------------------------
insert into public.service_zones (
  slug,
  name,
  municipality_code,
  enabled,
  phase,
  delivery_fee_base_centavos,
  boundary
)
values (
  'bogo-city',
  'Bogo City',
  'PH-072214000',
  true,
  1,
  5500,
  extensions.ST_GeogFromText(
    'POLYGON((123.92 10.98, 124.08 10.98, 124.08 11.12, 123.92 11.12, 123.92 10.98))'
  )
);

grant select, update on table public.profiles to authenticated;
grant select on table public.service_zones to authenticated;
grant select, insert, update on table public.rider_profiles to authenticated;