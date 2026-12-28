// Writes the SQL that seeds the load-test users on the linked project (run with `supabase db query --linked`).
// Every user is tagged: phone 6399977xxxxx, name "Load Test …". Riders are made ready (approved KYC with
// placeholder document rows and no files, ₱1,000 credit, ₱1,500 declared cash, online in Bogo) by calling the
// same RPCs the app and admin call, impersonating each user through request.jwt.claims.
//   node scripts/loadtest/seed.sql.mjs <riders> <customers> [<first>] > seed.sql
const [riders = 150, customers = 850, first = 1] = process.argv.slice(2).map(Number);
export const PREFIX = "6399977";
const phone = (n) => PREFIX + String(n).padStart(5, "0");
const BOGO = { lng: 124.0057, lat: 11.0517 };

const sql = String.raw`
begin;
set local statement_timeout = 0;
create temp table lt_hash on commit drop as select extensions.crypt('${process.env.LT_PASSWORD}', extensions.gen_salt('bf', 6)) as h;

-- 1. Users (auth.users + identities); handle_new_user makes the profile.
insert into auth.users (instance_id, id, aud, role, phone, phone_confirmed_at, encrypted_password,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                        confirmation_token, recovery_token, email_change_token_new, email_change,
                        email_change_token_current, phone_change, phone_change_token, reauthentication_token)
select '00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', p, now(),
       (select h from lt_hash), '{"provider":"phone","providers":["phone"]}', '{}', now(), now(),
       '', '', '', '', '', '', '', '' -- Auth reads these as text: null breaks sign-in
from unnest(array[${["'" + phone(0) + "'", ...Array.from({ length: riders + customers }, (_, i) => "'" + phone(first + i) + "'")].join(",")}]) as p
where not exists (select 1 from auth.users u where u.phone = p);
insert into auth.identities (id, user_id, provider_id, provider, identity_data, created_at, updated_at, last_sign_in_at)
select gen_random_uuid(), u.id, u.id::text, 'phone', jsonb_build_object('sub', u.id::text, 'phone', u.phone), now(), now(), now()
from auth.users u
where u.phone like '${PREFIX}%' and not exists (select 1 from auth.identities i where i.user_id = u.id);

-- 2. The load-test admin (reviews KYC and adds credit).
update public.profiles set role = 'admin', display_name = 'Load Test Admin'
where id = (select id from auth.users where phone = '${phone(0)}');

do $lt$
declare
  v_admin uuid := (select id from auth.users where phone = '${phone(0)}');
  v_zone uuid := (select id from public.service_zones where slug = 'bogo-city');
  r record; k text; v_sub timestamptz; i int := 0;
begin
  -- 3. Customers: name + privacy consent, as the app's first screen does.
  for r in select u.id, u.phone from auth.users u join public.profiles p on p.id = u.id
           where u.phone between '${phone(first + riders)}' and '${phone(first + riders + customers - 1)}'
             and p.customer_privacy_version is null loop
    perform set_config('request.jwt.claims', json_build_object('sub', r.id, 'role', 'authenticated')::text, true);
    perform public.customer_complete_profile('Load Test Customer', '2026-12-05');
  end loop;

  -- 4. Riders: register → KYC → approved → credit → cash → online at a spot spread over central Bogo.
  for r in select u.id, u.phone from auth.users u
           where u.phone between '${phone(first)}' and '${phone(first + riders - 1)}'
             and not exists (select 1 from public.rider_profiles rp where rp.profile_id = u.id and rp.kyc_status = 'approved') loop
    i := i + 1;
    perform set_config('request.jwt.claims', json_build_object('sub', r.id, 'role', 'authenticated')::text, true);
    perform public.rider_register(2::smallint);
    perform public.rider_accept_kyc_consent('2026-12-01');
    perform public.rider_save_identity('Load', null, 'Test ' || translate(right(r.phone, 5), '0123456789', 'abcdefghij'),
      '1990-01-01'::date, 'philsys', 'LT' || r.phone);
    perform public.rider_save_vehicle('LT ' || right(r.phone, 5), 'OR1', 'CR1', 'Honda', 'Click', 'Black', null, null, null,
      'N01-' || right(r.phone, 8), '2031-01-01'::date);
    foreach k in array public.rider_required_kyc_kinds(2::smallint) loop
      perform public.kyc_record_upload(r.id, k, r.id || '/loadtest-' || k || '.jpg', md5(r.id::text || k) || md5(k || r.id::text));
    end loop;
    perform public.rider_submit_kyc();
    select kyc_submitted_at into v_sub from public.rider_profiles where profile_id = r.id;
    foreach k in array public.rider_required_kyc_kinds(2::smallint) loop
      perform public.admin_review_kyc_document(v_admin, r.id, k, true, null, v_sub);
    end loop;
    perform public.admin_set_rider_status(v_admin, r.id, 'approved', null, v_sub);
    perform public.admin_adjust_rider_credit(v_admin, r.id, 100000::bigint, 'loadtest: starting credit');
    perform set_config('request.jwt.claims', json_build_object('sub', r.id, 'role', 'authenticated')::text, true);
    perform public.rider_update_declared_cash(150000::bigint);
    perform public.rider_set_service_toggles(true, true);
    perform public.rider_set_online(true, v_zone, ${BOGO.lng} + ((i % 13) - 6) * 0.0015, ${BOGO.lat} + ((i / 13 % 13) - 6) * 0.0015);
  end loop;
end $lt$;
`;
process.stdout.write(sql);
if (process.env.LT_COMMIT === "1") process.stdout.write("commit;\n");
else process.stdout.write("rollback;\n");
