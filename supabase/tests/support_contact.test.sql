-- F7.4 — support phone and Facebook link: ops sets them, anyone reads them (20251226090000). Run with: pnpm test:db
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

-- a1: admin · u1: a signed-in customer
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at) values
  ('00000000-0000-4000-8000-0000000054a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990005401', now()),
  ('00000000-0000-4000-8000-0000000054c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990005402', now());
update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-0000000054a1';

-- 1. Privileges ------------------------------------------------------------------------------------------------
select ok(has_function_privilege('anon', 'public.support_contact()', 'execute')
          and has_function_privilege('authenticated', 'public.support_contact()', 'execute'),
  'anyone may read the support contact, signed in or not');
select ok(not has_table_privilege('anon', 'public.payment_settings', 'select'),
  'but anon still can''t read payment_settings');
select ok(not has_function_privilege('anon', 'public.admin_set_support_contact(uuid, text, text)', 'execute')
          and not has_function_privilege('authenticated', 'public.admin_set_support_contact(uuid, text, text)', 'execute')
          and has_function_privilege('service_role', 'public.admin_set_support_contact(uuid, text, text)', 'execute'),
  'only the admin server sets it');
select is((select count(*)::int from information_schema.columns
           where table_schema = 'public' and table_name = 'payment_settings' and column_name like 'support_%'), 2,
  'payment_settings has the two support columns');
select is(pg_get_function_result('public.support_contact()'::regprocedure), 'TABLE(phone text, facebook_url text)',
  'support_contact returns the phone and link only');
select ok((select p.prosrc !~* 'gcash|topup|credit|new_customer|wrong_pin' from pg_proc as p where p.oid = 'public.support_contact()'::regprocedure),
  'support_contact reads no other settings');

-- 2. Ops sets it -----------------------------------------------------------------------------------------------
select throws_ok($$select public.admin_set_support_contact('00000000-0000-4000-8000-0000000054c1', '09171234567', null)$$,
  '42501', null, 'a non-admin is refused');
select throws_like($$select public.admin_set_support_contact('00000000-0000-4000-8000-0000000054a1', '0917123', null)$$,
  '%11 digits starting with 09%', 'a short phone is refused');
select throws_like($$select public.admin_set_support_contact('00000000-0000-4000-8000-0000000054a1', '+639171234567', null)$$,
  '%11 digits starting with 09%', 'a +63 phone is refused (stored as 09…)');
select throws_like($$select public.admin_set_support_contact('00000000-0000-4000-8000-0000000054a1', null, 'https://evil.example/norte')$$,
  '%Facebook link%', 'a non-Facebook link is refused');
select throws_like($$select public.admin_set_support_contact('00000000-0000-4000-8000-0000000054a1', null, 'http://facebook.com/norte')$$,
  '%Facebook link%', 'an http link is refused');
select throws_like($$select public.admin_set_support_contact('00000000-0000-4000-8000-0000000054a1', null, 'https://facebook.com.evil.example/x')$$,
  '%Facebook link%', 'a look-alike host is refused');
select throws_like($$select public.admin_set_support_contact('00000000-0000-4000-8000-0000000054a1', null, 'javascript:alert(1)')$$,
  '%Facebook link%', 'a javascript: link is refused');
select throws_like($$select public.admin_set_support_contact('00000000-0000-4000-8000-0000000054a1', null, 'https://facebook.com@evil.example/')$$,
  '%Facebook link%', 'the userinfo trick is refused');
select throws_like($$select public.admin_set_support_contact('00000000-0000-4000-8000-0000000054a1', null, 'https://m.me.evil.example/x')$$,
  '%Facebook link%', 'an m.me look-alike is refused');
select throws_like($$select public.admin_set_support_contact('00000000-0000-4000-8000-0000000054a1', null, 'https://facebook.com/nor te')$$,
  '%Facebook link%', 'a link with a space is refused');
select throws_like($$select public.admin_set_support_contact('00000000-0000-4000-8000-0000000054a1', null, 'https://facebook.com/')$$,
  '%Facebook link%', 'a bare host is refused');
select throws_like($$select public.admin_set_support_contact('00000000-0000-4000-8000-0000000054a1', null, 'https://facebook.com/ x')$$,
  '%Facebook link%', 'a link with a non-ASCII space is refused');
select throws_like($$select public.admin_set_support_contact('00000000-0000-4000-8000-0000000054a1', null, 'https://facebook.com/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')$$,
  '%Facebook link%', 'a link over 200 characters is refused');
select throws_ok($$update public.payment_settings set support_facebook_url = 'javascript:alert(1)' where id$$,
  '23514', null, 'the table itself refuses a bad link, whatever writes it');
select throws_ok($$update public.payment_settings set support_phone = '+639171234567' where id$$,
  '23514', null, 'the table itself refuses a bad phone');

select lives_ok($$select public.admin_set_support_contact('00000000-0000-4000-8000-0000000054a1', '0917-123 4567', ' https://m.me/norteph ')$$,
  'ops sets a phone (spaces and dashes allowed) and a Messenger link');

-- 3. Anyone reads it ------------------------------------------------------------------------------------------
set local role anon;
select results_eq($$select phone, facebook_url from public.support_contact()$$,
  $$values ('09171234567'::text, 'https://m.me/norteph'::text)$$,
  'before sign-in the app reads the cleaned-up values');
select throws_ok($$select support_phone from public.payment_settings$$, '42501', null,
  'anon reading payment_settings directly is still refused');
reset role;

select lives_ok($$select public.admin_set_support_contact('00000000-0000-4000-8000-0000000054a1', '', '  ')$$,
  'blank values clear both');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000054c1","role":"authenticated"}', true);
select results_eq($$select phone, facebook_url from public.support_contact()$$,
  $$values (null::text, null::text)$$,
  'with nothing set it returns one row of nulls, so the app shows no button');
reset role;

select * from finish();
rollback;
