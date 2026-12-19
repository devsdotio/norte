-- F5.6 part 2 — push notifications (ADR-032, migration 20251211090000). Run with: pnpm test:db
-- Who gets which push (push_outbox rows queued by triggers), device tokens (owner-only, moved by RPC
-- when another account signs in on the phone), and the send path (pg_net call only when configured).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

-- Ops cancels for the rider (20251222090000: riders can't cancel a job). A dedicated admin, party to no errand.
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at)
values ('00000000-0000-4000-8000-00000000ad01', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  '639990009901', now());
update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-00000000ad01';
create function pg_temp.ops_cancel(p_errand uuid) returns public.errands language sql security definer as
  $o$select * from public.admin_cancel_errand('00000000-0000-4000-8000-00000000ad01', p_errand, 'Ops cancelled the job in this test')$o$;
grant execute on function pg_temp.ops_cancel(uuid) to public;

-- Hosted has real pushes, tokens and settings. Start empty; the rollback brings them back.
delete from public.push_outbox;
delete from public.push_tokens;
delete from public.push_settings;

-- create_errand is service_role only since 20251204180000 (ADR-031); same wrapper as other tests.
create function pg_temp.create_errand(
  p_zone_slug text, p_kind text, p_settlement_mode text, p_estimated_goods_centavos bigint,
  p_dropoff_landmark text, p_description text default null, p_category text default null,
  p_pickup_hint text default null, p_cargo_size text default null, p_requires_advance_payment boolean default false
) returns public.errands language sql security definer as $w$
  select public.create_errand(p_zone_slug, p_kind, p_settlement_mode, p_estimated_goods_centavos,
    p_dropoff_landmark, p_description, p_category, p_pickup_hint, p_cargo_size, p_requires_advance_payment);
$w$;
alter function pg_temp.create_errand(text, text, text, bigint, text, text, text, text, text, boolean) owner to service_role;
grant execute on function pg_temp.create_errand(text, text, text, bigint, text, text, text, text, text, boolean) to public;

insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at) values
  ('00000000-0000-4000-8000-0000000005c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000501', now()),
  ('00000000-0000-4000-8000-0000000005c2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000502', now()),
  ('00000000-0000-4000-8000-0000000005d1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000503', now()),
  ('00000000-0000-4000-8000-0000000005d2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000504', now());
-- c1, c2: customers · d1: the rider who gets picked · d2: a rider whose top-up and KYC are reviewed
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values
  ('00000000-0000-4000-8000-0000000005d1', 2, 'approved'),
  ('00000000-0000-4000-8000-0000000005d2', 2, 'pending');
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason)
select rp.profile_id, 'adjustment', 100000, rp.profile_id, 'test fixture credit'
from public.rider_profiles as rp
where rp.profile_id::text like '00000000-0000-4000-8000-%'
  and not exists (select 1 from public.rider_credit_ledger as l where l.rider_id = rp.profile_id);

