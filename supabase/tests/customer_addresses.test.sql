-- F1.2 / ADR-023 customer saved places — run with: pnpm test:db
-- Rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at) values
  ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000031', now()),
  ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000032', now());

create function pg_temp.act_as(p_id text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.act_as(text) to public;

set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-0000000000f1');

-- 1. Saving -----------------------------------------------------------------
select is(
  (select zone_id is not null and location is not null
   from public.save_customer_address('Poblacion', 'Beside the plaza church', 'home', 124.0, 11.05)),
  true, 'a point inside Bogo keeps its location and zone');
select is(
  (select location is null and zone_id is null
   from public.save_customer_address('Outside', 'Somewhere far from Bogo', 'work', 125.5, 11.05)),
  true, 'a point outside every zone is dropped, not rejected');
select is(
  (select count(*)::int from public.customer_addresses where is_default),
  1, 'only the newest place is the default');
select throws_ok(
  $$select public.save_customer_address('Poblacion', 'Plaza', 'home', 124.0, null)$$,
  'P0001', null, 'a point needs both coordinates');
select throws_ok(
  $$select public.save_customer_address('P', 'Beside the plaza church')$$,
  '23514', null, 'a barangay name is required');
select throws_ok(
  $$select public.save_customer_address('Poblacion', 'Beside the plaza church', 'bogus')$$,
  '23514', null, 'labels are home, work or other');
select is(public.customer_zone_at(124.0, 11.05), 'bogo-city', 'zone lookup finds Bogo');
select is(public.customer_zone_at(125.5, 11.05), null, 'zone lookup outside every zone');

-- 2. Only through the RPC; each customer sees their own -------------------------
select throws_ok(
  $$insert into public.customer_addresses (user_id, barangay, landmark, zone_id) values ('00000000-0000-4000-8000-0000000000f1', 'Poblacion', 'Beside the plaza', null)$$,
  '42501', null, 'no direct inserts');
select throws_ok(
  $$update public.customer_addresses set zone_id = null$$,
  '42501', null, 'no direct updates');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000f2');
select is((select count(*)::int from public.customer_addresses), 0, 'another customer sees none of them');
select lives_ok($$delete from public.customer_addresses$$, 'delete runs');
select pg_temp.act_as('00000000-0000-4000-8000-0000000000f1');
select is((select count(*)::int from public.customer_addresses), 2, 'and cannot delete them');
select lives_ok($$delete from public.customer_addresses where label = 'work'$$, 'the owner can delete a place');
select is((select count(*)::int from public.customer_addresses), 1, 'the owner''s delete took effect');

-- 3. Signed out ----------------------------------------------------------------
reset role;
set local role anon;
select throws_ok($$select public.save_customer_address('Poblacion', 'Beside the plaza church')$$, '42501', null, 'anon cannot save');
select throws_ok($$select public.customer_zone_at(124.0, 11.05)$$, '42501', null, 'anon cannot look up zones');
select throws_ok($$select * from public.customer_addresses$$, '42501', null, 'anon cannot read places');

reset role;
select * from finish();
rollback;
