-- F7.8 — admin Monitoring snapshot (20260109090000). Run with: pnpm test:db
-- Counts are checked as differences from a snapshot taken first, so rows already in the database don't matter.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at) values
  ('00000000-0000-4000-8000-0000000178c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990017801', now());

-- Who may read it ---------------------------------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.admin_monitoring_snapshot()', 'EXECUTE'),
  'anon cannot read the monitoring snapshot');
select ok(not has_function_privilege('authenticated', 'public.admin_monitoring_snapshot()', 'EXECUTE'),
  'a signed-in app user cannot read the monitoring snapshot');
select ok(has_function_privilege('service_role', 'public.admin_monitoring_snapshot()', 'EXECUTE'),
  'service_role (web-admin, after assertAdmin) can read it');
select ok(not has_function_privilege('service_role', 'public.monitoring_purge_cron_history()', 'EXECUTE'),
  'only cron (as owner) runs the cron history purge');

create temp table before_snap as select public.admin_monitoring_snapshot() as s;

select ok((select s ? 'as_of' and s ? 'jobs' and s ? 'push' and s ? 'payments' and s ? 'http' from before_snap),
  'snapshot has as_of, jobs, push, payments and http');
select is((select (s ->> 'as_of')::timestamptz from before_snap), now(), 'as_of is the time of the read');

-- Push outbox -------------------------------------------------------------------------------------------------
insert into public.push_outbox (recipient_id, kind, created_at, attempts, finished_at, last_error) values
  ('00000000-0000-4000-8000-0000000178c1', 'delivered', now() - interval '2 hours', 0, null, null),            -- waiting
  ('00000000-0000-4000-8000-0000000178c1', 'delivered', now() - interval '1 hour', 2, null, 'send_failed'),    -- retrying
  ('00000000-0000-4000-8000-0000000178c1', 'delivered', now() - interval '1 hour', 1, null, null),             -- first try in flight
  ('00000000-0000-4000-8000-0000000178c1', 'delivered', now() - interval '3 hours', 1, now() - interval '1 hour', null),        -- sent
  ('00000000-0000-4000-8000-0000000178c1', 'delivered', now() - interval '3 hours', 0, now() - interval '1 hour', 'no_device'), -- no device
  ('00000000-0000-4000-8000-0000000178c1', 'delivered', now() - interval '3 hours', 5, now() - interval '1 hour', 'gave_up'),   -- given up
  ('00000000-0000-4000-8000-0000000178c1', 'delivered', now() - interval '3 days', 1, now() - interval '2 days', null);         -- sent, too old

create temp table after_snap as select public.admin_monitoring_snapshot() as s;
create function pg_temp.pd(k text) returns bigint language sql as $$
  select (a.s -> 'push' ->> k)::bigint - (b.s -> 'push' ->> k)::bigint from after_snap a, before_snap b $$;

select is(pg_temp.pd('waiting'), 3::bigint, 'push: all three unfinished rows count as waiting');
select is(pg_temp.pd('retrying'), 1::bigint, 'push: only the one with a failed try counts as retrying, not one in flight');
select is(pg_temp.pd('sent_24h'), 1::bigint, 'push: sent counts only finished-without-error in the last 24 hours');
select is(pg_temp.pd('no_device_24h'), 1::bigint, 'push: no_device is counted on its own');
select is(pg_temp.pd('gave_up_24h'), 1::bigint, 'push: gave_up counts as given up');
select ok((select (s -> 'push' ->> 'oldest_waiting_at')::timestamptz <= now() - interval '2 hours' from after_snap),
  'push: oldest waiting is at least as old as the 2-hour-old row');

-- PayMongo ------------------------------------------------------------------------------------------------------
drop table after_snap;
insert into public.payment_webhook_events (provider, event, dedupe_key, payload, received_at, processed_at, outcome) values
  ('paymongo', 'payment.capture', 'mon-test-1', '{}', now() - interval '1 hour', now(), 'credited'),
  ('paymongo', 'payment.capture', 'mon-test-2', '{}', now() - interval '1 hour', now(), 'unknown'),
  ('paymongo', 'payment.capture', 'mon-test-3', '{}', now() - interval '1 hour', null, null),
  ('paymongo', 'payment.capture', 'mon-test-4', '{}', now() - interval '3 days', now(), 'credited');
insert into public.payment_reconciliation_runs (kind, checked, mismatches, started_at, finished_at)
values ('sweep', 7, 1, now() + interval '1 second', now() + interval '2 seconds');
create temp table after_snap as select public.admin_monitoring_snapshot() as s;
create function pg_temp.wd(k text) returns bigint language sql as $$
  select coalesce((a.s -> 'payments' -> 'webhooks_24h' ->> k)::bigint, 0)
       - coalesce((b.s -> 'payments' -> 'webhooks_24h' ->> k)::bigint, 0) from after_snap a, before_snap b $$;