create function pg_temp.act_as(p_id text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.act_as(text) to public;
-- Back to the database itself (cron, ops in the SQL editor): no auth.uid().
create function pg_temp.as_system() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
end $$;
grant execute on function pg_temp.as_system() to public;
create function pg_temp.eid(p_desc text) returns uuid language sql security definer as
  'select id from public.errands where description = p_desc';
grant execute on function pg_temp.eid(text) to public;
-- The pushes queued so far for one person, oldest first, as 'kind' or 'kind:errand description'.
create function pg_temp.pushes(p_id text) returns text[] language sql security definer as $$
  select coalesce(array_agg(
    o.kind || coalesce(':' || (select e.description from public.errands as e where e.id = (o.data ->> 'errandId')::uuid), '')
    order by o.id), '{}')
  from public.push_outbox as o where o.recipient_id = p_id::uuid;
$$;
grant execute on function pg_temp.pushes(text) to public;

-- 1. Shape and access ----------------------------------------------------------------------
select ok((select relrowsecurity from pg_catalog.pg_class where oid = 'public.push_tokens'::regclass), 'push_tokens has RLS on');
select ok((select relrowsecurity from pg_catalog.pg_class where oid = 'public.push_outbox'::regclass), 'push_outbox has RLS on');
select ok((select relrowsecurity from pg_catalog.pg_class where oid = 'public.push_settings'::regclass), 'push_settings has RLS on');
select ok(not has_table_privilege('authenticated', 'public.push_outbox', 'select'), 'apps cannot read the outbox');
select ok(not has_table_privilege('authenticated', 'public.push_settings', 'select'), 'apps cannot read the push settings');
select ok(not has_table_privilege('service_role', 'public.push_settings', 'select'), 'the service key cannot read the push secret either');
select ok(not has_table_privilege('authenticated', 'public.push_tokens', 'insert')
          and not has_table_privilege('authenticated', 'public.push_tokens', 'update')
          and not has_table_privilege('authenticated', 'public.push_tokens', 'delete'),
  'apps change device tokens only through the RPCs');
select ok(exists (select 1 from pg_catalog.pg_extension where extname = 'pg_net'), 'pg_net is installed');

-- 2. Device tokens ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000005c1');
select lives_ok($$select public.register_push_token('ExponentPushToken[phone-one-aaaaaaaa]', 'android')$$,
  'a customer registers their phone');
select lives_ok($$select public.register_push_token('ExponentPushToken[phone-one-aaaaaaaa]', 'android')$$,
  'registering the same phone again is fine (refreshes last_seen_at)');
select is((select count(*)::int from public.push_tokens), 1, 'the owner sees their one token');
select throws_ok($$select public.register_push_token('not-a-token', 'android')$$, '22023', null,
  'a malformed token is refused');
select throws_ok($$select public.register_push_token('ExponentPushToken[phone-two-bbbbbbbb]', 'windows')$$, '22023', null,
  'an unknown platform is refused');
select pg_temp.act_as('00000000-0000-4000-8000-0000000005c2');
select is((select count(*)::int from public.push_tokens), 0, 'another person cannot see that token');
-- c2 signs in on c1's phone: the token moves, so c1 stops getting pushes there.
select lives_ok($$select public.register_push_token('ExponentPushToken[phone-one-aaaaaaaa]', 'android')$$,
  'another account signing in on the same phone takes the token over');
select is((select count(*)::int from public.push_tokens), 1, 'the new account now owns it');
select pg_temp.act_as('00000000-0000-4000-8000-0000000005c1');
select is((select count(*)::int from public.push_tokens), 0, 'the previous owner no longer has it');
select lives_ok($$select public.unregister_push_token('ExponentPushToken[phone-one-aaaaaaaa]')$$,
  'unregistering a token you do not own does nothing (no error)');
select pg_temp.act_as('00000000-0000-4000-8000-0000000005c2');
select is((select count(*)::int from public.push_tokens), 1, '... and leaves the owner''s token in place');
select lives_ok($$select public.unregister_push_token('ExponentPushToken[phone-one-aaaaaaaa]')$$, 'sign-out removes the token');
select is((select count(*)::int from public.push_tokens), 0, 'the token is gone');
select lives_ok($$select public.register_push_token('ExponentPushToken[phone-c2-cccccccc]', 'ios')$$, 'c2 registers again (used below)');
-- At most 5 phones per account: a sixth pushes out the one seen longest ago (review: no unbounded tokens).
select pg_temp.act_as('00000000-0000-4000-8000-0000000005c1');
select public.register_push_token('ExponentPushToken[cap-' || n || '-aaaaaaaa]', 'android') from generate_series(1, 6) as n;
select is((select count(*)::int from public.push_tokens), 5, 'an account keeps at most 5 device tokens');
select is((select count(*)::int from public.push_tokens where token = 'ExponentPushToken[cap-1-aaaaaaaa]'), 0,
  'the token seen longest ago is the one dropped');
select public.unregister_push_token('ExponentPushToken[cap-' || n || '-aaaaaaaa]') from generate_series(2, 6) as n;
select is((select count(*)::int from public.push_tokens), 0, 'c1 has no tokens again (used below)');
select pg_temp.act_as('00000000-0000-4000-8000-0000000005c2');
reset role;
set local role anon;
select throws_ok($$select public.register_push_token('ExponentPushToken[anon-dddddddd]', 'android')$$,
  '42501', null, 'signed-out callers cannot register');
reset role;

-- 3. Errand pushes -----------------------------------------------------------------------------
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000005d1');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select public.rider_update_declared_cash(150000);

select pg_temp.act_as('00000000-0000-4000-8000-0000000005c1');
select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 10000, 'Plaza', 'push main');
select is(pg_temp.pushes('00000000-0000-4000-8000-0000000005c1'), '{}'::text[], 'creating an errand pushes nobody');
select public.customer_select_rider(pg_temp.eid('push main'), '00000000-0000-4000-8000-0000000005d1');
select is(pg_temp.pushes('00000000-0000-4000-8000-0000000005d1'), array['job_picked:push main'], 'the picked rider is told');
select is(pg_temp.pushes('00000000-0000-4000-8000-0000000005c1'), '{}'::text[], 'the customer who picked is not told about their own pick');

