-- F1.16 — KYC retention: a rider's KYC is removed 12 months after they are deactivated (PHASE1_LOCKED, ADR-055).
--
-- Decided with Rendyll 2026-12-25:
--   deactivated = the account was deleted (profiles.deleted_at, F1.15), or the rider has been suspended or rejected
--   with no KYC change for 12 months (their latest rider_kyc_events row, else rider_profiles.updated_at).
--   Approved, pending and resubmit riders keep everything, however old.
--   Removed: every file in the rider's kyc-documents folder ({rider_id}/…, old re-uploads included) and the typed
--   details: rider_kyc_documents, rider_identities (name, birthdate, ID number) and rider_vehicle_details (plate,
--   OR/CR, licence number and expiry) rows.
--   Kept: rider_unique_claims (ADR-018: the same ID or plate can't open a new rider account unless ops releases it;
--   the claim holds the normalised number), rider_kyc_events (the audit trail), the rider_profiles row.
-- 12 months is PHASE1_BOGO.kycRetentionMonthsAfterDeactivation (packages/shared test reads this file).
--
-- Storage refuses deletes from SQL, so the purge-photos Edge Function does it, as for order photos (F7.7):
--   pg_cron 'kyc-purge' (03:47 Manila daily) → kyc_purge_dispatch() → POST purge-photos {"job":"kyc"} with the
--   photo_purge_settings secret → kyc_purge_candidates(50) → per rider: kyc_purge_begin(rider) re-checks under a lock,
--   freezes the rider's KYC (kyc_purge_started_at) and returns the files in their folder now → DELETE
--   /storage/v1/object/kyc-documents → kyc_purge_finish(rider), which refuses while a file is still in the folder.
--   While frozen (at most 15 minutes) nobody can change the rider's status or save KYC rows, so a rider re-uploading or
--   ops reinstating them mid-run can't end up with rows pointing at deleted files. The kyc-upload file lands, its row
--   is refused, and the stray file is removed by the next night's run.
--
-- After a purge a rider can't be approved again until they resubmit (admin approval runs rider_assert_kyc_complete,
-- which needs the rows); rider_profiles.kyc_purged_at says why their KYC is empty. Their display name, copied from the
-- verified identity (rider_sync_display_name), becomes 'Rider' (a deleted account keeps 'Deleted account'). A rider who resubmits and is later
-- deactivated again is purged again 12 months after that.
--
-- Tests: supabase/tests/kyc_retention.test.sql; supabase/functions/purge-photos/kyc.test.ts.

-- ---------------------------------------------------------------------------
-- 1. When a rider's KYC was removed, and the audit event for it
-- ---------------------------------------------------------------------------
alter table public.rider_profiles
  add column if not exists kyc_purged_at timestamptz,
  add column if not exists kyc_purge_started_at timestamptz;

comment on column public.rider_profiles.kyc_purged_at is
  'When the rider''s KYC files and details were removed after the retention period (F1.16). Null = never.';
comment on column public.rider_profiles.kyc_purge_started_at is
  'Set by kyc_purge_begin while the purge removes the rider''s files; freezes their KYC for 15 minutes or until finished.';

alter table public.rider_kyc_events
  drop constraint rider_kyc_events_event_check;
alter table public.rider_kyc_events
  add constraint rider_kyc_events_event_check
  check (event in (
    'submitted', 'document_approved', 'document_rejected', 'approved', 'rejected',
    'reopened', 'suspended', 'reinstated', 'claims_released', 'sent_back', 'kyc_purged'
  ));

-- True while a purge is removing this rider's files (begun, not finished, under 15 minutes old).
create or replace function public.kyc_purge_in_progress(p_rider_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.rider_profiles as rp
    where rp.profile_id = p_rider_id
      and rp.kyc_purge_started_at > now() - interval '15 minutes'
  );
$$;

