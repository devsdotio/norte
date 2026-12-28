-- F7.4 — post-delivery problem reports (disputes; decided with Rendyll 2026-12-28).
--
-- A customer reports a problem with an errand they received: something missing, the wrong item, damaged or
-- spoiled, paid too much, or something else. Ops looks at the receipt, the drop-off photo, the locked quote and the
-- chat, contacts both sides, and closes the report with what happened.
--
-- Decisions (2026-12-28):
--   - The errand stays 'delivered'. A report is a case row next to it, so finance, rider earnings, the customer's
--     track record, vouchers and the stuck-job sweep (which all read status = 'delivered' or treat 'disputed' as an
--     open job) are untouched. 'disputed' stays unused.
--   - Only the errand's customer reports, within 48 hours of delivery (errand_settlements.created_at;
--     PHASE1_BOGO.problemReportWindowHours, packages/shared problem-reports.ts), once per errand.
--   - The rider isn't shown the report in the app; ops contacts them.
--   - No money moves: Norte holds none of the customer's money (they paid the rider at the door). "The rider
--     refunded the customer" is recorded with its amount, as what happened.
--
--   errand_problem_reports          one per errand. Written only by the two RPCs below; the customer reads their own
--                                   (RLS), ops reads with service_role.
--   bucket errand-problem-photos    private, path {customer_id}/{file}: the app uploads before the report exists.
--                                   The customer writes only to their own folder (at most 10 not yet in a report) and
--                                   reads and deletes (until reported) their own files. Ops reads with service_role.
--                                   As for item photos, uploads sent at the same moment can pass the cap of 10 (no
--                                   lock in the count); files are ≤10 MB and leftovers go after 90 days.
--   customer_report_problem         the customer files the report with 0–3 of their uploaded photos. A retry with the
--                                   same input returns the same row.
--   admin_resolve_problem_report    ops closes it: outcome, amount for a refund, whether the rider was at fault, and a
--                                   reason (10–500 characters). Pushes 'problem_resolved' to the customer.
--   push kind 'problem_resolved'    (must match packages/shared/src/domain/push.ts and send-push MESSAGES).
--   photo_purge_candidates          an open report holds the errand's photos, and report photos are order photos
--                                   removed 90 days after the errand ends (F7.7; purge-photos BUCKETS lists the bucket).
--
-- Grants: supabase/tests/permission_matrix.test.sql. Tests: supabase/tests/problem_reports.test.sql.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. Table
-- ---------------------------------------------------------------------------

create table if not exists public.errand_problem_reports (
  id uuid primary key default gen_random_uuid(),
  errand_id uuid not null unique references public.errands (id) on delete cascade,
  customer_id uuid not null references public.profiles (id) on delete restrict,
  rider_id uuid not null references public.profiles (id) on delete restrict,
  kind text not null check (kind in ('missing_item', 'wrong_item', 'damaged', 'overcharged', 'other')),
  note text not null check (char_length(note) between 5 and 500),
  -- Overcharged only: how much the customer says they paid too much.
  claimed_centavos bigint check (claimed_centavos > 0 and claimed_centavos <= 10000000),
  photo_paths text[] not null default '{}' check (cardinality(photo_paths) <= 3),
  status text not null default 'open' check (status in ('open', 'resolved')),
  outcome text check (outcome in ('rider_refunded', 'rider_fixed', 'no_fault_found', 'customer_mistake')),
  refunded_centavos bigint check (refunded_centavos > 0 and refunded_centavos <= 10000000),
  rider_at_fault boolean,
  resolution_note text check (resolution_note is null or char_length(resolution_note) between 10 and 500),
  resolved_by uuid references public.profiles (id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  constraint errand_problem_reports_claim_kind check ((kind = 'overcharged') = (claimed_centavos is not null)),
  constraint errand_problem_reports_resolved_shape check (
    (status = 'open' and outcome is null and refunded_centavos is null and rider_at_fault is null
     and resolution_note is null and resolved_by is null and resolved_at is null)
    or (status = 'resolved' and outcome is not null and rider_at_fault is not null and resolution_note is not null
        and resolved_at is not null
        and (outcome = 'rider_refunded') = (refunded_centavos is not null)
        and (not rider_at_fault or outcome in ('rider_refunded', 'rider_fixed')))
  )
);

comment on table public.errand_problem_reports is
  'F7.4: a customer''s problem report on a delivered errand (48 h). Written only by customer_report_problem and admin_resolve_problem_report; the errand stays delivered; no money moves.';

-- The admin queue: open reports, oldest first.
create index if not exists errand_problem_reports_open_idx
  on public.errand_problem_reports (created_at)
  where status = 'open';
-- A customer's own reports (RLS + the app's lookup by errand go through errand_id, already unique).
create index if not exists errand_problem_reports_customer_idx
  on public.errand_problem_reports (customer_id);

