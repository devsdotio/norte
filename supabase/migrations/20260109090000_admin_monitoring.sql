-- F7.8 — admin Monitoring page: one read-only snapshot of the background machinery, read live by web-admin.
--
-- admin_monitoring_snapshot() returns, as of now():
--   jobs     every pg_cron job: schedule, on/off, its latest run in the kept 14 days (status, times, message), runs
--            and failures in the last 24 hours, and the latest failure in 14 days. From cron.job / cron.job_run_details.
--   push     push_outbox (F5.6): waiting now, retrying (waiting with a last_error from a failed try), oldest waiting, and finished in
--            the last 24 hours split by outcome: sent (last_error null), no_device, given up (gave_up / expired).
--   xendit   the latest sweep and daily reconciliation run (F6.3), open reconciliation findings, and webhook events
--            received in the last 24 hours by outcome.
--   http     pg_net responses kept by pg_net (about 6 hours): how many, how many failed (status >= 400, timeout or
--            error), and the 5 latest failures. Status, error text and time only: response bodies are never read.
-- Counts with a fixed window say it in their name (_24h); the http counts cover pg_net's own retention, from
-- oldest_kept_at (pg_net.ttl, 6 hours by default). Every count comes from the source rows, so the page can't drift.
-- Messages keep their first line only (no DETAIL / CONTEXT lines, which can echo row values), with any bearer token
-- masked, cut to 300 characters (public.monitoring_clean_message). Nothing personal is selected (no recipient ids,
-- payloads, headers or bodies). A job without a name is shown as 'job #<id>'.
--
-- Service role only (web-admin calls it after assertAdmin(), like the other admin reads); no client can execute it.
--
-- cron.job_run_details is never cleaned by pg_cron (80k rows by 2026-12-26, ~6k more a day). 'cron-history-purge'
-- (03:53 Manila daily) keeps the last 14 days, which also keeps the snapshot's scan small.
--
-- Tests: supabase/tests/admin_monitoring.test.sql; apps/web-admin/src/lib/admin/monitoring*.test.ts.

set local lock_timeout = '5s';

