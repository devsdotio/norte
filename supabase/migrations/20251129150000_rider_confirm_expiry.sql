-- F2.3 — expire stale rider confirms (300s window, PHASE1_LOCKED.md)
-- Customers keep re-picking; without this, an unanswered pick blocks the errand
-- until someone opens the app and taps the manual RPC.

-- ---------------------------------------------------------------------------
-- Bulk sweep: awaiting_confirm past confirm_expires_at → awaiting_rider
-- ---------------------------------------------------------------------------
create or replace function public.expire_stale_rider_confirms()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.errands;
  v_count integer := 0;
begin
  for v_row in
    select *
    from public.errands
    where status = 'awaiting_confirm'
      and confirm_expires_at is not null
      and confirm_expires_at <= now()
    order by confirm_expires_at
    for update skip locked
  loop
    update public.errands
    set
      status = 'awaiting_rider',
      rider_id = null,
      confirm_expires_at = null,
      updated_at = now()
    where id = v_row.id;

    perform public.log_errand_status_event(
      v_row.id,
      v_row.status,
      'awaiting_rider',
      null
    );

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

-- Internal maintenance only: no client may sweep other customers' errands.
revoke all on function public.expire_stale_rider_confirms() from public;

-- ---------------------------------------------------------------------------
-- Schedule it every minute with pg_cron (Supabase). Kept non-fatal so the
-- migration still applies where pg_cron is not available (local psql, CI).
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;

    perform cron.unschedule(jobid)
    from cron.job
    where jobname = 'expire-stale-rider-confirms';

    perform cron.schedule(
      'expire-stale-rider-confirms',
      '* * * * *',
      'select public.expire_stale_rider_confirms();'
    );
  else
    raise notice 'pg_cron unavailable — schedule public.expire_stale_rider_confirms() externally';
  end if;
exception
  when others then
    raise notice 'pg_cron scheduling skipped: %', sqlerrm;
end;
$$;