alter table public.errand_problem_reports enable row level security;

drop policy if exists errand_problem_reports_select_own on public.errand_problem_reports;
create policy errand_problem_reports_select_own
  on public.errand_problem_reports
  for select
  to authenticated
  using (customer_id = (select auth.uid()));

revoke all on table public.errand_problem_reports from public, anon, authenticated, service_role;
grant select on table public.errand_problem_reports to authenticated;
grant select on table public.errand_problem_reports to service_role;

-- A deleted account files nothing (20260106090000).
drop trigger if exists errand_problem_reports_refuse_deleted on public.errand_problem_reports;
create trigger errand_problem_reports_refuse_deleted
  before insert on public.errand_problem_reports
  for each row
  execute function public.refuse_deleted_profile('customer_id');

-- ---------------------------------------------------------------------------
-- 2. Bucket and Storage policies
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('errand-problem-photos', 'errand-problem-photos', false, 10485760, array['image/jpeg', 'image/jpg', 'image/png', 'image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- How many of the caller's uploads aren't in a report yet. Definer, because a storage.objects policy can't query
-- storage.objects itself; it only ever counts the caller's own files.
create or replace function public.problem_photo_uploads_pending()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
  from storage.objects as o
  where o.bucket_id = 'errand-problem-photos'
    and o.owner_id = (select auth.uid())::text
    -- Only the caller's own reports can hold the caller's paths (customer index; rls-reviewer 2026-12-28).
    and not exists (select 1 from public.errand_problem_reports as r
                    where r.customer_id = (select auth.uid()) and o.name = any (r.photo_paths))
$$;

comment on function public.problem_photo_uploads_pending() is
  'F7.4: the caller''s uploads in errand-problem-photos not in a report yet (the upload policy allows 10).';

revoke all on function public.problem_photo_uploads_pending() from public, anon;
grant execute on function public.problem_photo_uploads_pending() to authenticated;

drop policy if exists errand_problem_photos_storage_insert_own on storage.objects;
create policy errand_problem_photos_storage_insert_own
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'errand-problem-photos'
    and (storage.foldername (name))[1] = (select auth.uid())::text
    and owner_id = (select auth.uid())::text
    and (select public.problem_photo_uploads_pending()) < 10
  );

-- Only the uploader (the customer); ops reads with service_role. Riders don't see reports in v1.
drop policy if exists errand_problem_photos_storage_select_own on storage.objects;
create policy errand_problem_photos_storage_select_own
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'errand-problem-photos'
    and owner_id = (select auth.uid())::text
  );

-- The customer removes a photo until it is in a report; then it stays as evidence.
drop policy if exists errand_problem_photos_storage_delete_unreported on storage.objects;
create policy errand_problem_photos_storage_delete_unreported
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'errand-problem-photos'
    and owner_id = (select auth.uid())::text
    and not exists (select 1 from public.errand_problem_reports as r
                    where r.customer_id = (select auth.uid()) and storage.objects.name = any (r.photo_paths))
  );

