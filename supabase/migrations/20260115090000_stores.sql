-- F2.7 — store directory (ADR-037; scope decided with Rendyll 2026-12-28).
--
-- A customer can pick a store for a Pabili instead of "anywhere" (still the default). Ops list stores in web-admin;
-- a store a customer adds is 'pending': usable by them at once, shown to everyone only after ops list it. No menus,
-- prices or ratings (merchant features, Phase 2). Google Maps search (`place-search`) is a follow-up: `source`
-- already allows 'google' and `google_place_id` is kept for it, but nothing writes them yet.
--
-- Rules mirrored in packages/shared/src/domain/stores.ts (stores.test.ts reads this file):
--   name 2–80 characters, landmark note ≤ 200, hours ≤ 80; categories food, grocery, pharmacy, palengke, other;
--   a customer adds at most 5 stores a day; an errand's store pin must be within 150 m of the store; 5 recent stores.
--
--   stores                      read through RLS: any signed-in user reads 'listed' stores, a customer also reads
--                               their own 'pending' ones. No client writes. A few dozen rows in the pilot, so search
--                               is a client-side filter of the listed rows; no trigram index (add one if it grows).
--   errands.store_id            nullable. The pin and pickup_hint stay what the rider uses; store_id records which
--                               store it was (recents, ops, the merchant side later).
--   customer_add_store          a pending store inside an enabled zone; a retry with the same name near the same
--                               spot returns the same row.
--   customer_recent_stores      the stores on the customer's latest delivered errands (still visible to them).
--   customer_set_errand_store   links a store to the customer's new Pabili right after create_errand_v2 (as item
--                               photos do), so create_errand_v2 is unchanged. The store must be visible to them and
--                               the errand's quoted store pin within 150 m of it.
--   admin_save_store            ops add a listed store or edit one (name, category, pin, note, hours).
--   admin_review_store          ops list, hide, or merge a store into another (its errands move to the other one).

-- ---------------------------------------------------------------------------
-- 1. stores
-- ---------------------------------------------------------------------------

create table public.stores (
  id uuid primary key default gen_random_uuid(),
  zone_id uuid not null references public.service_zones (id),
  name text not null check (char_length(name) between 2 and 80),
  category text not null check (category in ('food', 'grocery', 'pharmacy', 'palengke', 'other')),
  location extensions.geography(Point, 4326) not null,
  note text check (note is null or char_length(note) <= 200),
  hours text check (hours is null or char_length(hours) <= 80),
  status text not null default 'pending' check (status in ('listed', 'pending', 'hidden')),
  source text not null check (source in ('ops', 'customer', 'google')),
  google_place_id text,
  created_by uuid references public.profiles (id) on delete set null,
  merged_into uuid references public.stores (id) on delete set null,
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint stores_merged_hidden check (merged_into is null or (status = 'hidden' and merged_into <> id))
);

comment on table public.stores is
  'F2.7: stores a customer can pick for a Pabili. listed = everyone in the zone; pending = only the customer who added it until ops list it; hidden = nobody. Writes only through RPCs.';

-- The app reads the zone's listed stores; ops read the pending queue; a customer's own pending stores and daily count.
create index stores_zone_status_idx on public.stores (zone_id, status, name);
create index stores_pending_idx on public.stores (created_at) where status = 'pending';
create index stores_created_by_idx on public.stores (created_by, created_at) where created_by is not null;

create trigger stores_set_updated_at
  before update on public.stores
  for each row
  execute function public.set_updated_at();

create trigger stores_refuse_deleted
  before insert on public.stores
  for each row
  execute function public.refuse_deleted_profile('created_by');

alter table public.stores enable row level security;

create policy stores_select_visible
  on public.stores
  for select
  to authenticated
  using (
    status = 'listed'
    or (status = 'pending' and created_by = (select auth.uid()))
  );

revoke all on table public.stores from public, anon, authenticated;
-- Every column but who added or reviewed it (a listed customer store must not name its customer; nor ops).
grant select (id, zone_id, name, category, location, note, hours, status, source, google_place_id, merged_into,
  created_at, updated_at) on table public.stores to authenticated;
grant select, insert, update, delete on table public.stores to service_role;

-- ---------------------------------------------------------------------------
-- 2. errands.store_id
-- ---------------------------------------------------------------------------

alter table public.errands
  add column store_id uuid references public.stores (id) on delete set null;

