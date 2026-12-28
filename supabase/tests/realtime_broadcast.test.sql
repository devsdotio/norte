-- Live updates through private Broadcast on user:<uid> (20260112090000, ADR-067).
-- Run with: pnpm test:db (or scripts/test-db-hosted.mjs, rolled back)
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

-- 6701: customer · 6702: rider · 6703: second rider · 6704: someone else
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at) values
  ('00000000-0000-4000-8000-000000006701', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990006701', now()),
  ('00000000-0000-4000-8000-000000006702', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990006702', now()),
  ('00000000-0000-4000-8000-000000006703', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990006703', now()),
  ('00000000-0000-4000-8000-000000006704', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990006704', now());

create function pg_temp.events(p_user text, p_event text, p_errand text) returns int language sql as $$
  select count(*)::int from realtime.messages
  where topic = 'user:' || p_user and event = p_event and extension = 'broadcast' and private
    and payload ->> 'errand_id' = p_errand
$$;

-- 1. Errands: the customer hears about their order ------------------------------------------------
insert into public.errands (id, zone_id, customer_id, kind, status, settlement_mode, description, dropoff_landmark)
select '00000000-0000-4000-8000-0000000067e1', z.id, '00000000-0000-4000-8000-000000006701', 'pabili', 'awaiting_rider',
  'rider_fronts_cod', 'broadcast test errand', 'Plaza'
from public.service_zones as z where z.slug = 'bogo-city';
select is(pg_temp.events('00000000-0000-4000-8000-000000006701', 'errand', '00000000-0000-4000-8000-0000000067e1'), 1,
  'a new order is sent to its customer');
select ok((select payload - 'id' = jsonb_build_object('errand_id', '00000000-0000-4000-8000-0000000067e1') from realtime.messages
           where topic = 'user:00000000-0000-4000-8000-000000006701' order by inserted_at desc limit 1),
  'the event carries only the errand id (plus Realtime''s own message id), never row data');

-- A rider is picked: customer and rider both hear.
update public.errands set rider_id = '00000000-0000-4000-8000-000000006702' where id = '00000000-0000-4000-8000-0000000067e1';
select is(pg_temp.events('00000000-0000-4000-8000-000000006702', 'errand', '00000000-0000-4000-8000-0000000067e1'), 1,
  'the picked rider hears');
select is(pg_temp.events('00000000-0000-4000-8000-000000006701', 'errand', '00000000-0000-4000-8000-0000000067e1'), 2,
  'and the customer hears again');

-- Re-picked: the new rider and the rider it was taken from both hear (postgres_changes missed the old one).
update public.errands set rider_id = '00000000-0000-4000-8000-000000006703' where id = '00000000-0000-4000-8000-0000000067e1';
select is(pg_temp.events('00000000-0000-4000-8000-000000006703', 'errand', '00000000-0000-4000-8000-0000000067e1'), 1,
  'the new rider hears');
select is(pg_temp.events('00000000-0000-4000-8000-000000006702', 'errand', '00000000-0000-4000-8000-0000000067e1'), 2,
  'and so does the rider it was taken from');

-- Updates nobody sees send nothing: a write that changes nothing, and the fee-quote stamp alone.
update public.errands set description = description where id = '00000000-0000-4000-8000-0000000067e1';
update public.errands set rider_fees_quoted_at = now() where id = '00000000-0000-4000-8000-0000000067e1';
select is(pg_temp.events('00000000-0000-4000-8000-000000006701', 'errand', '00000000-0000-4000-8000-0000000067e1'), 3,
  'a no-op update and the fee-quote stamp send nothing');

-- A cron-style bulk update sends one event per person per errand, in one statement.
update public.errands set description = 'bulk' where id = '00000000-0000-4000-8000-0000000067e1';
select is(pg_temp.events('00000000-0000-4000-8000-000000006701', 'errand', '00000000-0000-4000-8000-0000000067e1'), 4,
  'a real change still reaches the customer');

-- Nobody else hears anything.
select is((select count(*)::int from realtime.messages where topic = 'user:00000000-0000-4000-8000-000000006704'), 0,
  'someone else hears nothing');

-- 2. Chat messages: sender and recipient ---------------------------------------------------------
insert into public.errand_messages (errand_id, sender_id, recipient_id, client_id, body)
values ('00000000-0000-4000-8000-0000000067e1', '00000000-0000-4000-8000-000000006703',
  '00000000-0000-4000-8000-000000006701', '00000000-0000-4000-8000-0000000067d1', 'On my way');
select is(pg_temp.events('00000000-0000-4000-8000-000000006701', 'message', '00000000-0000-4000-8000-0000000067e1'), 1,
  'the recipient hears about a new message');
select is(pg_temp.events('00000000-0000-4000-8000-000000006703', 'message', '00000000-0000-4000-8000-0000000067e1'), 1,
  'and so does the sender');

-- 3. Who may join, and what the policy shows -----------------------------------------------------
create function pg_temp.visible_as(p_user text, p_topic text) returns int language plpgsql as $$
declare n int;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform set_config('realtime.topic', p_topic, true);
  set local role authenticated;
  select count(*)::int into n from realtime.messages;
  reset role;
  return n;
end $$;
-- A row put on purpose on the second rider's topic: they can see it, the customer cannot.
select public.realtime_notify_users(array['00000000-0000-4000-8000-000000006702'::uuid], 'errand', '00000000-0000-4000-8000-0000000067e9');
select is(pg_temp.visible_as('00000000-0000-4000-8000-000000006702', 'user:00000000-0000-4000-8000-000000006702'),
  (select count(*)::int from realtime.messages where topic = 'user:00000000-0000-4000-8000-000000006702'),
  'a user can join their own topic and sees every event on it');
select is(pg_temp.visible_as('00000000-0000-4000-8000-000000006701', 'user:00000000-0000-4000-8000-000000006702'), 0,
  'a user cannot join someone else''s topic');
select is(
  pg_temp.visible_as('00000000-0000-4000-8000-000000006701', 'user:00000000-0000-4000-8000-000000006701'),
  (select count(*)::int from realtime.messages where topic = 'user:00000000-0000-4000-8000-000000006701' and extension = 'broadcast'),
  'and on their own topic sees only their own events');
select is(pg_temp.visible_as('00000000-0000-4000-8000-000000006704', 'user:00000000-0000-4000-8000-000000006701'), 0,
  'someone else sees none of them');

create function pg_temp.insert_as(p_user text, p_topic text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform set_config('realtime.topic', p_topic, true);
  set local role authenticated;
  insert into realtime.messages (topic, extension, event, payload, private)
  values (p_topic, 'broadcast', 'errand', '{"errand_id":"x"}', true);
end $$;
select throws_ok($$select pg_temp.insert_as('00000000-0000-4000-8000-000000006701', 'user:00000000-0000-4000-8000-000000006701')$$,
  '42501', null, 'a user cannot send events, not even on their own topic');
reset role;

-- 4. Never fails the write -----------------------------------------------------------------------
select lives_ok($$select public.realtime_notify_users(array[null::uuid], 'errand', gen_random_uuid())$$,
  'a null user is skipped');
select ok(not has_function_privilege('authenticated', 'public.realtime_notify_users(uuid[], text, uuid)', 'EXECUTE'),
  'apps cannot send these events');
select ok(not has_function_privilege('anon', 'public.realtime_notify_users(uuid[], text, uuid)', 'EXECUTE'),
  'nor can anyone signed out');

select * from finish();
rollback;
