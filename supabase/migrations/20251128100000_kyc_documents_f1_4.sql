-- F1.4 — KYC document metadata + private Storage bucket (paths in DB, not base64)

-- ---------------------------------------------------------------------------
-- rider_kyc_documents
-- ---------------------------------------------------------------------------
create table public.rider_kyc_documents (
  id uuid primary key default gen_random_uuid(),
  rider_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null
    check (kind in ('government_id', 'drivers_license', 'vehicle_registration')),
  storage_path text not null,
  mime_type text not null,
  sha256 text,
  uploaded_at timestamptz not null default now(),
  constraint rider_kyc_documents_rider_kind_unique unique (rider_id, kind),
  constraint rider_kyc_documents_path_prefix
    check (
      storage_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
    )
);

create index rider_kyc_documents_rider_id_idx
  on public.rider_kyc_documents (rider_id);

alter table public.rider_kyc_documents enable row level security;

create policy rider_kyc_documents_select_own
  on public.rider_kyc_documents
  for select
  to authenticated
  using (rider_id = (select auth.uid()));

create policy rider_kyc_documents_insert_own
  on public.rider_kyc_documents
  for insert
  to authenticated
  with check (rider_id = (select auth.uid()));

create policy rider_kyc_documents_update_own
  on public.rider_kyc_documents
  for update
  to authenticated
  using (rider_id = (select auth.uid()))
  with check (rider_id = (select auth.uid()));

grant select, insert, update on table public.rider_kyc_documents to authenticated;

-- ---------------------------------------------------------------------------
-- Storage bucket: kyc-documents (private)
-- Object path: {rider_uuid}/{kind}.{ext}
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'kyc-documents',
  'kyc-documents',
  false,
  10485760,
  array['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/pdf']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy kyc_documents_storage_insert_own
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'kyc-documents'
    and (storage.foldername (name))[1] = (select auth.uid())::text
  );

create policy kyc_documents_storage_select_own
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'kyc-documents'
    and (storage.foldername (name))[1] = (select auth.uid())::text
  );

create policy kyc_documents_storage_update_own
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'kyc-documents'
    and (storage.foldername (name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'kyc-documents'
    and (storage.foldername (name))[1] = (select auth.uid())::text
  );