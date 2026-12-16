-- F2.3 / F5.2 / F7.4 — jobs and riders that stop moving are handled by the server (decided 2026-12-16).
--
-- Before this, only the 5-minute confirm window expired (expire_stale_rider_confirms). A rider who accepted and went
-- quiet held the errand, the customer's float and their own credit hold for good; a request nobody picked stayed open
-- forever; a rider who closed Norte stayed "online".
--
--   errands.status_changed_at   when the errand last changed status (trigger). The sweeps measure from it, so a job
--                               given back or re-picked starts its clock again.
--   expire_stale_jobs()         internal, run every minute by pg_cron ('expire-stale-jobs'):
--     1. accepted, not started  confirmed / picking_up for 30 min (PHASE1_BOGO.acceptedJobTimeoutMinutes): given back
--                               as rider_release_errand does (float and credit hold back, the errand waits for a rider,
--                               that rider can't be picked for it again), reason 'timeout'. The rider gets a push.
--     2. never picked           awaiting_rider for 2 h (unpickedErrandTimeoutMinutes): cancelled. Nothing is held.
--     3. stale online           online, no active job, no location and no presence change for 30 min
--                               (riderStaleOfflineMinutes): switched offline. One tap brings them back.
--   Goods or a parcel in hand (purchasing / in_transit) are never changed by the server: the admin Errands page flags
--   them as stuck after 2 h without a status change (stuckJobAfterMinutes, in @norte/shared) and ops calls both sides.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. When the status last changed
-- ---------------------------------------------------------------------------
alter table public.errands
  add column if not exists status_changed_at timestamptz not null default now();

comment on column public.errands.status_changed_at is
  'When the errand last changed status (trigger errands_status_changed_at). Timeouts and the stuck flag measure from it.';

-- Open errands: their last status event, else their last update. Finished ones keep the default (nothing reads it).
-- updated_at is left alone: the backfill is not a change to the errand (it orders Messages, and Realtime sends it).
alter table public.errands disable trigger errands_set_updated_at;
update public.errands as e
set status_changed_at = coalesce(
  (select max(ev.created_at) from public.errand_status_events as ev where ev.errand_id = e.id),
  e.updated_at,
  e.created_at
)
where e.status in ('awaiting_rider', 'awaiting_confirm', 'confirmed', 'picking_up', 'purchasing', 'in_transit', 'disputed');
alter table public.errands enable trigger errands_set_updated_at;

create or replace function public.errands_touch_status_changed_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    new.status_changed_at := now();
  end if;
  return new;
end;
$$;

revoke all on function public.errands_touch_status_changed_at() from public, anon, authenticated, service_role;

drop trigger if exists errands_status_changed_at on public.errands;
create trigger errands_status_changed_at
  before update of status on public.errands
  for each row execute function public.errands_touch_status_changed_at();

-- The sweeps scan only open errands, oldest status first.
create index if not exists errands_open_status_changed_idx
  on public.errands (status, status_changed_at)
  where status in ('awaiting_rider', 'confirmed', 'picking_up', 'purchasing', 'in_transit');

-- ---------------------------------------------------------------------------
-- 2. A timed-out job is recorded as given back
-- ---------------------------------------------------------------------------
alter table public.errand_rider_releases drop constraint if exists errand_rider_releases_reason_check;
alter table public.errand_rider_releases
  add constraint errand_rider_releases_reason_check
  check (reason in ('vehicle', 'emergency', 'too_far', 'other', 'timeout'));

comment on table public.errand_rider_releases is
  'F5.2: a rider gave an errand back before buying or picking anything up, or the server took it back after 30 minutes '
  '(reason timeout). Written only by rider_release_errand() and expire_stale_jobs().';

-- ---------------------------------------------------------------------------
-- 3. The sweep
-- ---------------------------------------------------------------------------
create or replace function public.expire_stale_jobs()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.errands;
  v_given_back integer := 0;
  v_cancelled integer := 0;
  v_offline integer := 0;
begin
  -- 1. Accepted and not started for 30 minutes: given back, as rider_release_errand does.
  for v_row in
    select *
    from public.errands
    where status in ('confirmed', 'picking_up')
      and status_changed_at <= now() - interval '30 minutes'
    order by status_changed_at
    for update skip locked
  loop
    -- Same order as a release: the float, then the credit hold (both before rider_id changes).
    perform public.release_errand_float(v_row.id);
    -- No actor: the server took it back, not the rider.
    perform public.credit_release_job_hold('errand', v_row.id, null);

    insert into public.errand_rider_releases (errand_id, rider_id, reason, from_status)
    values (v_row.id, v_row.rider_id, 'timeout', v_row.status)
    on conflict (errand_id, rider_id) do nothing;

    update public.errands
    set
      status = 'awaiting_rider',
      rider_id = null,
      confirm_expires_at = null,
      updated_at = now()
    where id = v_row.id;

    insert into public.errand_status_events (errand_id, from_status, to_status, actor_id, note)
    values (v_row.id, v_row.status, 'awaiting_rider', null, 'timeout');

    -- The customer's push comes from the errands trigger; the rider is no longer on the row, so tell them here.
    perform public.push_enqueue(v_row.rider_id, 'job_cancelled',
      jsonb_build_object('errandId', v_row.id, 'errandKind', v_row.kind));

    v_given_back := v_given_back + 1;
  end loop;

  -- 2. Nobody picked for 2 hours: cancelled. Nothing is reserved while waiting for a rider.
  for v_row in
    select *
    from public.errands
    where status = 'awaiting_rider'
      and status_changed_at <= now() - interval '120 minutes'
    order by status_changed_at
    for update skip locked
  loop
    update public.errands
    set
      status = 'cancelled',
      rider_id = null,
      confirm_expires_at = null,
      updated_at = now()
    where id = v_row.id;

    insert into public.errand_status_events (errand_id, from_status, to_status, actor_id, note)
    values (v_row.id, 'awaiting_rider', 'cancelled', null, 'timeout');

    v_cancelled := v_cancelled + 1;
  end loop;

  -- 3. Online with no sign of life for 30 minutes and no active job: offline.
  with stale as (
    select p.rider_id
    from public.rider_presence as p
    where p.online
      and coalesce(p.last_location_at, '-infinity'::timestamptz) <= now() - interval '30 minutes'
      and p.updated_at <= now() - interval '30 minutes'
      and not exists (
        select 1 from public.errands as e
        where e.rider_id = p.rider_id
          and e.status in ('awaiting_confirm', 'confirmed', 'purchasing', 'picking_up', 'in_transit', 'disputed')
      )
    for update of p skip locked
  )
  update public.rider_presence as p
  set online = false, updated_at = now()
  from stale
  where p.rider_id = stale.rider_id;
  get diagnostics v_offline = row_count;

  return jsonb_build_object('given_back', v_given_back, 'cancelled', v_cancelled, 'offline', v_offline);
end;
$$;

comment on function public.expire_stale_jobs() is
  'F2.3 / F5.2: every minute (pg_cron expire-stale-jobs). Gives back jobs accepted and not started for 30 min, cancels '
  'requests nobody picked for 2 h, and takes riders offline after 30 min without a location and without a job.';

revoke all on function public.expire_stale_jobs() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Every minute
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron not enabled — enable it, then re-run this block';
    return;
  end if;

  perform cron.unschedule(jobid)
  from cron.job
  where jobname = 'expire-stale-jobs';

  perform cron.schedule('expire-stale-jobs', '* * * * *', 'select public.expire_stale_jobs();');
end;
$$;