-- ---------------------------------------------------------------------------
-- 3. The customer reports
-- ---------------------------------------------------------------------------

create or replace function public.customer_report_problem(
  p_errand_id uuid,
  p_kind text,
  p_note text,
  p_claimed_centavos bigint default null,
  p_photo_paths text[] default '{}'
)
returns public.errand_problem_reports
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_errand public.errands;
  v_delivered_at timestamptz;
  v_note text := btrim(coalesce(p_note, ''));
  v_paths text[] := coalesce(p_photo_paths, '{}');
  v_count int := coalesce(cardinality(coalesce(p_photo_paths, '{}')), 0);
  v_existing public.errand_problem_reports;
  v_row public.errand_problem_reports;
  v_path text;
  v_mime text;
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

  -- A retry with the same report (the app lost the answer) returns it; anything else is a second report.
  select * into v_existing from public.errand_problem_reports as r where r.errand_id = p_errand_id;
  if found then
    if v_existing.kind = p_kind and v_existing.note = v_note
       and v_existing.claimed_centavos is not distinct from p_claimed_centavos
       and v_existing.photo_paths = v_paths then
      return v_existing;
    end if;
    raise exception 'You already reported a problem with this errand.' using errcode = 'P0001';
  end if;

  if v_errand.status <> 'delivered' or v_errand.rider_id is null then
    raise exception 'You can report a problem once your errand is delivered.' using errcode = 'P0001';
  end if;
  select s.created_at into v_delivered_at from public.errand_settlements as s where s.errand_id = p_errand_id;
  -- 48 hours: PHASE1_BOGO.problemReportWindowHours (problem-reports.test.ts reads this file).
  if v_delivered_at is null or now() > v_delivered_at + interval '48 hours' then
    raise exception 'It''s too late to report a problem with this errand. Please contact Norte.' using errcode = 'P0001';
  end if;

  if p_kind is null or p_kind not in ('missing_item', 'wrong_item', 'damaged', 'overcharged', 'other') then
    raise exception 'Choose what went wrong.' using errcode = '22023';
  end if;
  if char_length(v_note) < 5 then
    raise exception 'Tell us a little about what happened.' using errcode = '22023';
  end if;
  if char_length(v_note) > 500 then
    raise exception 'Keep it under 500 characters.' using errcode = '22023';
  end if;
  if p_kind = 'overcharged' then
    if p_claimed_centavos is null or p_claimed_centavos <= 0 or p_claimed_centavos > 10000000 then
      raise exception 'Enter how much too much you paid.' using errcode = '22023';
    end if;
  elsif p_claimed_centavos is not null then
    raise exception 'Only an overcharge has an amount.' using errcode = '22023';
  end if;

  if v_count > 3 then
    raise exception 'Add up to 3 photos.' using errcode = '22023';
  end if;
  if (select count(distinct x) from unnest(v_paths) as x) <> v_count then
    raise exception 'The same photo was added twice.' using errcode = '22023';
  end if;
  foreach v_path in array v_paths loop
    if v_path is null or split_part(v_path, '/', 1) <> v_uid::text then
      raise exception 'photo path must live under your own folder' using errcode = '22023';
    end if;
    select o.metadata ->> 'mimetype' into v_mime
    from storage.objects as o
    where o.bucket_id = 'errand-problem-photos' and o.name = v_path and o.owner_id = v_uid::text;
    if not found then
      raise exception 'A photo didn''t upload. Please add it again.';
    end if;
    if coalesce(v_mime, '') not in ('image/jpeg', 'image/jpg', 'image/png', 'image/webp') then
      raise exception 'That photo type isn''t supported. Please use a JPG or PNG.';
    end if;
    if exists (select 1 from public.errand_problem_reports as r where r.customer_id = v_uid and v_path = any (r.photo_paths)) then
      raise exception 'That photo is already in another report. Please add it again.' using errcode = 'P0001';
    end if;
  end loop;

  insert into public.errand_problem_reports (errand_id, customer_id, rider_id, kind, note, claimed_centavos, photo_paths)
  values (p_errand_id, v_uid, v_errand.rider_id, p_kind, v_note, p_claimed_centavos, v_paths)
  returning * into v_row;

  return v_row;
