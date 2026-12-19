-- F3.1 / F5.2 — a Padeliver can't be given back once the rider heads to the pickup (decided 2026-12-19).
--
-- rider_release_errand allowed 'picking_up', and expire_stale_jobs gave back a pickup idle for 30 minutes. The server
-- can't tell whether the parcel is already in hand at that point, so a rider holding it could hand the job back and
-- the next rider would find nothing at the seller. Same rule as Pabili once shopping starts:
--
--   rider_release_errand   only 'confirmed'. After "Head to pickup" the rider contacts Norte and ops cancels.
--   expire_stale_jobs      gives back only 'confirmed' jobs. A pickup with no status change for 2 hours is flagged
--                          "Stuck" on the admin Errands page (STUCK_JOB_STATUSES in @norte/shared now has picking_up).
--
-- Both functions are copied from 20251217090000 and 20251221090000 with only those status checks changed. Grants
-- are unchanged by create or replace and are restated below.

set local lock_timeout = '5s';

create or replace function public.rider_release_errand(p_errand_id uuid, p_reason text)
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
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_reason is null or p_reason not in ('vehicle', 'emergency', 'too_far', 'other') then
    raise exception 'unknown reason' using errcode = '22023';
  end if;

  select * into v_row
  from public.errands
  where id = p_errand_id and rider_id = v_rider_id
  for update;
  if not found then
    raise exception 'errand not found' using errcode = 'P0002';
  end if;

  -- Only while nothing is in hand: no goods bought, no parcel picked up. Later, ops cancels and settles.
  -- Only before the rider starts: once heading to a Padeliver pickup the parcel may already be in hand (decided
  -- 2026-12-19), as goods may be once shopping starts. After that ops cancels.
  if v_row.status <> 'confirmed' then
    raise exception 'This job can''t be given back now. Contact Norte.' using errcode = '22023';
  end if;

  v_from := v_row.status;

  -- Same order as a cancel: the float, then the credit hold.
  perform public.release_errand_float(p_errand_id);
  perform public.credit_release_job_hold('errand', p_errand_id, v_rider_id);

  insert into public.errand_rider_releases (errand_id, rider_id, reason, from_status)
  values (p_errand_id, v_rider_id, p_reason, v_from);

  update public.errands
  set
    status = 'awaiting_rider',
    rider_id = null,
    confirm_expires_at = null,
    updated_at = now()
  where id = p_errand_id
  returning * into v_row;

  insert into public.errand_status_events (errand_id, from_status, to_status, actor_id, note)
  values (p_errand_id, v_from, 'awaiting_rider', v_rider_id, p_reason);

  return v_row;
end;
$$;

comment on function public.rider_release_errand(uuid, text) is
  'F5.2: the assigned rider gives an accepted job back before starting it (confirmed only). Releases the float and '
  'credit hold, records the reason, and returns the errand to awaiting_rider. Once shopping or heading to a pickup, '
  'only ops cancels.';

revoke all on function public.rider_release_errand(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.rider_release_errand(uuid, text) to authenticated, service_role;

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
  -- 1. Accepted and not started for 30 minutes: given back, as rider_release_errand does. Not picking_up: the
  --    parcel may be in hand, so a stalled pickup is flagged as stuck for ops instead.
  for v_row in
    select *
    from public.errands
    where status = 'confirmed'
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
  'F2.3 / F5.2: every minute (pg_cron expire-stale-jobs). Gives back jobs accepted and not started (confirmed) for '
  '30 min, cancels requests nobody picked for 2 h, and takes riders offline after 30 min without a location and '
  'without a job. Jobs being shopped, picked up or delivered are only flagged as stuck for ops.';

revoke all on function public.expire_stale_jobs() from public, anon, authenticated, service_role;

comment on table public.errand_rider_releases is
  'F5.2: a rider gave an errand back before starting it, or the server took it back after 30 minutes (reason '
  'timeout). Written only by rider_release_errand() and expire_stale_jobs().';