-- Decline: the customer hears the rider can't take it.
select pg_temp.act_as('00000000-0000-4000-8000-0000000005d1');
select public.rider_decline_errand(pg_temp.eid('push main'));
select is(pg_temp.pushes('00000000-0000-4000-8000-0000000005c1'), array['rider_unavailable:push main'],
  'a decline tells the customer to pick another rider');

-- Pick again, accept, shop, deliver.
select pg_temp.act_as('00000000-0000-4000-8000-0000000005c1');
select public.customer_select_rider(pg_temp.eid('push main'), '00000000-0000-4000-8000-0000000005d1');
select pg_temp.act_as('00000000-0000-4000-8000-0000000005d1');
select public.rider_accept_errand(pg_temp.eid('push main'));
select public.rider_advance_errand(pg_temp.eid('push main'), 'purchasing');
reset role;
select pg_temp.as_system();
-- Later steps need receipts and proof photos; the trigger only looks at the status change.
update public.errands set status = 'in_transit' where id = pg_temp.eid('push main');
update public.errands set status = 'delivered' where id = pg_temp.eid('push main');
select is(pg_temp.pushes('00000000-0000-4000-8000-0000000005c1'),
  array['rider_unavailable:push main', 'rider_accepted:push main', 'shopping:push main', 'on_the_way:push main', 'delivered:push main'],
  'the customer hears each step, once, in order');
select is(pg_temp.pushes('00000000-0000-4000-8000-0000000005d1'), array['job_picked:push main', 'job_picked:push main'],
  'the rider hears only about being picked (their own steps push nothing back to them)');
select is((select data ->> 'errandId' from public.push_outbox where kind = 'delivered'), pg_temp.eid('push main')::text,
  'an errand push carries the errand id for the tap');

-- A Padeliver pickup step reads "picking up", not "shopping".
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000005c1');
select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 10000, 'Plaza', 'push pickup');
reset role;
select pg_temp.as_system();
update public.errands set status = 'awaiting_confirm', rider_id = '00000000-0000-4000-8000-0000000005d1' where id = pg_temp.eid('push pickup');
update public.errands set status = 'confirmed' where id = pg_temp.eid('push pickup');
update public.errands set status = 'picking_up' where id = pg_temp.eid('push pickup');
select ok('picking_up:push pickup' = any(pg_temp.pushes('00000000-0000-4000-8000-0000000005c1')), 'picking up has its own push');
-- Finish it: a rider holds one active job at a time (errands_one_active_per_rider_idx).
update public.errands set status = 'delivered' where id = pg_temp.eid('push pickup');

-- Unanswered pick: the sweep (no auth.uid()) tells the customer.
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000005c1');
select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 10000, 'Plaza', 'push expire');
reset role;
select pg_temp.as_system();
update public.errands set status = 'awaiting_confirm', rider_id = '00000000-0000-4000-8000-0000000005d1' where id = pg_temp.eid('push expire');
update public.errands set status = 'awaiting_rider', rider_id = null where id = pg_temp.eid('push expire');
select ok('rider_unavailable:push expire' = any(pg_temp.pushes('00000000-0000-4000-8000-0000000005c1')),
  'an expired pick tells the customer too');

-- Cancels: the canceller is never pushed; the other side is.
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000005c2');
select pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 10000, 'Plaza', 'push customer cancels');
select public.customer_select_rider(pg_temp.eid('push customer cancels'), '00000000-0000-4000-8000-0000000005d1');
select public.customer_cancel_errand(pg_temp.eid('push customer cancels'));
select ok('job_cancelled:push customer cancels' = any(pg_temp.pushes('00000000-0000-4000-8000-0000000005d1')),
  'a customer cancel tells the picked rider');
