-- F3.4 — proof of delivery + "Pin was wrong" reports (ADR-031).
--
--   job_proofs          one photo per job and kind (drop-off now; pickup later). Generic job ref
--                       (job_kind + job_id) so other services reuse it. Bucket job-proofs (private),
--                       object path {errand_uuid}/{file}.
--   rider_submit_dropoff_proof   the rider records the photo while in transit; a retake replaces it.
--   rider_settle_errand          refuses to settle without a drop-off photo (body from 20251204180000).
--   job_pin_reports     a rider says the store/pickup or drop-off pin was wrong. The fee stays locked;
--                       the rider's last known location is kept as evidence. Ops reviews in web-admin;
--                       customers with PHASE1_BOGO.wrongPinFlagReports (2) reports are flagged there.
--   admin_review_pin_report      ops closes a report with an optional note (service_role only).

-- ---------------------------------------------------------------------------
-- job_proofs
-- ---------------------------------------------------------------------------
create table public.job_proofs (
  id uuid primary key default gen_random_uuid(),
  job_kind text not null check (job_kind in ('errand')),
  job_id uuid not null,
  kind text not null check (kind in ('pickup', 'dropoff')),
  rider_id uuid not null references public.profiles (id) on delete restrict,
  storage_path text not null check (storage_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'),
  mime_type text not null check (mime_type in ('image/jpeg', 'image/jpg', 'image/png', 'image/webp')),
  created_at timestamptz not null default now(),
  constraint job_proofs_one_per_kind unique (job_kind, job_id, kind)
);

create index job_proofs_rider_idx on public.job_proofs (rider_id, created_at desc);

alter table public.job_proofs enable row level security;

-- The customer and the rider of the errand see its photos; ops reads with the service role.
create policy job_proofs_select_participant
  on public.job_proofs
  for select
  to authenticated
  using (
    job_kind = 'errand'
    and exists (
      select 1 from public.errands as e
      where e.id = job_proofs.job_id
        and (e.customer_id = (select auth.uid()) or e.rider_id = (select auth.uid()))
    )
  );

-- Writes only through the RPCs below (ADR-016).
revoke all on table public.job_proofs from public, anon, authenticated;
grant select on table public.job_proofs to authenticated;
revoke insert, update, delete, truncate on table public.job_proofs from service_role;
grant select on table public.job_proofs to service_role;

-- ---------------------------------------------------------------------------
-- Storage bucket: job-proofs (private)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('job-proofs', 'job-proofs', false, 10485760, array['image/jpeg', 'image/jpg', 'image/png', 'image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy job_proofs_storage_insert_rider
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'job-proofs'
    and exists (
      select 1 from public.errands as e
      where e.id::text = (storage.foldername (name))[1]
        and e.rider_id = (select auth.uid())
        and e.status = 'in_transit'
    )
  );

create policy job_proofs_storage_select_participant
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'job-proofs'
    and exists (
      select 1 from public.errands as e
      where e.id::text = (storage.foldername (name))[1]
        and (e.customer_id = (select auth.uid()) or e.rider_id = (select auth.uid()))
    )
  );

-- ---------------------------------------------------------------------------
-- RPC: rider records the drop-off photo (upload to Storage first)
-- ---------------------------------------------------------------------------
create or replace function public.rider_submit_dropoff_proof(
  p_errand_id uuid,
  p_storage_path text,
  p_mime_type text
)
returns public.job_proofs
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
  v_row public.errands;
  v_proof public.job_proofs;
  v_object_mime text;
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

  if p_storage_path is null
    or split_part(p_storage_path, '/', 1) != p_errand_id::text then
    raise exception 'proof path must live under the errand folder';
  end if;

  if p_mime_type is null or p_mime_type not in ('image/jpeg', 'image/jpg', 'image/png', 'image/webp') then
    raise exception 'That photo type isn''t supported. Please use a JPG or PNG.';
  end if;

  -- The rider's own upload; the type stored is the one Storage recorded when present.
  select coalesce(o.metadata ->> 'mimetype', p_mime_type) into v_object_mime
  from storage.objects as o
  where o.bucket_id = 'job-proofs' and o.name = p_storage_path and o.owner_id = v_rider_id::text;

  if not found then
    raise exception 'The photo didn''t upload. Please take it again.';
  end if;

  if v_object_mime not in ('image/jpeg', 'image/jpg', 'image/png', 'image/webp') then
    raise exception 'That photo type isn''t supported. Please use a JPG or PNG.';
  end if;

  insert into public.job_proofs (job_kind, job_id, kind, rider_id, storage_path, mime_type)
  values ('errand', p_errand_id, 'dropoff', v_rider_id, p_storage_path, v_object_mime)
  on conflict (job_kind, job_id, kind) do update set
    rider_id = excluded.rider_id,
    storage_path = excluded.storage_path,
    mime_type = excluded.mime_type,
    created_at = now()
  returning * into v_proof;

  return v_proof;
end;
$$;

revoke all on function public.rider_submit_dropoff_proof(uuid, text, text) from public, anon;
grant execute on function public.rider_submit_dropoff_proof(uuid, text, text) to authenticated;

-- Settled at the door (body from 20251204180000) -------------------------------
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
  v_hold bigint;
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

  -- ADR-031: a drop-off photo before the door payment (both kinds).
  if not exists (
    select 1 from public.job_proofs as jp
    where jp.job_kind = 'errand' and jp.job_id = p_errand_id and jp.kind = 'dropoff'
      and jp.rider_id = v_rider_id
  ) then
    raise exception 'Take the drop-off photo before you collect payment.';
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

  -- ADR-029: the Pabili service fee is collected at the door, 100% to the rider.
  v_due := v_goods + v_row.delivery_fee_centavos + v_row.service_fee_centavos + v_tip;
  -- Pilot commission: 12% of delivery fee only (PHASE1_LOCKED.md).
  v_commission := public.commission_for_delivery_fee(v_row.delivery_fee_centavos);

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
    service_fee_centavos,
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
    v_row.service_fee_centavos,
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

  -- ADR-028 (after the float, same lock order as accept / cancel): the hold becomes the charge (release + commission). An errand
  -- accepted before credit existed has no hold and is not charged.
  v_hold := public.credit_release_job_hold('errand', p_errand_id, v_rider_id);
  if v_hold > 0 and v_commission > 0 then
    insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, job_kind, job_id, actor_id)
    values (v_rider_id, 'commission', -v_commission, 'errand', p_errand_id, v_rider_id);
  end if;
  select * into v_row from public.errands where id = p_errand_id;

  perform public.log_errand_status_event(p_errand_id, v_from, 'delivered', v_rider_id);
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- job_pin_reports
-- ---------------------------------------------------------------------------
create table public.job_pin_reports (
  id uuid primary key default gen_random_uuid(),
  job_kind text not null check (job_kind in ('errand')),
  job_id uuid not null,
  pin text not null check (pin in ('pickup', 'dropoff')),
  rider_id uuid not null references public.profiles (id) on delete restrict,
  customer_id uuid not null references public.profiles (id) on delete restrict,
  job_status text not null,
  note text check (note is null or char_length(note) <= 300),
  rider_location extensions.geography(Point, 4326),
  rider_location_at timestamptz,
  status text not null default 'open' check (status in ('open', 'reviewed')),
  review_note text check (review_note is null or char_length(review_note) <= 500),
  reviewed_by uuid references public.profiles (id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint job_pin_reports_one_per_pin unique (job_kind, job_id, pin),
  constraint job_pin_reports_review_complete
    check ((status = 'open') = (reviewed_at is null) and (status = 'open') = (reviewed_by is null))
);

-- Ops queue (open, oldest first) and the per-customer count behind the flag.
create index job_pin_reports_open_idx on public.job_pin_reports (created_at) where status = 'open';
create index job_pin_reports_customer_idx on public.job_pin_reports (customer_id);

alter table public.job_pin_reports enable row level security;

-- Riders see their own reports (to show "Reported"). Customers don't see them (ADR-031: ops only).
create policy job_pin_reports_select_rider
  on public.job_pin_reports
  for select
  to authenticated
  using (rider_id = (select auth.uid()));

-- Writes only through the RPCs below (ADR-016).
revoke all on table public.job_pin_reports from public, anon, authenticated;
-- Riders read only what they reported, not ops' review note or reviewer.
grant select (id, job_kind, job_id, pin, rider_id, note, status, created_at) on table public.job_pin_reports to authenticated;
revoke insert, update, delete, truncate on table public.job_pin_reports from service_role;
grant select on table public.job_pin_reports to service_role;

-- ---------------------------------------------------------------------------
-- RPC: rider reports a wrong pin (any active step). The fee doesn't change.
-- ---------------------------------------------------------------------------
create or replace function public.rider_report_wrong_pin(
  p_errand_id uuid,
  p_pin text,
  p_note text default null
)
returns public.job_pin_reports
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
  v_row public.errands;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_report public.job_pin_reports;
  v_location extensions.geography;
  v_location_at timestamptz;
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

  if v_row.status not in ('confirmed', 'purchasing', 'picking_up', 'in_transit') then
    raise exception 'This errand has already ended, so the pin can''t be reported.';
  end if;

  if p_pin is null or p_pin not in ('pickup', 'dropoff') then
    raise exception 'Choose which pin was wrong.' using errcode = '22023';
  end if;

  if p_pin = 'pickup' and v_row.pickup_location is null then
    raise exception 'This errand has no store pin. Report the drop-off pin instead.' using errcode = '22023';
  end if;

  if v_note is not null and char_length(v_note) > 300 then
    raise exception 'Keep the note under 300 characters.' using errcode = '22023';
  end if;

  select pr.last_location, pr.last_location_at
  into v_location, v_location_at
  from public.rider_presence as pr
  where pr.rider_id = v_rider_id;

  insert into public.job_pin_reports (
    job_kind, job_id, pin, rider_id, customer_id, job_status, note, rider_location, rider_location_at
  )
  values (
    'errand', p_errand_id, p_pin, v_rider_id, v_row.customer_id, v_row.status, v_note, v_location, v_location_at
  )
  on conflict (job_kind, job_id, pin) do nothing
  returning * into v_report;

  if v_report.id is null then
    raise exception 'You already reported this pin. Norte will look into it.';
  end if;

  return v_report;
end;
$$;

revoke all on function public.rider_report_wrong_pin(uuid, text, text) from public, anon;
grant execute on function public.rider_report_wrong_pin(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- RPC: ops marks a report reviewed (web-admin, service role)
-- ---------------------------------------------------------------------------
create or replace function public.admin_review_pin_report(
  p_admin_id uuid,
  p_report_id uuid,
  p_note text default null
)
returns public.job_pin_reports
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_report public.job_pin_reports;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not exists (
    select 1 from public.profiles as p where p.id = p_admin_id and p.role = 'admin'
  ) then
    raise exception 'admin required' using errcode = '42501';
  end if;

  if v_note is not null and char_length(v_note) > 500 then
    raise exception 'Keep the note under 500 characters.' using errcode = '22023';
  end if;

  select * into v_report from public.job_pin_reports where id = p_report_id for update;
  if not found then
    raise exception 'report not found';
  end if;

  if p_admin_id in (v_report.rider_id, v_report.customer_id) then
    raise exception 'You cannot review an errand you are part of.' using errcode = '42501';
  end if;

  if v_report.status <> 'open' then
    raise exception 'This report is already reviewed. Refresh the page to see the latest.';
  end if;

  update public.job_pin_reports
  set status = 'reviewed', review_note = v_note, reviewed_by = p_admin_id, reviewed_at = now()
  where id = p_report_id
  returning * into v_report;

  return v_report;
end;
$$;

revoke all on function public.admin_review_pin_report(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.admin_review_pin_report(uuid, uuid, text) to service_role;
