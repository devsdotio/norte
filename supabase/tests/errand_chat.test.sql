-- F5.5 — in-errand chat (20251212090000, ADR-038): who can write and read, closed threads, retries, the rate limit,
-- photos, unread counts, push and reports. RISK_SCENARIOS P8, P9, U6. Run with: pnpm test:db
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

-- create_errand is service_role only (ADR-031); this wrapper runs it as service_role for the acting customer.
create function pg_temp.create_errand(p_desc text) returns public.errands language sql security definer as $w$
  select public.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 10000, 'Plaza', p_desc, null, null, null, false);
$w$;
alter function pg_temp.create_errand(text) owner to service_role;
grant execute on function pg_temp.create_errand(text) to public;

-- c1, c2: customers · d1: the picked rider · d2: another rider · a1: admin
create function pg_temp.u(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000018' || p)::uuid
$$;
grant execute on function pg_temp.u(text) to public;
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at)
select pg_temp.u(x.k), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', x.phone, now()
from (values ('c1', '639990001801'), ('c2', '639990001802'), ('d1', '639990001803'), ('d2', '639990001804'),
             ('a1', '639990001805')) as x (k, phone);
update public.profiles set display_name = 'Chat Customer' where id = pg_temp.u('c1');
update public.profiles set display_name = 'Chat Rider' where id = pg_temp.u('d1');
select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
update public.profiles set role = 'admin' where id = pg_temp.u('a1');
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values
  (pg_temp.u('d1'), 2, 'approved'), (pg_temp.u('d2'), 2, 'approved');
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason) values
  (pg_temp.u('d1'), 'adjustment', 100000, pg_temp.u('d1'), 'test fixture credit'),
  (pg_temp.u('d2'), 'adjustment', 100000, pg_temp.u('d2'), 'test fixture credit');