-- First line only, bearer tokens masked, 300 characters at most.
create or replace function public.monitoring_clean_message(p_message text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(left(regexp_replace(split_part(coalesce(p_message, ''), E'\n', 1), '(?i)bearer\s+\S+', 'Bearer ***', 'g'), 300), '')
$$;

revoke all on function public.monitoring_clean_message(text) from public, anon, authenticated, service_role;

create or replace function public.admin_monitoring_snapshot()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_jobs jsonb := '[]'::jsonb;
  v_http jsonb := null;
  v_push jsonb;
  v_xendit jsonb;
begin
  if to_regclass('cron.job') is not null then
    -- One pass over the kept history (14 days, cron-history-purge) instead of one scan per job.
    with runs as materialized (
      select d.jobid, d.status, d.start_time, d.end_time, d.return_message
        from cron.job_run_details as d
       where d.start_time > now() - interval '14 days'
    ),
    last_run as (
      select distinct on (r.jobid) r.jobid, r.status, r.start_time, r.end_time, r.return_message
        from runs as r order by r.jobid, r.start_time desc
    ),
    last_fail as (
      select distinct on (r.jobid) r.jobid, r.start_time, r.return_message
        from runs as r where r.status = 'failed' order by r.jobid, r.start_time desc
    ),
    day as (
      select r.jobid, count(*) as runs, count(*) filter (where r.status = 'failed') as failed
        from runs as r where r.start_time > now() - interval '24 hours' group by r.jobid
    )
    select coalesce(jsonb_agg(jsonb_build_object(
             'name', coalesce(j.jobname, 'job #' || j.jobid),
             'schedule', j.schedule,
             'active', j.active,
             'last_status', lr.status,
             'last_started_at', lr.start_time,
             'last_finished_at', lr.end_time,
             'last_message', public.monitoring_clean_message(lr.return_message),
             'runs_24h', coalesce(dy.runs, 0),
             'failed_24h', coalesce(dy.failed, 0),
             'last_failed_at', lf.start_time,
             'last_failure_message', public.monitoring_clean_message(lf.return_message)
           ) order by coalesce(j.jobname, 'job #' || j.jobid)), '[]'::jsonb)
      into v_jobs
      from cron.job as j
      left join last_run as lr on lr.jobid = j.jobid
      left join last_fail as lf on lf.jobid = j.jobid
      left join day as dy on dy.jobid = j.jobid;
  end if;

  select jsonb_build_object(
      'waiting', count(*) filter (where o.finished_at is null),
      'retrying', count(*) filter (where o.finished_at is null and o.last_error is not null),
      'oldest_waiting_at', min(o.created_at) filter (where o.finished_at is null),
      'sent_24h', count(*) filter (where o.finished_at > now() - interval '24 hours' and o.last_error is null),
      'no_device_24h', count(*) filter (where o.finished_at > now() - interval '24 hours' and o.last_error = 'no_device'),
      'gave_up_24h', count(*) filter (
        where o.finished_at > now() - interval '24 hours' and o.last_error in ('gave_up', 'expired'))
    )
    into v_push
    from public.push_outbox as o;

  select jsonb_build_object(
      'last_sweep', (
        select jsonb_build_object('started_at', r.started_at, 'finished_at', r.finished_at, 'checked', r.checked,
                 'mismatches', r.mismatches, 'error', public.monitoring_clean_message(r.error))
          from public.xendit_reconciliation_runs as r where r.kind = 'sweep'
         order by r.started_at desc limit 1),
      'last_daily', (
        select jsonb_build_object('started_at', r.started_at, 'finished_at', r.finished_at, 'checked', r.checked,
                 'mismatches', r.mismatches, 'error', public.monitoring_clean_message(r.error))
          from public.xendit_reconciliation_runs as r where r.kind = 'daily'
         order by r.started_at desc limit 1),
      'open_findings', (select count(*) from public.xendit_reconciliation_items as i where i.resolved_at is null),
      'webhooks_24h', (
        select coalesce(jsonb_object_agg(w.outcome, w.n), '{}'::jsonb)
          from (
            select coalesce(e.outcome, 'not_processed') as outcome, count(*) as n
              from public.payment_webhook_events as e
             where e.received_at > now() - interval '24 hours'
             group by 1
          ) as w)
    )
    into v_xendit;

  if to_regclass('net._http_response') is not null then
    execute $q$
      select jsonb_build_object(
          'oldest_kept_at', min(r.created),
          'calls', count(*),
          'failed', count(*) filter (where r.status_code >= 400 or r.timed_out or r.error_msg is not null),
          'latest_failures', coalesce((
            select jsonb_agg(f order by f.at desc)
              from (
                select x.created as at, x.status_code, x.timed_out, public.monitoring_clean_message(x.error_msg) as error
                  from net._http_response as x
                 where x.status_code >= 400 or x.timed_out or x.error_msg is not null
                 order by x.created desc
                 limit 5
              ) as f), '[]'::jsonb)
        )
        from net._http_response as r
    $q$ into v_http;
  end if;

  return jsonb_build_object(
    'as_of', now(),
    'jobs', v_jobs,
    'push', v_push,
    'xendit', v_xendit,
    'http', v_http
  );
end;
$$;

revoke all on function public.admin_monitoring_snapshot() from public, anon, authenticated;
grant execute on function public.admin_monitoring_snapshot() to service_role;

comment on function public.admin_monitoring_snapshot() is
  'F7.8: live snapshot for the admin Monitoring page (cron jobs, push outbox, Xendit checks, pg_net responses). Service role only.';

-- pg_cron keeps every run forever; keep two weeks.
create or replace function public.monitoring_purge_cron_history()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted integer := 0;
begin
  if to_regclass('cron.job_run_details') is null then
    return 0;
  end if;
  execute $q$delete from cron.job_run_details where start_time < now() - interval '14 days'$q$;
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke all on function public.monitoring_purge_cron_history() from public, anon, authenticated, service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'cron-history-purge';
    -- 19:53 UTC = 03:53 Manila, after the photo and KYC purges.
    perform cron.schedule('cron-history-purge', '53 19 * * *', $job$select public.monitoring_purge_cron_history();$job$);
  else
    raise notice 'pg_cron not enabled — cron history is not purged';
  end if;
end;
$$;