end;
$$;

comment on function public.customer_report_problem(uuid, text, text, bigint, text[]) is
  'F7.4: the customer reports a problem with their delivered errand within 48 hours, once, with 0–3 of their uploaded photos. A retry with the same input returns the same row.';

revoke all on function public.customer_report_problem(uuid, text, text, bigint, text[]) from public, anon;
grant execute on function public.customer_report_problem(uuid, text, text, bigint, text[]) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Ops closes it
-- ---------------------------------------------------------------------------

create or replace function public.admin_resolve_problem_report(
  p_admin_id uuid,
  p_report_id uuid,
  p_outcome text,
  p_refunded_centavos bigint,
  p_rider_at_fault boolean,
  p_note text
)
returns public.errand_problem_reports
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_report public.errand_problem_reports;
  v_note text := btrim(coalesce(p_note, ''));
begin
  perform public.assert_admin_actor(p_admin_id);

  if p_outcome is null or p_outcome not in ('rider_refunded', 'rider_fixed', 'no_fault_found', 'customer_mistake') then
    raise exception 'Choose what happened.' using errcode = '22023';
  end if;
  if p_outcome = 'rider_refunded' then
    if p_refunded_centavos is null or p_refunded_centavos <= 0 or p_refunded_centavos > 10000000 then
      raise exception 'Enter how much the rider paid back.' using errcode = '22023';
    end if;
  elsif p_refunded_centavos is not null then
    raise exception 'Only a refund has an amount.' using errcode = '22023';
  end if;
  if p_rider_at_fault is null then
    raise exception 'Say whether the rider was at fault.' using errcode = '22023';
  end if;
  if p_rider_at_fault and p_outcome not in ('rider_refunded', 'rider_fixed') then
    raise exception 'A rider at fault means they refunded or brought the right item.' using errcode = '22023';
  end if;
  if char_length(v_note) < 10 then
    raise exception 'Give a reason of at least 10 characters.' using errcode = '22023';
  end if;
  if char_length(v_note) > 500 then
    raise exception 'Keep the reason under 500 characters.' using errcode = '22023';
  end if;

  select * into v_report from public.errand_problem_reports as r where r.id = p_report_id for update;
  if not found then
    raise exception 'report not found';
  end if;
  if p_admin_id in (v_report.rider_id, v_report.customer_id) then
    raise exception 'You cannot review an errand you are part of.' using errcode = '42501';
  end if;
  if v_report.status <> 'open' then
    raise exception 'This report is already closed. Refresh the page to see the latest.';
  end if;

  update public.errand_problem_reports
  set status = 'resolved',
      outcome = p_outcome,
      refunded_centavos = p_refunded_centavos,
      rider_at_fault = p_rider_at_fault,
      resolution_note = v_note,
      resolved_by = p_admin_id,
      resolved_at = now()
  where id = p_report_id and status = 'open'
  returning * into v_report;

  perform public.push_enqueue(
    v_report.customer_id,
    'problem_resolved',
    jsonb_build_object('errandId', v_report.errand_id)
  );

  return v_report;
end;
$$;

comment on function public.admin_resolve_problem_report(uuid, uuid, text, bigint, boolean, text) is
  'F7.4: ops closes a problem report with what happened (refund amount only for a refund), rider fault and a reason; pushes problem_resolved to the customer. No money moves.';

revoke all on function public.admin_resolve_problem_report(uuid, uuid, text, bigint, boolean, text) from public, anon, authenticated;
grant execute on function public.admin_resolve_problem_report(uuid, uuid, text, bigint, boolean, text) to service_role;

