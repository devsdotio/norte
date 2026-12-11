-- F5.6 part 2 — push notifications with the app closed (ADR-032).
--
-- Device tokens (push_tokens, owner-only read, changed through RPCs), an outbox filled by triggers
-- when an errand, top-up or KYC decision changes (push_outbox), and the send path: after a push is
-- queued, pg_net calls the send-push Edge Function, which claims waiting pushes (push_claim), sends
-- them through the Expo push API and reports back (push_finish). A cron job retries every minute.
--
-- Off until ops saves the function address and secret in push_settings (README → Push notifications):
-- pushes then wait in the outbox and nothing is called. The kinds below must match
-- packages/shared/src/domain/push.ts (checked by supabase/functions/send-push tests).

create extension if not exists pg_net with schema extensions;

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

create table if not exists public.push_tokens (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  token text not null unique,
  platform text not null check (platform in ('android', 'ios')),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index if not exists push_tokens_profile_idx on public.push_tokens (profile_id);

alter table public.push_tokens enable row level security;
drop policy if exists push_tokens_select_own on public.push_tokens;
create policy push_tokens_select_own on public.push_tokens
  for select to authenticated using (profile_id = (select auth.uid()));
revoke all on table public.push_tokens from anon, authenticated;
grant select on table public.push_tokens to authenticated;

create table if not exists public.push_outbox (
  id bigint generated always as identity primary key,
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in (
    'job_picked', 'job_cancelled', 'topup_approved', 'topup_rejected',
    'kyc_approved', 'kyc_resubmit', 'kyc_rejected',
    'rider_accepted', 'rider_unavailable', 'shopping', 'picking_up', 'on_the_way', 'delivered', 'errand_cancelled'
  )),
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  -- Each claim by send-push counts as an attempt; after 5 the push is given up.
  attempts smallint not null default 0,
  claimed_until timestamptz,
  finished_at timestamptz,
  last_error text check (last_error is null or char_length(last_error) <= 500)
);
-- Waiting pushes, oldest first (push_claim, push_dispatch).
create index if not exists push_outbox_waiting_idx on public.push_outbox (id) where finished_at is null;
create index if not exists push_outbox_recipient_idx on public.push_outbox (recipient_id);

alter table public.push_outbox enable row level security;
revoke all on table public.push_outbox from anon, authenticated;

-- One row: where send-push lives and the secret pg_net sends it. Ops sets it in the SQL editor.
create table if not exists public.push_settings (
  id boolean primary key default true check (id),
  function_url text not null check (function_url ~ '^https?://'),
  auth_secret text not null check (char_length(auth_secret) >= 16),
  updated_at timestamptz not null default now()
);
alter table public.push_settings enable row level security;
revoke all on table public.push_settings from anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Device tokens (client RPCs)
-- ---------------------------------------------------------------------------

create or replace function public.register_push_token(p_token text, p_platform text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_token is null or p_token !~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{8,200}\]$' then
    raise exception 'invalid push token' using errcode = '22023';
  end if;
  if p_platform is null or p_platform not in ('android', 'ios') then
    raise exception 'invalid platform' using errcode = '22023';
  end if;

  -- A token belongs to one phone: whoever signs in there last owns it.
  insert into public.push_tokens (profile_id, token, platform, last_seen_at)
  values (v_uid, p_token, p_platform, clock_timestamp())
  on conflict (token) do update
    set profile_id = excluded.profile_id, platform = excluded.platform, last_seen_at = clock_timestamp();

  -- At most 5 phones per account: keep the ones seen most recently (no unbounded fake tokens).
  delete from public.push_tokens as t
  where t.profile_id = v_uid
    and t.id not in (
      select k.id from public.push_tokens as k
      where k.profile_id = v_uid
      order by k.last_seen_at desc
      limit 5
    );
end;
$$;