comment on column public.errands.store_id is
  'F2.7: the store the customer picked (null for "anywhere" or a hand-dropped pin). Set by customer_set_errand_store; moved by admin_review_store merge.';

-- Recents (customer + store) and merges (store).
create index errands_store_idx on public.errands (store_id) where store_id is not null;

-- ---------------------------------------------------------------------------
-- 3. Customer RPCs
-- ---------------------------------------------------------------------------

create or replace function public.customer_add_store(
  p_name text,
  p_category text,
  p_lng double precision,
  p_lat double precision,
  p_note text default null
)
returns public.stores
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_point extensions.geography;
  v_zone_id uuid;
  v_row public.stores;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if exists (select 1 from public.profiles as p where p.id = v_uid and p.customer_status = 'suspended') then
    raise exception 'Your account is on hold. Contact Norte support.';
  end if;

  if char_length(v_name) < 2 then
    raise exception 'Enter the store''s name.' using errcode = '22023';
  end if;
  if char_length(v_name) > 80 then
    raise exception 'Keep the name under 80 characters.' using errcode = '22023';
  end if;
  if p_category is null or p_category not in ('food', 'grocery', 'pharmacy', 'palengke', 'other') then
    raise exception 'Choose what kind of store it is.' using errcode = '22023';
  end if;
  if v_note is not null and char_length(v_note) > 200 then
    raise exception 'Keep the landmark under 200 characters.' using errcode = '22023';
  end if;
  if p_lng is null or p_lat is null or p_lng not between -180 and 180 or p_lat not between -90 and 90 then
    raise exception 'Set the store''s pin on the map.' using errcode = '22023';
  end if;

  v_point := extensions.ST_SetSRID(extensions.ST_MakePoint(p_lng, p_lat), 4326)::extensions.geography;
  select z.id into v_zone_id
  from public.service_zones as z
  where z.enabled and extensions.ST_Covers(z.boundary, v_point)
  limit 1;
  if v_zone_id is null then
    raise exception 'That spot is outside the area Norte serves.' using errcode = 'P0001';
  end if;

  -- One customer at a time, so the daily count and the retry check can't race.
  perform pg_advisory_xact_lock(hashtextextended('customer_add_store:' || v_uid::text, 0));

  -- A retry (same name near the same spot) gets the store it already made.
  select * into v_row
  from public.stores as s
  where s.created_by = v_uid
    and s.status in ('pending', 'listed')
    and lower(s.name) = lower(v_name)
    and extensions.ST_DWithin(s.location, v_point, 150)
  order by s.created_at desc
  limit 1;
  if found then
    return v_row;
  end if;

  if (
    select count(*)
    from public.stores as s
    where s.created_by = v_uid
      and s.source = 'customer'
      and s.created_at > now() - interval '1 day'
  ) >= 5 then
    raise exception 'You''ve added the most stores for today. Pick one from the list, or try again tomorrow.'
      using errcode = 'P0001';
  end if;

  insert into public.stores (zone_id, name, category, location, note, status, source, created_by)
  values (v_zone_id, v_name, p_category, v_point, v_note, 'pending', 'customer', v_uid)
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.customer_add_store(text, text, double precision, double precision, text) from public, anon;
grant execute on function public.customer_add_store(text, text, double precision, double precision, text) to authenticated;

comment on function public.customer_add_store(text, text, double precision, double precision, text) is
  'F2.7: the customer adds a store (pending until ops list it; usable by them at once). Inside an enabled zone; 5 a day; a retry returns the same row.';

-- Runs as the caller: RLS on errands and stores decides what they see.
create or replace function public.customer_recent_stores()
returns table (id uuid, name text, category text, location extensions.geography, note text, hours text, status text)
language sql
stable
security invoker
set search_path = ''
as $$
  select s.id, s.name, s.category, s.location, s.note, s.hours, s.status
  from public.stores as s
  join (
    select e.store_id, max(e.created_at) as last_at
    from public.errands as e
    where e.customer_id = (select auth.uid())
      and e.status = 'delivered'
      and e.store_id is not null
    group by e.store_id
  ) as r on r.store_id = s.id
  -- RLS on stores keeps it to listed ones and the caller's own pending ones (hidden and merged drop out).
  order by r.last_at desc, s.name
  limit 5;
$$;

