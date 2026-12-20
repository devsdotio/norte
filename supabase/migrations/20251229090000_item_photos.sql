-- Pabili flow v3, PR 4 (spec 2026-12-19-pabili-flow-v3-design.md §1 step 1, §4.1, §5 "Item photos"; F2.1).
--
-- The customer can attach up to 3 photos of what to buy (the item, or a written list) to a Pabili. The rider sees
-- them before accepting and during the job.
--
--   Bucket errand-item-photos (private). Path {customer_id}/{file}: the app uploads while the customer is still on
--       step 1, before the errand exists (spec: "uploads start right away"), so the folder is the customer's, not the
--       errand's. The customer writes only to their own folder and can delete a photo until it is attached.
--   errand_item_photos (errand_id, position 1..3, path)   written only by customer_attach_item_photos: the errand's
--       customer, while no rider has accepted (awaiting_rider / awaiting_confirm), at most 3
--       (PHASE1_BOGO.itemPhotosMax), each their own uploaded image, attached once.
--   Who can see them: the customer, and the rider the errand is with (errands.rider_id, set when the customer picks
--       a rider and kept once accepted; the same rule as rider_errand_customer). Ops reads with service_role.
--
-- No change to create_errand_v2: the app attaches the photos right after the errand is created. A photo-only order
-- gets a short description from the app, so the description rules stay as they are.
--
-- Uploads not yet attached are capped at 10 per person (item_photo_uploads_pending), so step-1 uploads can't pile up.
-- Removing the ones that are never attached needs the Storage API (SQL deletes are refused); that cleanup job is a
-- follow-up. A delete racing an attach can leave a row whose file is gone: the app shows a "didn't load" thumbnail.
-- The limit of 3 matches PHASE1_BOGO.itemPhotosMax (item-photos.test.ts reads this file).

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. Table
-- ---------------------------------------------------------------------------

create table if not exists public.errand_item_photos (
  errand_id uuid not null references public.errands (id) on delete cascade,
  position smallint not null check (position between 1 and 3),
  path text not null unique check (char_length(path) between 3 and 300),
  created_at timestamptz not null default now(),
  primary key (errand_id, position)
);

comment on table public.errand_item_photos is
  'F2.1: up to 3 photos of what to buy (bucket errand-item-photos). Written only by customer_attach_item_photos; read by the errand''s customer and its rider.';

alter table public.errand_item_photos enable row level security;

drop policy if exists errand_item_photos_select_participant on public.errand_item_photos;
create policy errand_item_photos_select_participant
  on public.errand_item_photos
  for select
  to authenticated
  using (
    exists (
      select 1 from public.errands as e
      where e.id = errand_item_photos.errand_id
        and (e.customer_id = (select auth.uid()) or e.rider_id = (select auth.uid()))
    )
  );

revoke all on table public.errand_item_photos from public, anon, authenticated, service_role;
grant select on table public.errand_item_photos to authenticated;
grant select on table public.errand_item_photos to service_role;

-- ---------------------------------------------------------------------------
-- 2. Bucket and Storage policies
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('errand-item-photos', 'errand-item-photos', false, 10485760, array['image/jpeg', 'image/jpg', 'image/png', 'image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- How many of the caller's uploads aren't attached to an order yet. Definer, because a storage.objects policy can't
-- query storage.objects itself; it only ever counts the caller's own files.
create or replace function public.item_photo_uploads_pending()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
  from storage.objects as o
  where o.bucket_id = 'errand-item-photos'
    and o.owner_id = (select auth.uid())::text
    and not exists (select 1 from public.errand_item_photos as p where p.path = o.name)
$$;

comment on function public.item_photo_uploads_pending() is
  'F2.1: the caller''s uploads in errand-item-photos not attached to an order yet (the upload policy allows 10).';

revoke all on function public.item_photo_uploads_pending() from public, anon;
grant execute on function public.item_photo_uploads_pending() to authenticated;

-- Only into their own folder, at most 10 waiting to be attached. No update: a changed photo is a new file.
drop policy if exists errand_item_photos_storage_insert_own on storage.objects;
create policy errand_item_photos_storage_insert_own
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'errand-item-photos'
    and (storage.foldername (name))[1] = (select auth.uid())::text
    and owner_id = (select auth.uid())::text
    and (select public.item_photo_uploads_pending()) < 10
  );

-- The uploader, or the rider of an errand it is attached to. TODO(F2.8): riders with a live offer too, as in
-- rider_errand_customer.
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
        select 1
        from public.errand_item_photos as p
        join public.errands as e on e.id = p.errand_id
        where p.path = storage.objects.name
          and e.rider_id = (select auth.uid())
      )
    )
  );

