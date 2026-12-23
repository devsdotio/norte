-- F6.3 — Xendit top-ups: pg_cron calls xendit-reconcile (the sweep and the daily reconciliation).
--
-- 1. xendit_reconcile_dispatch(kind): posts {"kind": …} to xendit-reconcile with the xendit_settings secret, like
--    push_dispatch calls send-push. A no-op until xendit_settings holds a URL and a secret.
-- 2. Cron jobs (only where pg_cron is enabled):
--      xendit-sweep  */10 * * * *  unpaid payments older than 5 minutes, fetched and settled (lost webhooks)
--      xendit-daily  0 19 * * *    yesterday in Manila (03:00 Manila), Xendit's list against Norte's credits
--
-- Grants: internal (supabase/tests/permission_matrix.test.sql). Tests: supabase/tests/xendit_topups.test.sql.

create or replace function public.xendit_reconcile_dispatch(p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  if p_kind is null or p_kind not in ('sweep', 'daily') then
    raise warning 'xendit_reconcile_dispatch: unknown kind';
    return;
  end if;
  select s.function_url, s.auth_secret into v_url, v_secret from public.xendit_settings as s where s.id;
  if v_url is null or v_secret is null then
    return;
  end if;
  -- pg_net sends after the transaction commits; the function answers on its own time (cron ignores the answer).
  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('kind', p_kind),
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_secret),
    timeout_milliseconds := 10000
  );
end;
$$;

revoke all on function public.xendit_reconcile_dispatch(text) from public, anon, authenticated, service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname in ('xendit-sweep', 'xendit-daily');
    perform cron.schedule('xendit-sweep', '*/10 * * * *', $job$select public.xendit_reconcile_dispatch('sweep');$job$);
    perform cron.schedule('xendit-daily', '0 19 * * *', $job$select public.xendit_reconcile_dispatch('daily');$job$);
  else
    raise notice 'pg_cron not enabled — the Xendit sweep and daily reconciliation are not scheduled';
  end if;
end;
$$;