-- No status change (approve, reinstate, reopen, the rider's own edits going back to draft) during a purge.
create or replace function public.rider_profiles_guard_kyc_purge()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.kyc_purge_started_at > now() - interval '15 minutes' then
    raise exception 'This rider''s KYC documents are being removed. Try again in a few minutes.'
      using errcode = '55006';
  end if;
  return new;
end;
$$;

create trigger rider_profiles_guard_kyc_purge
  before update of kyc_status on public.rider_profiles
  for each row
  when (new.kyc_status is distinct from old.kyc_status)
  execute function public.rider_profiles_guard_kyc_purge();

-- No KYC row saved during a purge (kyc_record_upload, rider_save_identity, rider_save_vehicle).
create or replace function public.rider_kyc_guard_purge()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.kyc_purge_in_progress(new.rider_id) then
    raise exception 'This rider''s KYC documents are being removed. Try again in a few minutes.'
      using errcode = '55006';
  end if;
  return new;
end;
$$;

create trigger rider_kyc_documents_guard_purge
  before insert or update on public.rider_kyc_documents
  for each row execute function public.rider_kyc_guard_purge();
create trigger rider_identities_guard_purge
  before insert or update on public.rider_identities
  for each row execute function public.rider_kyc_guard_purge();
create trigger rider_vehicle_details_guard_purge
  before insert or update on public.rider_vehicle_details
  for each row execute function public.rider_kyc_guard_purge();

-- ---------------------------------------------------------------------------
-- 2. Who is due
-- ---------------------------------------------------------------------------
-- True when the rider's KYC may be removed now. Shared by the listing and the final re-check.
create or replace function public.kyc_purge_due(p_rider_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.rider_profiles as rp
    join public.profiles as p on p.id = rp.profile_id
    where rp.profile_id = p_rider_id
      and (
        p.deleted_at < now() - interval '12 months'
        or (
          rp.kyc_status in ('suspended', 'rejected')
          and coalesce(
            (select max(ev.created_at) from public.rider_kyc_events as ev where ev.rider_id = rp.profile_id),
            rp.updated_at
          ) < now() - interval '12 months'
        )
      )
  );
$$;

-- Riders due with KYC still on file. Service role (purge-photos) only; the files come from kyc_purge_begin.
create or replace function public.kyc_purge_candidates(p_limit integer default 50)
returns table (rider_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select rp.profile_id
  from public.rider_profiles as rp
  join public.profiles as p on p.id = rp.profile_id
  where (rp.kyc_status in ('suspended', 'rejected') or p.deleted_at is not null)
    and public.kyc_purge_due(rp.profile_id)
    and not public.kyc_purge_in_progress(rp.profile_id)
    and (
      exists (select 1 from public.rider_kyc_documents as d where d.rider_id = rp.profile_id)
      or exists (select 1 from public.rider_identities as i where i.rider_id = rp.profile_id)
      or exists (select 1 from public.rider_vehicle_details as v where v.rider_id = rp.profile_id)
      or exists (select 1 from storage.objects as o
                 where o.bucket_id = 'kyc-documents' and o.name like rp.profile_id::text || '/%')
    )
  order by rp.kyc_purge_started_at nulls first, rp.profile_id
  limit greatest(1, least(coalesce(p_limit, 50), 200));
$$;

-- Starts one rider: re-checks under the row lock, freezes their KYC and returns every file in their folder now.
-- Null when the rider is no longer due (the function then deletes nothing).
create or replace function public.kyc_purge_begin(p_rider_id uuid)
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_rider_id is null then
    return null;
  end if;
  perform 1 from public.rider_profiles where profile_id = p_rider_id for update;
  if not found or not public.kyc_purge_due(p_rider_id) then
    return null;
  end if;
  update public.rider_profiles set kyc_purge_started_at = now() where profile_id = p_rider_id;
  return coalesce(
    (select array_agg(o.name::text order by o.name)
     from storage.objects as o
     where o.bucket_id = 'kyc-documents' and o.name like p_rider_id::text || '/%'),
    '{}'::text[]
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Finishing one rider, after the Edge Function removed their files
-- ---------------------------------------------------------------------------
-- 'purged' | 'not_due' (status changed since listing, or unknown rider) | 'files_left' (a file is still in the folder:
-- an upload came in, or a delete failed; tried again next night). Safe to call twice.
create or replace function public.kyc_purge_finish(p_rider_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_rider_id is null then
    return 'not_due';
  end if;
  -- Serialises with admin status changes and the rider's own KYC saves on this row.
  perform 1 from public.rider_profiles where profile_id = p_rider_id for update;
  if not found or not public.kyc_purge_due(p_rider_id) then
    return 'not_due';
  end if;
  if exists (select 1 from storage.objects as o
             where o.bucket_id = 'kyc-documents' and o.name like p_rider_id::text || '/%') then
    return 'files_left';
  end if;
  -- Already purged and nothing new since: a repeated call does nothing.
  if exists (select 1 from public.rider_profiles where profile_id = p_rider_id and kyc_purged_at is not null)
     and not exists (select 1 from public.rider_kyc_documents where rider_id = p_rider_id)
     and not exists (select 1 from public.rider_identities where rider_id = p_rider_id)
     and not exists (select 1 from public.rider_vehicle_details where rider_id = p_rider_id) then
    update public.rider_profiles set kyc_purge_started_at = null where profile_id = p_rider_id;
    return 'not_due';
  end if;

  delete from public.rider_kyc_documents where rider_id = p_rider_id;
  delete from public.rider_identities where rider_id = p_rider_id;
  delete from public.rider_vehicle_details where rider_id = p_rider_id;

  update public.rider_profiles set kyc_purged_at = now(), kyc_purge_started_at = null where profile_id = p_rider_id;
  -- The name came from the verified identity; a deleted account already reads 'Deleted account'.
  update public.profiles set display_name = 'Rider' where id = p_rider_id and deleted_at is null;
  perform public.log_rider_kyc_event(p_rider_id, null, 'kyc_purged', null,
    'KYC files and details removed after the 12-month retention period.');
  return 'purged';
end;
$$;

revoke all on function public.kyc_purge_due(uuid) from public, anon, authenticated, service_role;
revoke all on function public.kyc_purge_in_progress(uuid) from public, anon, authenticated, service_role;
revoke all on function public.rider_profiles_guard_kyc_purge() from public, anon, authenticated, service_role;
revoke all on function public.rider_kyc_guard_purge() from public, anon, authenticated, service_role;
revoke all on function public.kyc_purge_begin(uuid) from public, anon, authenticated;
grant execute on function public.kyc_purge_begin(uuid) to service_role;
revoke all on function public.kyc_purge_candidates(integer) from public, anon, authenticated;
grant execute on function public.kyc_purge_candidates(integer) to service_role;
revoke all on function public.kyc_purge_finish(uuid) from public, anon, authenticated;
grant execute on function public.kyc_purge_finish(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 4. Daily run (same function and secret as the order-photo purge)
-- ---------------------------------------------------------------------------
create or replace function public.kyc_purge_dispatch()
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
  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('job', 'kyc'),
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_secret),
    timeout_milliseconds := 10000
  );
end;
$$;

revoke all on function public.kyc_purge_dispatch() from public, anon, authenticated, service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'kyc-purge';
    -- 19:47 UTC = 03:47 Manila, half an hour after photo-purge.
    perform cron.schedule('kyc-purge', '47 19 * * *', $job$select public.kyc_purge_dispatch();$job$);
  else
    raise notice 'pg_cron not enabled — KYC is not purged';
  end if;
end;
$$;