-- The customer removes a photo (the × on its thumbnail) until it is attached. Once attached it stays for the rider
-- and ops, like every other errand photo.
drop policy if exists errand_item_photos_storage_delete_unattached on storage.objects;
create policy errand_item_photos_storage_delete_unattached
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'errand-item-photos'
    and owner_id = (select auth.uid())::text
    and not exists (select 1 from public.errand_item_photos as p where p.path = storage.objects.name)
  );

-- ---------------------------------------------------------------------------
-- 3. Attach
-- ---------------------------------------------------------------------------

create or replace function public.customer_attach_item_photos(p_errand_id uuid, p_paths text[])
returns setof public.errand_item_photos
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.errands;
  v_count int := coalesce(array_length(p_paths, 1), 0);
  v_path text;
  v_mime text;
  v_position smallint := 0;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  select * into v_row
  from public.errands as e
  where e.id = p_errand_id and e.customer_id = v_uid
  for update;

  if not found then
    raise exception 'errand not found';
  end if;
  if v_row.kind <> 'pabili' then
    raise exception 'Photos are for Pabili orders.' using errcode = '22023';
  end if;
  if v_row.status not in ('awaiting_rider', 'awaiting_confirm') then
    raise exception 'Photos can only be added before a rider accepts.' using errcode = 'P0001';
  end if;
  if v_count < 1 or v_count > 3 then
    raise exception 'Add 1 to 3 photos.' using errcode = '22023';
  end if;
  if (select count(distinct x) from unnest(p_paths) as x) <> v_count then
    raise exception 'The same photo was added twice.' using errcode = '22023';
  end if;

  -- Attached once. A retry with the same photos (the app lost the answer) returns them unchanged.
  if exists (select 1 from public.errand_item_photos as p where p.errand_id = p_errand_id) then
    if (select array_agg(p.path order by p.position) from public.errand_item_photos as p where p.errand_id = p_errand_id)
       = p_paths then
      return query select * from public.errand_item_photos as p where p.errand_id = p_errand_id order by p.position;
      return;
    end if;
    raise exception 'Photos are already attached to this order.' using errcode = 'P0001';
  end if;

  foreach v_path in array p_paths loop
    if v_path is null or split_part(v_path, '/', 1) <> v_uid::text then
      raise exception 'photo path must live under your own folder' using errcode = '22023';
    end if;
    -- Their own upload, stored as an image (the type Storage recorded, as for chat and drop-off photos).
    select o.metadata ->> 'mimetype' into v_mime
    from storage.objects as o
    where o.bucket_id = 'errand-item-photos' and o.name = v_path and o.owner_id = v_uid::text;
    if not found then
      raise exception 'A photo didn''t upload. Please add it again.';
    end if;
    if coalesce(v_mime, '') not in ('image/jpeg', 'image/jpg', 'image/png', 'image/webp') then
      raise exception 'That photo type isn''t supported. Please use a JPG or PNG.';
    end if;
    if exists (select 1 from public.errand_item_photos as p where p.path = v_path) then
      raise exception 'That photo belongs to another order. Please add it again.' using errcode = 'P0001';
    end if;

    v_position := v_position + 1;
    begin
      insert into public.errand_item_photos (errand_id, position, path)
      values (p_errand_id, v_position, v_path);
    exception when unique_violation then
      -- The same photo attached to another order at the same moment.
      raise exception 'That photo belongs to another order. Please add it again.' using errcode = 'P0001';
    end;
  end loop;

  return query select * from public.errand_item_photos as p where p.errand_id = p_errand_id order by p.position;
end;
$$;

comment on function public.customer_attach_item_photos(uuid, text[]) is
  'F2.1: the customer attaches 1–3 of their uploaded photos to their Pabili before a rider accepts. Once per errand; a retry with the same paths returns them.';

revoke all on function public.customer_attach_item_photos(uuid, text[]) from public, anon;
grant execute on function public.customer_attach_item_photos(uuid, text[]) to authenticated;