create or replace function public.unregister_push_token(p_token text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  delete from public.push_tokens where token = p_token and profile_id = auth.uid();
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Queueing (internal)
-- ---------------------------------------------------------------------------

-- Never pushes the person who made the change (auth.uid()); cron and ops have none.
create or replace function public.push_enqueue(p_recipient uuid, p_kind text, p_data jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_recipient is null or p_recipient = auth.uid() then
    return;
  end if;
  insert into public.push_outbox (recipient_id, kind, data)
  values (p_recipient, p_kind, coalesce(p_data, '{}'::jsonb));
end;
$$;

create or replace function public.push_on_errand_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_data jsonb := jsonb_build_object('errandId', new.id, 'errandKind', new.kind);
  v_rider uuid := coalesce(old.rider_id, new.rider_id);
begin
  -- Picked (or picked again after a decline): the rider confirms within the window.
  if new.status = 'awaiting_confirm' and new.rider_id is not null
     and (old.status is distinct from 'awaiting_confirm' or old.rider_id is distinct from new.rider_id) then
    perform public.push_enqueue(new.rider_id, 'job_picked', v_data);
  end if;

  if old.status is not distinct from new.status then
    return null;
  end if;

  if old.status = 'awaiting_confirm' and new.status = 'confirmed' then
    perform public.push_enqueue(new.customer_id, 'rider_accepted', v_data);
  elsif old.status = 'awaiting_confirm' and new.status = 'awaiting_rider' then
    -- Declined, or the confirm window ran out.
    perform public.push_enqueue(new.customer_id, 'rider_unavailable', v_data);
  elsif new.status = 'purchasing' then
    perform public.push_enqueue(new.customer_id, 'shopping', v_data);
  elsif new.status = 'picking_up' then
    perform public.push_enqueue(new.customer_id, 'picking_up', v_data);
  elsif new.status = 'in_transit' then
    perform public.push_enqueue(new.customer_id, 'on_the_way', v_data);
  elsif new.status = 'delivered' then
    perform public.push_enqueue(new.customer_id, 'delivered', v_data);
  elsif new.status = 'cancelled' then
    perform public.push_enqueue(new.customer_id, 'errand_cancelled', v_data);
    if old.status in ('awaiting_confirm', 'confirmed', 'purchasing', 'picking_up', 'in_transit', 'disputed') then
      perform public.push_enqueue(v_rider, 'job_cancelled', v_data);
    end if;
  end if;
  return null;
end;
$$;

drop trigger if exists errands_push on public.errands;
create trigger errands_push
  after update of status, rider_id on public.errands
  for each row execute function public.push_on_errand_change();

create or replace function public.push_on_topup_review()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status = 'pending' and new.status in ('approved', 'rejected') then
    perform public.push_enqueue(new.rider_id, 'topup_' || new.status,
      jsonb_build_object('topupId', new.id, 'amountCentavos', new.amount_centavos));
  end if;
  return null;
end;
$$;

drop trigger if exists rider_credit_topups_push on public.rider_credit_topups;
create trigger rider_credit_topups_push
  after update of status on public.rider_credit_topups
  for each row execute function public.push_on_topup_review();

create or replace function public.push_on_kyc_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kyc_status is distinct from old.kyc_status and new.kyc_status in ('approved', 'resubmit', 'rejected') then
    perform public.push_enqueue(new.profile_id, 'kyc_' || new.kyc_status, '{}'::jsonb);
  end if;
  return null;
end;
$$;

drop trigger if exists rider_profiles_push on public.rider_profiles;
create trigger rider_profiles_push
  after update of kyc_status on public.rider_profiles
  for each row execute function public.push_on_kyc_change();

-- ---------------------------------------------------------------------------
-- 4. Sending
-- ---------------------------------------------------------------------------

-- Calls send-push when it is configured and something is waiting. pg_net sends the request after
-- the transaction commits, so a rolled-back change never pushes. Returns whether it called.
create or replace function public.push_dispatch()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  select s.function_url, s.auth_secret into v_url, v_secret from public.push_settings as s where s.id;
  if v_url is null then
    return false;
  end if;
  if not exists (
    select 1 from public.push_outbox as o
    where o.finished_at is null and (o.claimed_until is null or o.claimed_until < now())
  ) then
    return false;
  end if;
  perform net.http_post(
    url := v_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_secret),
    timeout_milliseconds := 10000
  );
  return true;
end;
$$;

-- Once per transaction (a cancel or a cron sweep queues several pushes; one send-push run takes them all).
-- A failed call never blocks the change that queued the push: the push waits for the cron retry.
create or replace function public.push_outbox_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if current_setting('norte.push_dispatched', true) = '1' then
    return null;
  end if;
  begin
    if public.push_dispatch() then
      perform set_config('norte.push_dispatched', '1', true);
    end if;
  exception when others then
    raise warning 'push_dispatch failed: %', sqlerrm;
  end;
  return null;
end;
$$;

drop trigger if exists push_outbox_dispatch on public.push_outbox;
create trigger push_outbox_dispatch
  after insert on public.push_outbox
  for each statement execute function public.push_outbox_after_insert();

-- send-push (service key): hands out waiting pushes once each, with the recipient's device tokens.
-- Pushes to someone with no device are closed here (no_device); stale or much-retried ones are given up.
create or replace function public.push_claim(p_limit integer default 100)
returns table (id bigint, kind text, data jsonb, tokens text[])
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  r record;
  v_tokens text[];
begin
  update public.push_outbox as o
     set finished_at = now(), claimed_until = null,
         last_error = case when o.attempts >= 5 then 'gave_up' else 'expired' end
   where o.finished_at is null
     and (o.attempts >= 5 or o.created_at < now() - interval '1 day');

  for r in
    update public.push_outbox as o
       set claimed_until = now() + interval '2 minutes', attempts = o.attempts + 1
     where o.id in (
       select w.id from public.push_outbox as w
       where w.finished_at is null and (w.claimed_until is null or w.claimed_until < now())
       order by w.id
       limit greatest(1, least(coalesce(p_limit, 100), 500))
       for update skip locked
     )
    returning o.id as push_id, o.recipient_id, o.kind as push_kind, o.data as push_data
  loop
    select array_agg(t.token order by t.last_seen_at desc) into v_tokens
    from public.push_tokens as t where t.profile_id = r.recipient_id;

    if v_tokens is null then
      update public.push_outbox as o
         set finished_at = now(), claimed_until = null, last_error = 'no_device'
       where o.id = r.push_id;
    else
      id := r.push_id;
      kind := r.push_kind;
      data := r.push_data;
      tokens := v_tokens;
      return next;
    end if;
  end loop;
end;
$$;

-- send-push reports back: sent pushes are closed, failed ones wait for the next try, and tokens Expo
-- says are no longer registered (app uninstalled) are deleted.
create or replace function public.push_finish(
  p_sent bigint[], p_failed bigint[], p_error text, p_dead_tokens text[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.push_outbox as o
     set finished_at = now(), claimed_until = null, last_error = null
   where o.id = any(coalesce(p_sent, '{}'::bigint[])) and o.finished_at is null;

  update public.push_outbox as o
     set claimed_until = null, last_error = left(coalesce(p_error, 'send_failed'), 500)
   where o.id = any(coalesce(p_failed, '{}'::bigint[])) and o.finished_at is null;

  delete from public.push_tokens as t where t.token = any(coalesce(p_dead_tokens, '{}'::text[]));
end;
$$;

-- Daily: drop finished pushes older than a week (the outbox is a queue, not a log).
create or replace function public.push_purge()
returns integer
language sql
security definer
set search_path = ''
as $$
  with gone as (
    delete from public.push_outbox as o
    where o.finished_at is not null and o.finished_at < now() - interval '7 days'
    returning 1
  )
  select count(*)::integer from gone;
$$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname in ('push-dispatch', 'push-purge');
    perform cron.schedule('push-dispatch', '* * * * *', 'select public.push_dispatch();');
    perform cron.schedule('push-purge', '41 3 * * *', 'select public.push_purge();');
  else
    raise notice 'pg_cron not enabled — push retries and purge are not scheduled';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Grants (supabase/tests/permission_matrix.test.sql)
-- ---------------------------------------------------------------------------

revoke all on function public.register_push_token(text, text) from public, anon, authenticated, service_role;
revoke all on function public.unregister_push_token(text) from public, anon, authenticated, service_role;
grant execute on function public.register_push_token(text, text) to authenticated, service_role;
grant execute on function public.unregister_push_token(text) to authenticated, service_role;

revoke all on function public.push_claim(integer) from public, anon, authenticated, service_role;
revoke all on function public.push_finish(bigint[], bigint[], text, text[]) from public, anon, authenticated, service_role;
grant execute on function public.push_claim(integer) to service_role;
grant execute on function public.push_finish(bigint[], bigint[], text, text[]) to service_role;

revoke all on function public.push_enqueue(uuid, text, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.push_on_errand_change() from public, anon, authenticated, service_role;
revoke all on function public.push_on_topup_review() from public, anon, authenticated, service_role;
revoke all on function public.push_on_kyc_change() from public, anon, authenticated, service_role;
revoke all on function public.push_dispatch() from public, anon, authenticated, service_role;
revoke all on function public.push_outbox_after_insert() from public, anon, authenticated, service_role;
revoke all on function public.push_purge() from public, anon, authenticated, service_role;
