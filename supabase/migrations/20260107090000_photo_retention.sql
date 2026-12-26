-- F7.7 — order photos are removed 90 days after the errand ends (decided with Rendyll 2026-12-25).
--
-- Order photos: receipts (errand-receipts), proof of pickup / delivery and Padeliver seller proofs (job-proofs),
-- the customer's item photos (errand-item-photos) and chat photos (errand-chat). Nothing removed them before.
-- The errand row, amounts, chat text, ratings and ledger stay; only the image files go. KYC images are not touched
-- here: they follow their own rule (12 months after deactivation, ADR-018), still to build.
--
-- Storage refuses deletes from SQL (storage.protect_delete), so files are removed through the Storage API by the
-- purge-photos Edge Function:
--   pg_cron 'photo-purge' (03:17 Manila daily) → photo_purge_dispatch() → POST purge-photos with the
--   photo_purge_settings secret → photo_purge_candidates(500) → DELETE /storage/v1/object/{bucket}, repeated.
-- Off until ops saves the function address and a secret in photo_purge_settings (README → Photo retention).
--
-- photo_purge_candidates(p_limit) — service role only. A file is listed when it is in one of the four buckets, was
-- uploaded more than 90 days ago, and is not used by an errand that is still held:
--   held = not delivered or cancelled (drafts and stuck errands included: kept, on the safe side), or ended less
--   than 90 days ago (status_changed_at), or has an open to-settle case, handoff review, chat report or wrong-pin
--   report (ops may still need the photos as evidence; rls-reviewer 2026-12-25).
--   For receipts, proofs and chat photos every file in a held errand's folder stays, not only the one a row names,
--   so a retaken proof stays while a dispute is open.
-- Files no errand uses (an upload the app left behind) are listed once they are 90 days old too. A file that is
-- already gone is simply not listed again; removing a path twice is harmless, so a retried run is safe.
-- Errands that had already finished when 20251221090000 added status_changed_at carry that migration's time, so
-- their photos go 90 days after it ran, never earlier than intended.
-- The 90 days are mirrored in PHASE1_BOGO.orderPhotoRetentionDays (packages/shared test reads this file).
--
-- Tests: supabase/tests/photo_retention.test.sql; supabase/functions/purge-photos/purge.test.ts.

-- ---------------------------------------------------------------------------
-- 1. Where the function lives and the secret cron sends it (like xendit_settings)
-- ---------------------------------------------------------------------------
create table if not exists public.photo_purge_settings (
  id boolean primary key default true check (id),
  function_url text check (function_url is null or function_url ~ '^https?://'),
  auth_secret text check (auth_secret is null or char_length(auth_secret) >= 16),
  updated_at timestamptz not null default now()
);
alter table public.photo_purge_settings enable row level security;
revoke all on table public.photo_purge_settings from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. What to remove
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
  ),
  -- Receipts, proofs and chat photos live under the errand's id ({errand_id}/…, checked by the RPCs that record
  -- them). Every file in a held errand's folder stays, so a retaken proof or a photo whose send failed is kept
  -- while ops may still compare it. Item photos live under the customer's id and are matched by their row.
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
  )
  select o.bucket_id::text, o.name::text
  from storage.objects as o
  where o.bucket_id in ('errand-receipts', 'job-proofs', 'errand-item-photos', 'errand-chat')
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

-- ---------------------------------------------------------------------------
-- 3. Daily run
-- ---------------------------------------------------------------------------
create or replace function public.photo_purge_dispatch()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  select s.function_url, s.auth_secret into v_url, v_secret from public.photo_purge_settings as s where s.id;
  if v_url is null or v_secret is null then
    return;
  end if;
  -- pg_net sends after the transaction commits; the function answers on its own time (cron ignores the answer).
  perform net.http_post(
    url := v_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_secret),
    timeout_milliseconds := 10000
  );
end;
$$;

revoke all on function public.photo_purge_dispatch() from public, anon, authenticated, service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'photo-purge';
    -- 19:17 UTC = 03:17 Manila, away from the other nightly jobs.
    perform cron.schedule('photo-purge', '17 19 * * *', $job$select public.photo_purge_dispatch();$job$);
  else
    raise notice 'pg_cron not enabled — order photos are not purged';
  end if;
end;
$$;