-- ---------------------------------------------------------------------------
-- 5. Push kind 'problem_resolved' (must match packages/shared/src/domain/push.ts)
-- ---------------------------------------------------------------------------

alter table public.push_outbox drop constraint push_outbox_kind_check;
alter table public.push_outbox add constraint push_outbox_kind_check check (kind in (
  'job_picked', 'job_cancelled', 'topup_approved', 'topup_rejected',
  'kyc_approved', 'kyc_resubmit', 'kyc_rejected', 'budget_answer',
  'rider_accepted', 'rider_unavailable', 'shopping', 'picking_up', 'on_the_way', 'delivered', 'errand_cancelled',
  'budget_request',
  'message',
  'rider_arrived',
  'job_offer',
  'problem_resolved'
));

-- ---------------------------------------------------------------------------
-- 6. Photo retention (F7.7): an open report holds the errand's photos; report photos are order photos too
-- ---------------------------------------------------------------------------

create or replace function public.photo_purge_candidates(p_limit integer default 500)
returns table (bucket text, path text)
language sql
stable
security definer
set search_path = ''
as $$
  with held as (
    select e.id
    from public.errands as e
    where e.status not in ('delivered', 'cancelled')
       or e.status_changed_at >= now() - interval '90 days'
       or exists (select 1 from public.errand_cancel_cases as c where c.errand_id = e.id and c.status = 'open')
       or exists (select 1 from public.errand_handoff_reviews as h where h.errand_id = e.id and h.status = 'open')
       or exists (select 1 from public.errand_message_reports as r where r.errand_id = e.id and r.status = 'open')
       or exists (select 1 from public.job_pin_reports as p
                  where p.job_kind = 'errand' and p.job_id = e.id and p.status = 'open')
       or exists (select 1 from public.errand_problem_reports as q where q.errand_id = e.id and q.status = 'open')
  ),
  -- Receipts, proofs and chat photos live under the errand's id ({errand_id}/…, checked by the RPCs that record
  -- them). Every file in a held errand's folder stays, so a retaken proof or a photo whose send failed is kept
  -- while ops may still compare it. Item and problem photos live under the customer's id and are matched by their row.
  held_folders as materialized (
    select held.id::text as folder from held
  ),
  held_paths as materialized (
    select 'errand-receipts'::text as bucket, r.storage_path as path
    from public.errand_receipts as r join held on held.id = r.errand_id
    union all
    select 'job-proofs', p.storage_path
    from public.job_proofs as p join held on held.id = p.job_id
    where p.job_kind = 'errand'
    union all
    select 'job-proofs', s.storage_path
    from public.errand_seller_proofs as s join held on held.id = s.errand_id
    where s.storage_path is not null
    union all
    select 'errand-item-photos', i.path
    from public.errand_item_photos as i join held on held.id = i.errand_id
    union all
    select 'errand-chat', m.photo_path
    from public.errand_messages as m join held on held.id = m.errand_id
    where m.photo_path is not null
    union all
    select 'errand-problem-photos', x.path
    from public.errand_problem_reports as q
    join held on held.id = q.errand_id
    cross join lateral unnest(q.photo_paths) as x (path)
  )
  select o.bucket_id::text, o.name::text
  from storage.objects as o
  where o.bucket_id in ('errand-receipts', 'job-proofs', 'errand-item-photos', 'errand-chat', 'errand-problem-photos')
    and o.created_at < now() - interval '90 days'
    and o.name is not null
    and not exists (select 1 from held_paths as h where h.bucket = o.bucket_id and h.path = o.name)
    and not (
      o.bucket_id in ('errand-receipts', 'job-proofs', 'errand-chat')
      and exists (select 1 from held_folders as f where f.folder = split_part(o.name, '/', 1))
    )
  order by o.created_at, o.id
  limit greatest(1, least(coalesce(p_limit, 500), 1000));
$$;

revoke all on function public.photo_purge_candidates(integer) from public, anon, authenticated;
grant execute on function public.photo_purge_candidates(integer) to service_role;