create function pg_temp.as_(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.as_(text) to public;
create function pg_temp.eid(p_desc text) returns uuid language sql security definer as
  'select id from public.errands where description = p_desc';
grant execute on function pg_temp.eid(text) to public;
create function pg_temp.mid(p_body text) returns bigint language sql security definer as
  'select id from public.errand_messages where body = p_body';
grant execute on function pg_temp.mid(text) to public;
create function pg_temp.report_id() returns uuid language sql security definer as
  'select id from public.errand_message_reports limit 1';
grant execute on function pg_temp.report_id() to public;
create function pg_temp.pushes(p text) returns int language sql security definer as
  $$select count(*)::int from public.push_outbox where kind = 'message' and recipient_id = pg_temp.u(p)$$;
grant execute on function pg_temp.pushes(text) to public;

-- 1. Nobody writes before the rider accepts ------------------------------------------------
set local role authenticated;
select pg_temp.as_('d1');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select public.rider_update_declared_cash(150000);
select pg_temp.as_('c1');
select pg_temp.create_errand('chat main');
select throws_like(
  $$select public.send_errand_message(pg_temp.eid('chat main'), gen_random_uuid(), 'hello?')$$,
  '%once the rider accepts%', 'no messages before a rider is picked');
select public.customer_select_rider(pg_temp.eid('chat main'), pg_temp.u('d1'));
select throws_like(
  $$select public.send_errand_message(pg_temp.eid('chat main'), gen_random_uuid(), 'hello?')$$,
  '%once the rider accepts%', 'no messages while the rider has not confirmed');
select is((select count(*)::int from public.errand_threads('customer')), 0, 'no thread before the rider accepts');

-- 2. Both sides write once accepted ---------------------------------------------------------
select pg_temp.as_('d1');
select public.rider_accept_errand(pg_temp.eid('chat main'));
select is((select is_open from public.errand_threads('rider')), true, 'the thread is open on accept, before any message');
select is((select other_name from public.errand_threads('rider')), 'Chat Customer', 'the rider sees the customer''s name');
select is(
  (select sender_id from public.send_errand_message(pg_temp.eid('chat main'), '00000000-0000-4000-8000-00000000aa01', '  On my way  ')),
  pg_temp.u('d1'), 'the rider writes');
select is((select body from public.errand_messages where id = pg_temp.mid('On my way')), 'On my way', 'the text is trimmed');
select is((select recipient_id from public.errand_messages where id = pg_temp.mid('On my way')), pg_temp.u('c1'),
  'it goes to the errand''s customer');

-- The reply was lost and the app sends it again.
select is(
  (select id from public.send_errand_message(pg_temp.eid('chat main'), '00000000-0000-4000-8000-00000000aa01', 'On my way')),
  pg_temp.mid('On my way'), 'a retry returns the first message');
select is((select count(*)::int from public.errand_messages), 1, 'a retry does not send twice');

select pg_temp.as_('c1');
select is((select unread from public.errand_threads('customer')), 1, 'the customer has one unread');
select is((select last_body from public.errand_threads('customer')), 'On my way', 'the list shows the last message');
select is((select other_name from public.errand_threads('customer')), null, 'the customer does not get the rider''s name');
select is((select count(*)::int from public.errand_threads('rider')), 0, 'the customer''s rider side lists nothing');
select lives_ok(
  $$select public.send_errand_message(pg_temp.eid('chat main'), '00000000-0000-4000-8000-00000000bb01', 'Salamat!')$$,
  'the customer writes back');

-- 3. What is refused -----------------------------------------------------------------------
select throws_like($$select public.send_errand_message(pg_temp.eid('chat main'), gen_random_uuid(), '   ')$$,
  '%Write a message%', 'an empty message is refused');
select throws_like($$select public.send_errand_message(pg_temp.eid('chat main'), gen_random_uuid(), repeat('a', 1001))$$,
  '%1,000 characters%', 'over 1,000 characters is refused');
select lives_ok($$select public.send_errand_message(pg_temp.eid('chat main'), gen_random_uuid(), repeat('a', 1000))$$,
  'exactly 1,000 characters is fine');
select throws_ok($$insert into public.errand_messages (errand_id, sender_id, recipient_id, client_id, body)
  values (pg_temp.eid('chat main'), pg_temp.u('c1'), pg_temp.u('d1'), gen_random_uuid(), 'direct')$$,
  '42501', null, 'no direct inserts');
select throws_ok($$update public.errand_messages set body = 'changed'$$, '42501', null, 'no edits');
select throws_ok($$delete from public.errand_messages$$, '42501', null, 'no deletes');
select throws_ok($$select public.errand_threads('admin')$$, '22023', null, 'the side must be customer or rider');

-- 4. Nobody else --------------------------------------------------------------------------
select pg_temp.as_('c2');
select is((select count(*)::int from public.errand_messages), 0, 'another customer reads nothing');
select throws_like($$select public.send_errand_message(pg_temp.eid('chat main'), gen_random_uuid(), 'hi')$$,
  '%errand not found%', 'another customer cannot write');
select throws_like($$select public.report_errand_message(pg_temp.mid('On my way'), 'other')$$,
  '%message not found%', 'another customer cannot report');
select is(public.mark_errand_messages_read(pg_temp.eid('chat main'), 9223372036854775807), 0,
  'another customer marks nothing read');
select pg_temp.as_('d2');
select is((select count(*)::int from public.errand_messages), 0, 'another rider reads nothing');
select throws_like($$select public.send_errand_message(pg_temp.eid('chat main'), gen_random_uuid(), 'hi')$$,
  '%errand not found%', 'another rider cannot write');
reset role;
set local role anon;
select throws_ok($$select count(*) from public.errand_messages$$, '42501', null, 'signed out: no reads');
select throws_ok($$select public.send_errand_message(pg_temp.eid('chat main'), gen_random_uuid(), 'hi')$$,
  '42501', null, 'signed out: no writes');
reset role;

-- 5. Read marks ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_('c1');
select is(public.mark_errand_messages_read(pg_temp.eid('chat main'), pg_temp.mid('On my way') - 1), 0,
  'messages newer than the ones on screen stay unread');
select is(public.mark_errand_messages_read(pg_temp.eid('chat main'), pg_temp.mid('On my way')), 1, 'seen messages are marked');
select is((select unread from public.errand_threads('customer')), 0, 'nothing left unread');
select ok((select read_at is null from public.errand_messages where body = 'Salamat!'), 'their own message is not marked by them');

-- 6. Push: the other person, no text, one a minute while unread ----------------------------
reset role;
select is(pg_temp.pushes('c1'), 1, 'the customer gets one push');
select is(
  (select data from public.push_outbox where kind = 'message' and recipient_id = pg_temp.u('c1')),
  jsonb_build_object('errandId', pg_temp.eid('chat main'), 'errandKind', 'pabili', 'side', 'customer'),
  'the push carries the errand and the side, never the text');
select is(pg_temp.pushes('d1'), 1, 'two quick messages ring the rider once');
set local role authenticated;
select pg_temp.as_('d1');
select public.mark_errand_messages_read(pg_temp.eid('chat main'), 9223372036854775807);
select pg_temp.as_('c1');
select public.send_errand_message(pg_temp.eid('chat main'), gen_random_uuid(), 'one more thing');
reset role;
select is(pg_temp.pushes('d1'), 2, 'once read, the next message rings again');
select is((select data ->> 'side' from public.push_outbox where kind = 'message' and recipient_id = pg_temp.u('d1') limit 1),
  'rider', 'the rider''s push opens the rider side');

-- 7. Photos -------------------------------------------------------------------------------
create function pg_temp.path(p_file text) returns text language sql security definer as
  $$select pg_temp.eid('chat main')::text || '/' || p_file$$;
grant execute on function pg_temp.path(text) to public;
set local role authenticated;
select pg_temp.as_('d1');
select lives_ok($$insert into storage.objects (bucket_id, name, owner_id, metadata)
  values ('errand-chat', pg_temp.path('shelf.jpg'), pg_temp.u('d1')::text, '{"mimetype":"image/jpeg"}')$$,
  'the rider uploads a photo');
select throws_like(
  $$select public.send_errand_message(pg_temp.eid('chat main'), gen_random_uuid(), null, pg_temp.path('missing.jpg'))$$,
  '%didn''t upload%', 'a photo that isn''t there is refused');
select throws_ok(
  $$select public.send_errand_message(pg_temp.eid('chat main'), gen_random_uuid(), null, gen_random_uuid()::text || '/x.jpg')$$,
  '22023', null, 'a photo from another folder is refused');
select lives_ok(
  $$select public.send_errand_message(pg_temp.eid('chat main'), gen_random_uuid(), null, pg_temp.path('shelf.jpg'))$$,
  'a photo alone is a message');
select pg_temp.as_('c1');
select is((select count(*)::int from storage.objects where bucket_id = 'errand-chat'), 1, 'the customer opens the photo');
select is((select last_has_photo from public.errand_threads('customer')), true, 'the list says it is a photo');
select throws_like(
  $$select public.send_errand_message(pg_temp.eid('chat main'), gen_random_uuid(), null, pg_temp.path('shelf.jpg'))$$,
  '%didn''t upload%', 'someone else''s photo can''t be sent as your own');
select pg_temp.as_('d2');
select is((select count(*)::int from storage.objects where bucket_id = 'errand-chat'), 0, 'another rider can''t open it');
select throws_ok($$insert into storage.objects (bucket_id, name, owner_id)
  values ('errand-chat', pg_temp.path('no.jpg'), pg_temp.u('d2')::text)$$,
  '42501', null, 'another rider can''t upload to the thread');

-- 8. Reports ------------------------------------------------------------------------------
select pg_temp.as_('c1');
select throws_ok($$select public.report_errand_message(pg_temp.mid('On my way'), 'boring')$$, '22023', null,
  'the reason must be one of ours');
select throws_like($$select public.report_errand_message(pg_temp.mid('Salamat!'), 'other')$$, '%message not found%',
  'you can''t report your own message');
select lives_ok($$select public.report_errand_message(pg_temp.mid('On my way'), 'harassment', ' rude ')$$,
  'the recipient reports a message');
select throws_like($$select public.report_errand_message(pg_temp.mid('On my way'), 'other')$$, '%already reported%',
  'once per message');
select is((select status from public.errand_message_reports), 'open', 'the reporter sees it was reported');
select throws_ok($$select review_note from public.errand_message_reports$$, '42501', null,
  'ops'' note stays with ops');
select pg_temp.as_('d1');
select is((select count(*)::int from public.errand_message_reports), 0, 'the reported person isn''t told');
reset role;
set local role service_role;
select throws_ok($$select public.admin_errand_messages(pg_temp.u('c2'), pg_temp.eid('chat main'))$$, '42501', null,
  'reading a thread as ops needs an admin');
select is(
  (select array_agg(sender_side order by id) from public.admin_errand_messages(pg_temp.u('a1'), pg_temp.eid('chat main'))
    where body in ('On my way', 'Salamat!')),
  array['rider', 'customer'], 'ops sees who wrote what');
select is(
  (select report_status from public.admin_errand_messages(pg_temp.u('a1'), pg_temp.eid('chat main')) where body = 'On my way'),
  'open', 'ops sees which message was reported');
select throws_ok($$select public.admin_review_message_report(pg_temp.u('c2'), pg_temp.report_id())$$, '42501', null,
  'reviewing needs an admin');
select is((select status from public.admin_review_message_report(pg_temp.u('a1'), pg_temp.report_id(), 'Called them')),
  'reviewed', 'an admin closes the report');
select throws_like($$select public.admin_review_message_report(pg_temp.u('a1'), pg_temp.report_id())$$,
  '%already reviewed%', 'once only');
select throws_ok($$update public.errand_message_reports set status = 'open'$$, '42501', null,
  'the service role can''t rewrite reports');
reset role;

-- 9. Rate limit ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_('d1');
do $$
begin
  -- The rider has sent 2 so far.
  for i in 1..18 loop
    perform public.send_errand_message(pg_temp.eid('chat main'), gen_random_uuid(), 'line ' || i);
  end loop;
end $$;
select throws_like($$select public.send_errand_message(pg_temp.eid('chat main'), gen_random_uuid(), 'line 21')$$,
  '%too fast%', 'the 21st message within a minute is refused');
select pg_temp.as_('c1');
select lives_ok($$select public.send_errand_message(pg_temp.eid('chat main'), gen_random_uuid(), 'still here')$$,
  'the other person is not limited by it');

-- 10. Closed when the errand ends ----------------------------------------------------------
select pg_temp.as_('d1');
select public.rider_advance_errand(pg_temp.eid('chat main'), 'purchasing');
select pg_temp.ops_cancel(pg_temp.eid('chat main'));
select pg_temp.as_('c1');
select throws_like($$select public.send_errand_message(pg_temp.eid('chat main'), gen_random_uuid(), 'why?')$$,
  '%chat is closed%', 'no messages after a cancel');
select throws_ok($$insert into storage.objects (bucket_id, name, owner_id)
  values ('errand-chat', pg_temp.path('late.jpg'), pg_temp.u('c1')::text)$$,
  '42501', null, 'no uploads after a cancel');
select is(
  (select body from public.send_errand_message(pg_temp.eid('chat main'), '00000000-0000-4000-8000-00000000bb01', 'Salamat!')),
  'Salamat!', 'a late retry of a message that did go through still succeeds');
select is((select is_open from public.errand_threads('customer')), false, 'the thread stays, closed');
select ok((select count(*) > 0 from public.errand_messages), 'and can still be read');
select lives_ok($$select public.report_errand_message(pg_temp.mid('line 1'), 'other')$$, 'and reported');
reset role;

-- An admin who took part in the errand can't read it as ops (they would see who reported them).
select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
update public.profiles set role = 'admin' where id = pg_temp.u('d1');
set local role service_role;
select throws_like($$select public.admin_errand_messages(pg_temp.u('d1'), pg_temp.eid('chat main'))$$,
  '%part of%', 'an admin cannot read an errand they are part of');
reset role;

-- 11. Realtime ----------------------------------------------------------------------------
select ok(
  exists (select 1 from pg_catalog.pg_publication_tables
          where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'errand_messages'),
  'errand_messages is published to Realtime');
select ok(
  not exists (select 1 from pg_catalog.pg_publication_tables
              where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'errand_message_reports'),
  'reports are not');

select * from finish();
rollback;
