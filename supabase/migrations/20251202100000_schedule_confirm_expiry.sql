-- F2.3 — schedule the stale-pick sweep where pg_cron was enabled after
-- 20251129150000_rider_confirm_expiry ran (hosted NorteExpress, 2026-12-02).
-- Idempotent: replaces any existing job of the same name.

do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron not enabled — enable it, then re-run this block';
    return;
  end if;

  perform cron.unschedule(jobid)
  from cron.job
  where jobname = 'expire-stale-rider-confirms';

  perform cron.schedule(
    'expire-stale-rider-confirms',
    '* * * * *',
    'select public.expire_stale_rider_confirms();'
  );
end;
$$;
