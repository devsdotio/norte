-- F2.5 — rider receipt capture (photo + actual goods total) on a Pabili errand
-- Bucket: errand-receipts (private). Object path: {errand_uuid}/{uuid}.{ext}

-- ---------------------------------------------------------------------------
-- errand_receipts
-- ---------------------------------------------------------------------------
create table public.errand_receipts (
  id uuid primary key default gen_random_uuid(),
  errand_id uuid not null references public.errands (id) on delete cascade,
  rider_id uuid not null references public.profiles (id) on delete restrict,
  storage_path text not null,
  mime_type text not null,
  goods_total_centavos bigint not null check (goods_total_centavos >= 0),
  created_at timestamptz not null default now(),
  constraint errand_receipts_path_prefix
    check (
      storage_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
    )
);

create unique index errand_receipts_one_per_errand_idx
  on public.errand_receipts (errand_id);

create index errand_receipts_rider_idx
  on public.errand_receipts (rider_id, created_at desc);

alter table public.errand_receipts enable row level security;

create policy errand_receipts_select_participant
  on public.errand_receipts
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.errands as e
      where e.id = errand_receipts.errand_id
        and (
          e.customer_id = (select auth.uid())
          or e.rider_id = (select auth.uid())
        )
    )
  );

grant select on table public.errand_receipts to authenticated;

-- ---------------------------------------------------------------------------
-- Storage bucket: errand-receipts (private)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'errand-receipts',
  'errand-receipts',
  false,
  10485760,
  array['image/jpeg', 'image/jpg', 'image/png', 'image/webp']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy errand_receipts_storage_insert_rider
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'errand-receipts'
    and exists (
      select 1
      from public.errands as e
      where e.id::text = (storage.foldername (name))[1]
        and e.rider_id = (select auth.uid())
        and e.status = 'purchasing'
    )
  );

create policy errand_receipts_storage_select_participant
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'errand-receipts'
    and exists (
      select 1
      from public.errands as e
      where e.id::text = (storage.foldername (name))[1]
        and (
          e.customer_id = (select auth.uid())
          or e.rider_id = (select auth.uid())
        )
    )
  );

-- ---------------------------------------------------------------------------
-- RPC: rider submits the receipt — purchasing → in_transit (F2.5)
-- The rider uploads the photo to Storage first, then records the path + total.
-- ---------------------------------------------------------------------------
create or replace function public.rider_submit_receipt(
  p_errand_id uuid,
  p_storage_path text,
  p_mime_type text,
  p_goods_total_centavos bigint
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

  if v_row.kind != 'pabili' then
    raise exception 'receipts are only required for pabili';
  end if;

  if v_row.status != 'purchasing' then
    raise exception 'errand not in purchasing';
  end if;

  if p_goods_total_centavos is null or p_goods_total_centavos <= 0 then
    raise exception 'goods total required';
  end if;

  if p_storage_path is null
    or split_part(p_storage_path, '/', 1) != p_errand_id::text then
    raise exception 'receipt path must live under the errand folder';
  end if;

  if p_mime_type not in ('image/jpeg', 'image/jpg', 'image/png', 'image/webp') then
    raise exception 'unsupported receipt image type';
  end if;

  insert into public.errand_receipts (
    errand_id,
    rider_id,
    storage_path,
    mime_type,
    goods_total_centavos
  )
  values (
    p_errand_id,
    v_rider_id,
    p_storage_path,
    p_mime_type,
    p_goods_total_centavos
  );

  v_from := v_row.status;

  update public.errands
  set
    status = 'in_transit',
    updated_at = now()
  where id = p_errand_id
  returning * into v_row;

  perform public.log_errand_status_event(p_errand_id, v_from, 'in_transit', v_rider_id);
  return v_row;
end;
$$;

revoke all on function public.rider_submit_receipt(uuid, text, text, bigint) from public;
grant execute on function public.rider_submit_receipt(uuid, text, text, bigint) to authenticated;
