-- F3.1 / F3.4 — Padeliver seller-paid proof (ADR-031; PAYMENTS.md "customer_paid_seller").
--
--   errand_seller_proofs   one per Padeliver errand, optional: a payment screenshot and/or a note
--                          ("Order #1234, under Maria") so the rider can claim the item.
--   customer_attach_seller_proof   the customer adds or replaces it until the rider picks up
--                          (awaiting_rider, awaiting_confirm, confirmed). Mirrors canAttachSellerProof.
--   Storage: the customer uploads into the existing private job-proofs bucket under {errand_id}/;
--   the errand's customer and rider already read that folder (20251204190000).
-- The customer may pick the screenshot from their gallery: camera-only is a rider rule, and a
-- payment screenshot can only come from the gallery.

create table public.errand_seller_proofs (
  errand_id uuid primary key references public.errands (id) on delete cascade,
  customer_id uuid not null references public.profiles (id) on delete restrict,
  storage_path text check (
    storage_path is null or storage_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
  ),
  mime_type text check (mime_type is null or mime_type in ('image/jpeg', 'image/jpg', 'image/png', 'image/webp')),
  note text check (note is null or char_length(note) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint errand_seller_proofs_something check (storage_path is not null or note is not null),
  constraint errand_seller_proofs_mime_with_path check ((storage_path is null) = (mime_type is null))
);

alter table public.errand_seller_proofs enable row level security;

-- The errand's customer and its rider (once picked) read it; ops reads with the service role.
create policy errand_seller_proofs_select_participant
  on public.errand_seller_proofs
  for select
  to authenticated
  using (
    exists (
      select 1 from public.errands as e
      where e.id = errand_seller_proofs.errand_id
        and (e.customer_id = (select auth.uid()) or e.rider_id = (select auth.uid()))
    )
  );

-- Writes only through the RPC below (ADR-016).
revoke all on table public.errand_seller_proofs from public, anon, authenticated;
grant select on table public.errand_seller_proofs to authenticated;
revoke insert, update, delete, truncate on table public.errand_seller_proofs from service_role;
grant select on table public.errand_seller_proofs to service_role;

-- Customer upload into job-proofs while the proof can still change.
create policy job_proofs_storage_insert_customer_seller
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'job-proofs'
    and exists (
      select 1 from public.errands as e
      where e.id::text = (storage.foldername (name))[1]
        and e.customer_id = (select auth.uid())
        and e.kind = 'padeliver'
        and e.status in ('awaiting_rider', 'awaiting_confirm', 'confirmed')
    )
  );

-- The customer removes their own replaced or withdrawn screenshot, so a rider
-- can't still open it from the folder. Only objects they uploaded, only while
-- the proof can still change (the rider's photos are the rider's).
create policy job_proofs_storage_delete_customer_seller
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'job-proofs'
    and owner_id = (select auth.uid())::text
    and exists (
      select 1 from public.errands as e
      where e.id::text = (storage.foldername (name))[1]
        and e.customer_id = (select auth.uid())
        and e.kind = 'padeliver'
        and e.status in ('awaiting_rider', 'awaiting_confirm', 'confirmed')
    )
  );

-- ---------------------------------------------------------------------------
-- RPC: customer adds or replaces the seller-paid proof (upload to Storage first)
-- Sends the whole proof each time: screenshot path (or null) and note (or null).
-- ---------------------------------------------------------------------------
create or replace function public.customer_attach_seller_proof(
  p_errand_id uuid,
  p_storage_path text default null,
  p_note text default null
)
returns public.errand_seller_proofs
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer_id uuid := auth.uid();
  v_row public.errands;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_path text := nullif(btrim(coalesce(p_storage_path, '')), '');
  v_mime text;
  v_proof public.errand_seller_proofs;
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

  if v_row.kind != 'padeliver' then
    raise exception 'Only Padeliver errands take a seller payment proof.';
  end if;

  if v_row.status = 'cancelled' then
    raise exception 'This errand was cancelled.';
  end if;

  if v_row.status not in ('awaiting_rider', 'awaiting_confirm', 'confirmed') then
    raise exception 'Your rider has already picked it up, so the proof can''t change.';
  end if;

  if v_note is not null and char_length(v_note) > 200 then
    raise exception 'Keep the note under 200 characters.' using errcode = '22023';
  end if;

  if v_path is null and v_note is null then
    raise exception 'Add a screenshot or a note.' using errcode = '22023';
  end if;

  if v_path is not null then
    if split_part(v_path, '/', 1) != p_errand_id::text then
      raise exception 'proof path must live under the errand folder';
    end if;

    -- The customer's own upload; the type is the one Storage recorded.
    select o.metadata ->> 'mimetype' into v_mime
    from storage.objects as o
    where o.bucket_id = 'job-proofs' and o.name = v_path and o.owner_id = v_customer_id::text;

    if not found then
      raise exception 'The screenshot didn''t upload. Please add it again.';
    end if;

    if v_mime is null or v_mime not in ('image/jpeg', 'image/jpg', 'image/png', 'image/webp') then
      raise exception 'That picture type isn''t supported. Please use a JPG or PNG.';
    end if;
  end if;

  insert into public.errand_seller_proofs (errand_id, customer_id, storage_path, mime_type, note)
  values (p_errand_id, v_customer_id, v_path, v_mime, v_note)
  on conflict (errand_id) do update set
    storage_path = excluded.storage_path,
    mime_type = excluded.mime_type,
    note = excluded.note,
    updated_at = now()
  returning * into v_proof;

  return v_proof;
end;
$$;

revoke all on function public.customer_attach_seller_proof(uuid, text, text) from public, anon;
grant execute on function public.customer_attach_seller_proof(uuid, text, text) to authenticated;