select ok(not ('errand_cancelled:push customer cancels' = any(pg_temp.pushes('00000000-0000-4000-8000-0000000005c2'))),
  'the customer who cancelled is not told');
select public.customer_select_rider(
  (select id from pg_temp.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 10000, 'Plaza', 'push rider cancels')),
  '00000000-0000-4000-8000-0000000005d1');
select pg_temp.act_as('00000000-0000-4000-8000-0000000005d1');
select public.rider_accept_errand(pg_temp.eid('push rider cancels'));
-- Riders can't cancel (20251222090000): ops does, and both sides hear.
select pg_temp.as_system();
select pg_temp.ops_cancel(pg_temp.eid('push rider cancels'));
select ok('errand_cancelled:push rider cancels' = any(pg_temp.pushes('00000000-0000-4000-8000-0000000005c2')),
  'an ops cancel tells the customer');
select ok('job_cancelled:push rider cancels' = any(pg_temp.pushes('00000000-0000-4000-8000-0000000005d1')),
  'and tells the rider');
reset role;
-- Ops cancels a disputed errand: the rider still on it hears too.
select pg_temp.as_system();
update public.errands set status = 'awaiting_confirm', rider_id = '00000000-0000-4000-8000-0000000005d1' where id = pg_temp.eid('push expire');
update public.errands set status = 'confirmed' where id = pg_temp.eid('push expire');
update public.errands set status = 'disputed' where id = pg_temp.eid('push expire');
update public.errands set status = 'cancelled' where id = pg_temp.eid('push expire');
select ok('job_cancelled:push expire' = any(pg_temp.pushes('00000000-0000-4000-8000-0000000005d1')),
  'cancelling a disputed errand tells the rider');

-- 4. Top-ups and KYC (ops act in web-admin through the service key or the SQL editor) -------------
select pg_temp.as_system();
insert into public.rider_credit_topups (rider_id, amount_centavos, gcash_reference)
values ('00000000-0000-4000-8000-0000000005d2', 50000, '1234567890123'),
       ('00000000-0000-4000-8000-0000000005d2', 20000, '1234567890124');
select is(pg_temp.pushes('00000000-0000-4000-8000-0000000005d2'), '{}'::text[], 'asking for a top-up pushes nobody');
update public.rider_credit_topups set status = 'approved', reviewed_by = '00000000-0000-4000-8000-0000000005c1', reviewed_at = now()
where gcash_reference = '1234567890123';
update public.rider_credit_topups set status = 'rejected', reviewed_by = '00000000-0000-4000-8000-0000000005c1', reviewed_at = now(),
  review_note = 'Reference not found'
where gcash_reference = '1234567890124';
select is(pg_temp.pushes('00000000-0000-4000-8000-0000000005d2'), array['topup_approved', 'topup_rejected'],
  'the rider hears each top-up decision');
select is((select (data ->> 'amountCentavos')::bigint from public.push_outbox where kind = 'topup_approved'), 50000::bigint,
  'a top-up push carries the amount');

update public.rider_profiles set kyc_status = 'resubmit' where profile_id = '00000000-0000-4000-8000-0000000005d2';
update public.rider_profiles set kyc_status = 'approved' where profile_id = '00000000-0000-4000-8000-0000000005d2';
update public.rider_profiles set kyc_status = 'rejected' where profile_id = '00000000-0000-4000-8000-0000000005d2';
update public.rider_profiles set vehicle_tier = 3 where profile_id = '00000000-0000-4000-8000-0000000005d2';
select is(pg_temp.pushes('00000000-0000-4000-8000-0000000005d2'),
  array['topup_approved', 'topup_rejected', 'kyc_resubmit', 'kyc_approved', 'kyc_rejected'],
  'each KYC decision is pushed; other profile changes are not');

-- 5. Sending ---------------------------------------------------------------------------------------
-- Off until ops saves the function address and secret: rows wait, nothing is called.
select is((select count(*)::int from net.http_request_queue), 0, 'with no push settings, no HTTP call is queued');
select is(public.push_dispatch(), false, 'push_dispatch reports it is off');

