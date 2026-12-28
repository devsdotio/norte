-- Live updates through Realtime Broadcast on one private topic per user (ADR-067).
--
-- The load test of 2026-12-28 (scripts/loadtest/README.md) found order updates through postgres_changes failing
-- under load ("Too many database timeouts"): postgres_changes checks every subscriber against RLS for every change.
-- Broadcast checks a user once, when they join, and the database sends each change straight to the users it
-- concerns. Supabase recommends Broadcast at scale.
--
-- Topic `user:<uid>`, private (only that signed-in user may join). Events carry ids only, never row data:
--   errand   {"errand_id": …}  an errand of theirs changed (customer, current rider, or the rider it was taken from)
--   message  {"errand_id": …}  a chat message they sent or received was added or changed (read receipts)
-- The app re-reads through its normal selects, so RLS stays the only gate on what anyone sees.
-- The errands and errand_messages tables stay in the supabase_realtime publication until every installed app has
-- moved to Broadcast; a later migration takes them out.

set local lock_timeout = '5s';

-- 1. Who may join: a signed-in user, on their own topic only (Realtime runs this select when they join). Nobody may send (no insert policy): only the
--    database writes these messages, through realtime.send.
drop policy if exists realtime_own_user_topic on realtime.messages;
create policy realtime_own_user_topic
on realtime.messages
for select
to authenticated
using (
  realtime.messages.extension = 'broadcast'
  and (select realtime.topic()) = 'user:' || (select auth.uid())::text
  -- and only rows on that topic, so the policy never shows anyone else's events
  and realtime.messages.topic = (select realtime.topic())
);

-- 2. One insert per change, never failing the write that caused it: a live update is only a hint (the app also
--    refreshes on focus and polls where it matters), so an order must never fail because Realtime did.
--    The rows are what realtime.send writes (payload gets Realtime's own `id`), but in one set-based statement inside
--    one exception block: one savepoint per changed row, not one per user (the every-minute expiry crons update
--    errands in bulk).
create or replace function public.realtime_notify_users(p_users uuid[], p_event text, p_errand_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into realtime.messages (id, payload, event, topic, private, extension)
  select m.id, jsonb_build_object('errand_id', p_errand_id, 'id', m.id), p_event, 'user:' || m.u::text, true, 'broadcast'
  from (select distinct u, gen_random_uuid() as id from unnest(p_users) as u where u is not null) as m;
exception when others then
  raise warning 'realtime_notify_users: % (event %, errand %)', sqlerrm, p_event, p_errand_id;
end;
$$;
revoke all on function public.realtime_notify_users(uuid[], text, uuid) from public, anon, authenticated, service_role;
comment on function public.realtime_notify_users(uuid[], text, uuid) is
  'Internal (ADR-067): one private Broadcast per user on user:<uid>, payload {errand_id}. Never raises.';

-- 3. Errands: tell the customer and the rider; on a change of rider, the rider it was taken from too (they had no
--    event under postgres_changes, which filters by the new row).
create or replace function public.errands_realtime_notify()
returns trigger
language plpgsql
security definer -- the helper is not callable by app roles
set search_path = ''
as $$
begin
  -- Nothing anyone sees changed: skip the bookkeeping stamps (quote_rider_fees stamps rider_fees_quoted_at every ~3 s,
  -- docs/SCALABILITY.md item 6), so a re-read can never loop back into another event.
  if tg_op = 'UPDATE'
     and (to_jsonb(new) - '{rider_fees_quoted_at,updated_at}'::text[])
         is not distinct from (to_jsonb(old) - '{rider_fees_quoted_at,updated_at}'::text[]) then
    return null;
  end if;
  perform public.realtime_notify_users(
    case tg_op
      when 'INSERT' then array[new.customer_id, new.rider_id]
      when 'DELETE' then array[old.customer_id, old.rider_id]
      else array[new.customer_id, new.rider_id, old.rider_id]
    end,
    'errand',
    coalesce(new.id, old.id)
  );
  return null;
end;
$$;
revoke all on function public.errands_realtime_notify() from public, anon, authenticated, service_role;

drop trigger if exists errands_realtime_notify on public.errands;
create trigger errands_realtime_notify
after insert or update or delete on public.errands
for each row execute function public.errands_realtime_notify();

-- 4. Chat messages: sender and recipient (the thread on screen, the unread count, read receipts).
create or replace function public.errand_messages_realtime_notify()
returns trigger
language plpgsql
security definer -- the helper is not callable by app roles
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new is not distinct from old then
    return null;
  end if;
  perform public.realtime_notify_users(
    case when tg_op = 'DELETE' then array[old.sender_id, old.recipient_id] else array[new.sender_id, new.recipient_id] end,
    'message',
    coalesce(new.errand_id, old.errand_id)
  );
  return null;
end;
$$;
revoke all on function public.errand_messages_realtime_notify() from public, anon, authenticated, service_role;

drop trigger if exists errand_messages_realtime_notify on public.errand_messages;
create trigger errand_messages_realtime_notify
after insert or update or delete on public.errand_messages
for each row execute function public.errand_messages_realtime_notify();