select is(pg_temp.wd('credited'), 1::bigint, 'webhooks: only the credited event of the last 24 hours counts');
select is(pg_temp.wd('unknown'), 1::bigint, 'webhooks: ignored (unknown) events are counted by outcome');
select is(pg_temp.wd('not_processed'), 1::bigint, 'webhooks: an event with no outcome yet is not_processed');
select is((select (s -> 'payments' -> 'last_sweep' ->> 'checked')::int from after_snap), 7,
  'payments: last_sweep is the newest sweep run');
select is((select (s -> 'payments' -> 'last_sweep' ->> 'mismatches')::int from after_snap), 1,
  'payments: last_sweep carries its mismatches');

-- Cron jobs ---------------------------------------------------------------------------------------------------
select is((select j ->> 'schedule' from after_snap, jsonb_array_elements(s -> 'jobs') as j
            where j ->> 'name' = 'cron-history-purge'), '53 19 * * *',
  'jobs: cron-history-purge is scheduled at 03:53 Manila');

insert into cron.job_run_details (jobid, runid, job_pid, database, username, command, status, return_message,
  start_time, end_time)
select j.jobid, -9001, 1, current_database(), 'postgres', 'test', 'failed', 'monitoring test failure',
  now() - interval '30 minutes', now() - interval '30 minutes'
  from cron.job as j where j.jobname = 'cron-history-purge';
insert into cron.job_run_details (jobid, runid, job_pid, database, username, command, status, return_message,
  start_time, end_time)
select j.jobid, -9002, 1, current_database(), 'postgres', 'test', 'succeeded', 'old run',
  now() - interval '20 days', now() - interval '20 days'
  from cron.job as j where j.jobname = 'cron-history-purge';

drop table after_snap;
create temp table after_snap as select public.admin_monitoring_snapshot() as s;
create temp table purge_job as
  select j from after_snap, jsonb_array_elements(s -> 'jobs') as j where j ->> 'name' = 'cron-history-purge';

select ok((select (j ->> 'failed_24h')::int >= 1 from purge_job), 'jobs: a failed run in the last 24 hours is counted');
select is((select j ->> 'last_failure_message' from purge_job), 'monitoring test failure',
  'jobs: the latest failure message is shown');
select is((select j ->> 'last_status' from purge_job), 'failed', 'jobs: the latest run is the 30-minute-old failure');

-- Messages: first line only, tokens masked, 300 characters at most.
insert into cron.job_run_details (jobid, runid, job_pid, database, username, command, status, return_message,
  start_time, end_time)
select j.jobid, -9003, 1, current_database(), 'postgres', 'test', 'failed',
  'ERROR: monitoring Bearer abc123secret' || E'\nDETAIL: Failing row contains (secretdetail)',
  now() - interval '10 minutes', now() - interval '10 minutes'
  from cron.job as j where j.jobname = 'cron-history-purge';
drop table after_snap;
create temp table after_snap as select public.admin_monitoring_snapshot() as s;
select is((select j ->> 'last_failure_message' from after_snap, jsonb_array_elements(s -> 'jobs') as j
            where j ->> 'name' = 'cron-history-purge'), 'ERROR: monitoring Bearer ***',
  'jobs: a failure message keeps its first line and masks the bearer token');
select ok((select position('abc123secret' in s::text) = 0 and position('secretdetail' in s::text) = 0 from after_snap),
  'snapshot carries neither the token nor the DETAIL line');
select is(char_length(public.monitoring_clean_message(repeat('x', 400))), 300, 'messages are cut to 300 characters');
select is(public.monitoring_clean_message(null), null, 'no message stays null');

-- A job created without a name still shows, as job #<id>.
select ok(cron.schedule('59 23 31 12 *', $job$select 1$job$) > 0, 'setup: a job without a name is scheduled');
drop table after_snap;
create temp table after_snap as select public.admin_monitoring_snapshot() as s;
select ok((select bool_and(j ? 'name' and j ->> 'name' <> '') from after_snap, jsonb_array_elements(s -> 'jobs') as j),
  'jobs: every job has a name, unnamed ones included');
select ok((select bool_or(j ->> 'name' like 'job #%') from after_snap, jsonb_array_elements(s -> 'jobs') as j),
  'jobs: an unnamed job shows as job #<id>');
select ok((select s -> 'http' is null or (s -> 'http' ? 'latest_failures' and s -> 'http' ? 'oldest_kept_at') from after_snap),
  'http: has latest_failures and oldest_kept_at when pg_net is there');

select ok(public.monitoring_purge_cron_history() >= 1, 'purge: removes runs older than 14 days');
select is((select count(*)::int from cron.job_run_details where runid = -9002), 0, 'purge: the 20-day-old run is gone');
select is((select count(*)::int from cron.job_run_details where runid = -9001), 1, 'purge: the recent run stays');
select is((select count(*)::int from cron.job_run_details where start_time < now() - interval '14 days'), 0,
  'purge: nothing older than 14 days is left');

-- Nothing personal in the snapshot ----------------------------------------------------------------------------
select ok((select position('0000000178c1' in s::text) = 0 from after_snap),
  'snapshot carries no recipient ids');

select * from finish();
rollback;