revoke all on function public.customer_recent_stores() from public, anon;
grant execute on function public.customer_recent_stores() to authenticated;

comment on function public.customer_recent_stores() is
  'F2.7: the stores on the customer''s latest delivered errands that they can still see, newest first.';

create or replace function public.customer_set_errand_store(p_errand_id uuid, p_store_id uuid)
returns public.errands
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_errand public.errands;
  v_store public.stores;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  select * into v_errand
  from public.errands as e
  where e.id = p_errand_id and e.customer_id = v_uid
  for update;
  if not found then
    raise exception 'errand not found';
  end if;

  if v_errand.store_id is not distinct from p_store_id then
    return v_errand;
  end if;
  if v_errand.store_id is not null then
    raise exception 'This errand already has a store.' using errcode = 'P0001';
  end if;
  if v_errand.kind <> 'pabili' then
    raise exception 'Only a Pabili has a store.' using errcode = '22023';
  end if;
  if v_errand.status not in ('draft', 'awaiting_rider') or v_errand.rider_id is not null then
    raise exception 'The store can''t be changed once a rider has the errand.' using errcode = 'P0001';
  end if;

  select * into v_store
  from public.stores as s
  where s.id = p_store_id
    and (s.status = 'listed' or (s.status = 'pending' and s.created_by = v_uid));
  if not found then
    raise exception 'That store isn''t available. Pick another.' using errcode = 'P0001';
  end if;
  if v_store.zone_id <> v_errand.zone_id then
    raise exception 'That store is outside this errand''s area.' using errcode = 'P0001';
  end if;
  if v_errand.pickup_location is null
     or extensions.ST_Distance(v_errand.pickup_location, v_store.location) > 150 then
    raise exception 'The store pin doesn''t match the store. Pick the store again.' using errcode = 'P0001';
  end if;

  update public.errands
  set store_id = v_store.id
  where id = v_errand.id
  returning * into v_errand;

  return v_errand;
end;
$$;

revoke all on function public.customer_set_errand_store(uuid, uuid) from public, anon;
grant execute on function public.customer_set_errand_store(uuid, uuid) to authenticated;

comment on function public.customer_set_errand_store(uuid, uuid) is
  'F2.7: links a listed (or the customer''s own pending) store to their new Pabili, before a rider has it; the quoted store pin must be within 150 m of the store. Retry-safe.';

-- ---------------------------------------------------------------------------
-- 4. Admin RPCs (service role, p_admin_id checked)
-- ---------------------------------------------------------------------------

create or replace function public.admin_save_store(
  p_admin_id uuid,
  p_store_id uuid,
  p_name text,
  p_category text,
  p_lng double precision,
  p_lat double precision,
  p_note text default null,
  p_hours text default null
)
returns public.stores
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_hours text := nullif(btrim(coalesce(p_hours, '')), '');
  v_point extensions.geography;
  v_zone_id uuid;
  v_row public.stores;
begin
  perform public.assert_admin_actor(p_admin_id);

  if char_length(v_name) < 2 then
    raise exception 'Enter the store''s name.' using errcode = '22023';
  end if;
  if char_length(v_name) > 80 then
    raise exception 'Keep the name under 80 characters.' using errcode = '22023';
  end if;
  if p_category is null or p_category not in ('food', 'grocery', 'pharmacy', 'palengke', 'other') then
    raise exception 'Choose what kind of store it is.' using errcode = '22023';
  end if;
  if v_note is not null and char_length(v_note) > 200 then
    raise exception 'Keep the landmark under 200 characters.' using errcode = '22023';
  end if;
  if v_hours is not null and char_length(v_hours) > 80 then
    raise exception 'Keep the hours under 80 characters.' using errcode = '22023';
  end if;
  if p_lng is null or p_lat is null or p_lng not between -180 and 180 or p_lat not between -90 and 90 then
    raise exception 'Enter the store''s latitude and longitude.' using errcode = '22023';
  end if;

  v_point := extensions.ST_SetSRID(extensions.ST_MakePoint(p_lng, p_lat), 4326)::extensions.geography;
  select z.id into v_zone_id
  from public.service_zones as z
  where z.enabled and extensions.ST_Covers(z.boundary, v_point)
  limit 1;
  if v_zone_id is null then
    raise exception 'That pin is outside every service zone.' using errcode = 'P0001';
  end if;

  if p_store_id is null then
    insert into public.stores (
      zone_id, name, category, location, note, hours, status, source, created_by, reviewed_by, reviewed_at
    )
    values (v_zone_id, v_name, p_category, v_point, v_note, v_hours, 'listed', 'ops', p_admin_id, p_admin_id, now())
    returning * into v_row;
    return v_row;
  end if;

  select * into v_row from public.stores as s where s.id = p_store_id for update;
  if not found then
    raise exception 'store not found';
  end if;
  if v_row.merged_into is not null then
    raise exception 'This store was merged into another one. Edit that one instead.' using errcode = 'P0001';
  end if;

  update public.stores
  set zone_id = v_zone_id,
      name = v_name,
      category = p_category,
      location = v_point,
      note = v_note,
      hours = v_hours,
      reviewed_by = p_admin_id,
      reviewed_at = now()
  where id = p_store_id
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.admin_save_store(uuid, uuid, text, text, double precision, double precision, text, text)
  from public, anon, authenticated;