insert into public.push_settings (function_url, auth_secret)
values ('https://example.invalid/functions/v1/send-push', 'test-secret-0123456789');
select is(public.push_dispatch(), true, 'with settings and waiting pushes, push_dispatch calls the function');
select is((select count(*)::int from net.http_request_queue where url = 'https://example.invalid/functions/v1/send-push'), 1,
  'one call is queued (pg_net sends it only if the transaction commits)');
select ok((select headers ->> 'Authorization' from net.http_request_queue order by id desc limit 1) = 'Bearer test-secret-0123456789',
  'the call carries the shared secret');
-- A new push queues a call by itself (statement trigger on push_outbox).
update public.rider_profiles set kyc_status = 'resubmit' where profile_id = '00000000-0000-4000-8000-0000000005d2';
select is((select count(*)::int from net.http_request_queue), 2, 'a new push calls the function (once per transaction)');
update public.rider_profiles set kyc_status = 'approved' where profile_id = '00000000-0000-4000-8000-0000000005d2';
select is((select count(*)::int from net.http_request_queue), 2, 'more pushes in the same transaction do not call it again');

-- A failed push call never blocks the change itself: the push waits in the outbox for the cron retry.
-- pg_net belongs to Supabase's admin role, so the test breaks our own push_dispatch instead (the call
-- the trigger guards), and restores it after.
-- As in a new transaction: the once-per-transaction flag is clear, so the trigger does try to call.
select set_config('norte.push_dispatched', '', true);
alter function public.push_dispatch() rename to push_dispatch_real;
-- One line on purpose: scripts/test-db-hosted.mjs refuses a file with a line starting `end;` (could be COMMIT).
create function public.push_dispatch() returns boolean language plpgsql set search_path = ''
  as $$ begin raise exception 'pg_net is gone'; end $$;
select lives_ok($$update public.rider_profiles set kyc_status = 'resubmit' where profile_id = '00000000-0000-4000-8000-0000000005d2'$$,
  'a KYC decision still saves when the push call fails');
select is((select kyc_status::text from public.rider_profiles where profile_id = '00000000-0000-4000-8000-0000000005d2'),
  'resubmit', '... the decision is kept');
select is((select kind from public.push_outbox order by id desc limit 1), 'kyc_resubmit', '... and its push is queued');
drop function public.push_dispatch();
alter function public.push_dispatch_real() rename to push_dispatch;

-- push_claim hands out each waiting push once, with the recipient's tokens; no device = done.
set local role service_role;
select is((select count(*)::int from public.push_claim(100) where kind = 'job_picked'), 0,
  'a recipient with no device gets nothing to send (d1 has no token)');
select is((select tokens from public.push_claim(100) where kind = 'job_cancelled'), null::text[],
  'claimed rows are not handed out twice');
reset role;
select is((select count(*)::int from public.push_outbox where kind = 'job_picked' and finished_at is null), 0,
  'pushes to people with no device are closed, not retried');
select is((select last_error from public.push_outbox where kind = 'job_picked' limit 1), 'no_device', '... marked no_device');

-- c2 has a token: their pushes come out with it, then push_finish closes them and drops dead tokens.
update public.push_outbox set claimed_until = null, finished_at = null, last_error = null
where recipient_id = '00000000-0000-4000-8000-0000000005c2';
set local role service_role;
create temp table claimed as select * from public.push_claim(100);
select ok((select bool_and(tokens = array['ExponentPushToken[phone-c2-cccccccc]']) from claimed), 'each claimed push carries the device tokens');
select ok((select count(*) from claimed) >= 1, 'c2''s cancel push is claimed');
select lives_ok($$select public.push_finish((select array_agg(id) from claimed), '{}'::bigint[], null, array['ExponentPushToken[phone-c2-cccccccc]'])$$,
  'push_finish records the result');
reset role;
select is((select count(*)::int from public.push_outbox where id in (select id from claimed) and finished_at is not null),
  (select count(*)::int from claimed), 'sent pushes are closed');
select is((select count(*)::int from public.push_tokens where token = 'ExponentPushToken[phone-c2-cccccccc]'), 0,
  'a token Expo reports as no longer registered is deleted');
set local role authenticated;
select throws_ok($$select public.push_claim(10)$$, '42501', null, 'apps cannot claim pushes');
reset role;

select * from finish();
rollback;