grant execute on function public.admin_save_store(uuid, uuid, text, text, double precision, double precision, text, text)
  to service_role;

comment on function public.admin_save_store(uuid, uuid, text, text, double precision, double precision, text, text) is
  'F2.7: ops add a listed store (p_store_id null) or edit one; the pin must be inside an enabled zone.';

create or replace function public.admin_review_store(
  p_admin_id uuid,
  p_store_id uuid,
  p_action text,
  p_merge_into uuid default null
)
returns public.stores
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.stores;
  v_target public.stores;
begin
  perform public.assert_admin_actor(p_admin_id);

  if p_action is null or p_action not in ('list', 'hide', 'merge') then
    raise exception 'Choose list, hide or merge.' using errcode = '22023';
  end if;
  if p_action <> 'merge' and p_merge_into is not null then
    raise exception 'Only a merge has a store to merge into.' using errcode = '22023';
  end if;

  perform 1 from public.stores as s where s.id in (p_store_id, p_merge_into) order by s.id for update;
  select * into v_row from public.stores as s where s.id = p_store_id;
  if not found then
    raise exception 'store not found';
  end if;
  if v_row.merged_into is not null then
    raise exception 'This store was merged into another one already.' using errcode = 'P0001';
  end if;

  if p_action = 'merge' then
    if p_merge_into is null then
      raise exception 'Choose the store to merge into.' using errcode = '22023';
    end if;
    if p_merge_into = p_store_id then
      raise exception 'A store can''t be merged into itself.' using errcode = '22023';
    end if;
    select * into v_target from public.stores as s where s.id = p_merge_into;
    if not found or v_target.status <> 'listed' then
      raise exception 'Merge into a listed store.' using errcode = 'P0001';
    end if;
    if v_target.zone_id <> v_row.zone_id then
      raise exception 'Both stores must be in the same zone.' using errcode = 'P0001';
    end if;

    update public.errands set store_id = v_target.id where store_id = v_row.id;

    update public.stores
    set status = 'hidden', merged_into = v_target.id, reviewed_by = p_admin_id, reviewed_at = now()
    where id = v_row.id
    returning * into v_row;
    return v_row;
  end if;

  update public.stores
  set status = case p_action when 'list' then 'listed' else 'hidden' end,
      reviewed_by = p_admin_id,
      reviewed_at = now()
  where id = v_row.id
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.admin_review_store(uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.admin_review_store(uuid, uuid, text, uuid) to service_role;

comment on function public.admin_review_store(uuid, uuid, text, uuid) is
  'F2.7: ops list or hide a store, or merge it into a listed store in the same zone (its errands move there; it is hidden).';

-- ---------------------------------------------------------------------------
-- 6. Account deletion (F1.15): the customer's pending stores are hidden and lose their note.
-- Listed ones stay (ops checked them; they no longer name anyone to clients).
-- ---------------------------------------------------------------------------

create or replace function public.stores_hide_deleted_customer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.stores
  set status = 'hidden', note = null
  where created_by = new.id and status = 'pending';
  return null;
end;
$$;

revoke all on function public.stores_hide_deleted_customer() from public, anon, authenticated, service_role;

create trigger profiles_hide_deleted_customer_stores
  after update of deleted_at on public.profiles
  for each row
  when (old.deleted_at is null and new.deleted_at is not null)
  execute function public.stores_hide_deleted_customer();
