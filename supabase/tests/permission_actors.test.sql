-- Permission matrix by actor (RISK_SCENARIOS P2, P6): every client RPC and every admin_* RPC
-- refuses the wrong actor without changing state, works for the right one, and each actor
-- reads only their own rows. Grants per role are checked in permission_matrix.test.sql.
-- Run with: pnpm test:db
--
-- RPCs checked (permission_matrix expected_fn: every 'client' row + every 'service' row named admin_*):
--   client: cancel_active_errand, create_errand_v2, customer_attach_seller_proof, customer_cancel_errand,
--     customer_complete_profile, customer_expire_rider_confirm, customer_select_rider, customer_select_rider_v2,
--     customer_zone_at, customer_rider_position, ensure_user_profile, nearby_riders_preview, quote_delivery, register_push_token, unregister_push_token, quote_rider_fees,
--     rider_accept_errand, rider_accept_kyc_consent, rider_advance_errand, rider_credit_summary,
--     rider_decline_errand, rider_errand_customer, rider_register, rider_report_wrong_pin, rider_request_topup,
--     rider_save_identity, rider_save_vehicle, rider_set_online, rider_set_service_toggles, rider_settle_errand,
--     rider_submit_dropoff_proof, rider_submit_kyc, rider_submit_receipt, rider_update_declared_cash,
--     rider_update_location, save_customer_address
--   admin: admin_adjust_rider_credit, admin_cancel_errand, admin_customers, admin_release_rider_claims,
--     admin_resolve_cancel_case, admin_review_kyc_document, admin_review_pin_report, admin_review_topup,
--     admin_rider_credit_balances, admin_set_customer_status, admin_set_customer_trust_settings,
--     admin_set_payment_settings, admin_set_rider_status, admin_set_zone_fare
-- The chat RPCs (F5.5: errand_threads, send_errand_message, mark_errand_messages_read, report_errand_message,
-- admin_errand_messages, admin_review_message_report) are checked by actor in errand_chat.test.sql.
-- rider_release_errand (F5.2) is checked by actor in rider_release.test.sql.
-- cancel_active_errand succeeds only for the customer while confirmed: checked in rider_cancel.test.sql (20251222090000).
-- customer_match_riders (F2.2) is checked by actor in audit_fixes.test.sql; match_riders_nearby is internal.
-- rider_request_budget, customer_answer_budget and admin_answer_budget (F6.5) are checked by actor in goods_budget.test.sql.
--
-- Actors: anon (signed out) · c_own (owns the errands) · c_other · c_susp (suspended) · r_pick (picked rider)
-- · r_other (approved, not picked) · r_pend (pending KYC) · adm (admin through service_role) · notadm
-- (service_role with c_other's id as p_admin_id).
-- A refusal is `throws_ok` (any error; 42501 for anon) named `<rpc> refuses <actor>`, followed by a check
-- that the target is unchanged. A thrown call is rolled back, so one check after each group of refusals
-- catches any call that wrongly succeeded. Every RPC also has one success for its right actor.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

-- Stands in for the rider's Storage upload of the receipt photo (rider_submit_receipt checks it, 20251219090000).
create function pg_temp.receipt_photo(p_errand uuid) returns text language plpgsql security definer as $rp$
begin
  insert into storage.objects (bucket_id, name, owner_id, metadata)
  select 'errand-receipts', p_errand || '/r.jpg', (select e.rider_id from public.errands as e where e.id = p_errand)::text,
         '{"mimetype":"image/jpeg"}'
  where not exists (select 1 from storage.objects as o where o.bucket_id = 'errand-receipts' and o.name = p_errand || '/r.jpg');
  return p_errand || '/r.jpg';
end $rp$;
grant execute on function pg_temp.receipt_photo(uuid) to public;

-- Helpers ------------------------------------------------------------------------------------------
create function pg_temp.u(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000017' || case p
    when 'adm' then 'a1' when 'c_own' then 'c1' when 'c_other' then 'c2' when 'c_susp' then 'c3'
    when 'r_pick' then 'd1' when 'r_other' then 'd2' when 'r_pend' then 'd3' end)::uuid
$$;
grant execute on function pg_temp.u(text) to public;
create function pg_temp.as_(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when p = 'anon' then json_build_object('role', 'anon')::text
    else json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text end, true);
end $$;
grant execute on function pg_temp.as_(text) to public;
-- Reads as the owner (no RLS), so state checks work under any role.
create function pg_temp.q(p_sql text) returns text language plpgsql security definer as $$
declare r text;
begin
  execute p_sql into r;
  return r;
end $$;
grant execute on function pg_temp.q(text) to public;
create function pg_temp.eid(p_desc text) returns uuid language sql security definer as
  'select id from public.errands where description = p_desc';
grant execute on function pg_temp.eid(text) to public;
create function pg_temp.st(p_desc text) returns text language sql security definer as
  'select status || coalesce(''/'' || (select k from unnest(array[''r_pick'', ''r_other'']) as k where pg_temp.u(k) = e.rider_id), '''')
   from public.errands as e where e.description = p_desc';
grant execute on function pg_temp.st(text) to public;
create function pg_temp.bogo() returns uuid language sql security definer as
  $$select id from public.service_zones where slug = 'bogo-city'$$;
grant execute on function pg_temp.bogo() to public;
-- F7.5: admin_set_zone_fare takes the zone's newest version and its name (callable by every actor here,
-- so the refusals below are the RPC's, not these helpers').
create function pg_temp.fare_ver() returns uuid language sql security definer as
  $$select id from public.zone_fare_config where zone_id = pg_temp.bogo() order by created_at desc, id desc limit 1$$;
grant execute on function pg_temp.fare_ver() to public;
create function pg_temp.zname() returns text language sql security definer as
  $$select name from public.service_zones where slug = 'bogo-city'$$;
grant execute on function pg_temp.zname() to public;
create function pg_temp.kyc_at() returns timestamptz language sql security definer as
  $$select kyc_submitted_at from public.rider_profiles where profile_id = pg_temp.u('r_pend')$$;
grant execute on function pg_temp.kyc_at() to public;
-- Stands in for a Storage API upload by p_owner.
create function pg_temp.upload(p_bucket text, p_path text, p_owner text) returns void language sql security definer as
  $$insert into storage.objects (bucket_id, name, owner_id, metadata)
    values (p_bucket, p_path, pg_temp.u(p_owner)::text, jsonb_build_object('mimetype', 'image/jpeg'))$$;
grant execute on function pg_temp.upload(text, text, text) to public;
-- Targets created later; looked up as the owner. (Helpers must be created as the owner, before any
-- `set local role`, or SECURITY DEFINER runs them as the switched role, under RLS.)
create function pg_temp.case_id() returns uuid language sql security definer as
  $$select id from public.errand_cancel_cases where errand_id = pg_temp.eid('pa case')$$;
grant execute on function pg_temp.case_id() to public;
create function pg_temp.topup() returns uuid language sql security definer as
  $$select id from public.rider_credit_topups where rider_id = pg_temp.u('r_pick') and gcash_reference = '1701170117011'$$;
grant execute on function pg_temp.topup() to public;
create function pg_temp.pin_report() returns uuid language sql security definer as
  $$select id from public.job_pin_reports where job_id = pg_temp.eid('pa main')$$;
grant execute on function pg_temp.pin_report() to public;
-- Own-row counts as the owner, for the tables where the exact number is incidental.
create function pg_temp.own(p_table text, p_col text, p_actor text) returns bigint language plpgsql security definer as $$
declare r bigint;
begin
  execute format('select count(*) from public.%I where %I = %L', p_table, p_col, pg_temp.u(p_actor)) into r;
  return r;
end $$;
grant execute on function pg_temp.own(text, text, text) to public;
create temp table snap (k text primary key, v text);
grant all on snap to public;

-- Fixtures -----------------------------------------------------------------------------------------
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at)
select pg_temp.u(a), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '6399900017' || n, now()
from (values ('adm', '01'), ('c_own', '02'), ('c_other', '03'), ('c_susp', '04'), ('r_pick', '05'), ('r_other', '06'), ('r_pend', '07')) as v(a, n);
update public.profiles set role = 'admin' where id = pg_temp.u('adm');
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values
  (pg_temp.u('r_pick'), 2, 'approved'), (pg_temp.u('r_other'), 2, 'approved');
-- Fixture (ADR-028): approved riders get ₱1,000 of commission credit to go online and accept.
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason) values
  (pg_temp.u('r_pick'), 'adjustment', 100000, pg_temp.u('r_pick'), 'test fixture credit'),
  (pg_temp.u('r_other'), 'adjustment', 100000, pg_temp.u('r_other'), 'test fixture credit');
-- Data already on this database must not show up in rider lists (rolled back).
update public.rider_presence set online = false;

-- 0. Admin settings: adm succeeds, notadm and a signed-in caller are refused -------------------------
set local role service_role;
-- F7.5: a fare equal to the one in force is refused, so start from a known ₱55 (skipping that refusal when
-- it is already in force) and change it to ₱56.
do $fare$ begin
  perform public.admin_set_zone_fare(pg_temp.u('adm'), pg_temp.bogo(), '{"pricing_model":"flat","base_fee_centavos":5500,"no_store_fee_centavos":5500}', 'test fare setup', pg_temp.fare_ver(), pg_temp.zname());
exception when sqlstate 'P0001' then
  if sqlerrm <> 'This is the same as the current fare.' then raise; end if;
end $fare$;
select lives_ok($$select public.admin_set_zone_fare(pg_temp.u('adm'), pg_temp.bogo(), '{"pricing_model":"flat","base_fee_centavos":5600,"no_store_fee_centavos":5600}', 'test fare change', pg_temp.fare_ver(), pg_temp.zname())$$, 'admin_set_zone_fare works for adm');
select lives_ok($$select public.admin_set_customer_trust_settings(pg_temp.u('adm'), 30000, 2, 2)$$, 'admin_set_customer_trust_settings works for adm');
select lives_ok($$select public.admin_set_payment_settings(pg_temp.u('adm'), 'Norte Express', '09171234567', 20000, 10000, 500000)$$, 'admin_set_payment_settings works for adm');
select lives_ok($$select public.admin_set_customer_status(pg_temp.u('adm'), pg_temp.u('c_susp'), 'suspended', 'Fake orders reported twice')$$, 'admin_set_customer_status works for adm');
insert into snap values ('fares', pg_temp.q(format('select count(*) from public.zone_fare_config where zone_id = %L', pg_temp.bogo())));

select throws_ok($$select public.admin_set_zone_fare(pg_temp.u('c_other'), pg_temp.bogo(), '{"pricing_model":"flat","base_fee_centavos":100,"no_store_fee_centavos":100}', 'cheap fare test', pg_temp.fare_ver(), pg_temp.zname())$$, null, null, 'admin_set_zone_fare refuses notadm');
select throws_ok($$select public.admin_set_customer_trust_settings(pg_temp.u('c_other'), 99900, 9, 9)$$, null, null, 'admin_set_customer_trust_settings refuses notadm');
select throws_ok($$select public.admin_set_payment_settings(pg_temp.u('c_other'), 'Someone Else', '09179999999', 0, 10000, 500000)$$, null, null, 'admin_set_payment_settings refuses notadm');
select throws_ok($$select public.admin_set_customer_status(pg_temp.u('c_other'), pg_temp.u('c_susp'), 'active', 'Reinstating my friend now')$$, null, null, 'admin_set_customer_status refuses notadm');
set local role authenticated;
select pg_temp.as_('c_own');
select throws_ok($$select public.admin_set_zone_fare(pg_temp.u('adm'), pg_temp.bogo(), '{"pricing_model":"flat","base_fee_centavos":100,"no_store_fee_centavos":100}', 'cheap fare test', pg_temp.fare_ver(), pg_temp.zname())$$, '42501', null, 'admin_set_zone_fare refuses c_own');
select throws_ok($$select public.admin_set_customer_trust_settings(pg_temp.u('adm'), 99900, 9, 9)$$, '42501', null, 'admin_set_customer_trust_settings refuses c_own');
select throws_ok($$select public.admin_set_payment_settings(pg_temp.u('adm'), 'Someone Else', '09179999999', 0, 10000, 500000)$$, '42501', null, 'admin_set_payment_settings refuses c_own');
select throws_ok($$select public.admin_set_customer_status(pg_temp.u('adm'), pg_temp.u('c_susp'), 'active', 'Reinstating my friend now')$$, '42501', null, 'admin_set_customer_status refuses c_own');
select is(pg_temp.q(format('select count(*) from public.zone_fare_config where zone_id = %L', pg_temp.bogo())), (select v from snap where k = 'fares'), 'admin_set_zone_fare refusals add no fare version');
select is(pg_temp.q('select row(new_customer_goods_cap_centavos, new_customer_until_delivered, wrong_pin_flag_reports)::text from public.payment_settings where id'), '(30000,2,2)', 'admin_set_customer_trust_settings refusals leave the settings unchanged');
select is(pg_temp.q('select row(gcash_number, min_online_credit_centavos)::text from public.payment_settings where id'), '(09171234567,20000)', 'admin_set_payment_settings refusals leave the settings unchanged');
select is(pg_temp.q(format('select customer_status from public.profiles where id = %L', pg_temp.u('c_susp'))), 'suspended', 'admin_set_customer_status refusals leave c_susp suspended');

-- 1. Account and rider RPCs that take no id: the right actor succeeds -----------------------------------
select pg_temp.as_('c_own');
select lives_ok($$select public.ensure_user_profile()$$, 'ensure_user_profile works for c_own');
select lives_ok($$select public.customer_complete_profile('Carla Own', '2026-12-05')$$, 'customer_complete_profile works for c_own');
select lives_ok($$select public.customer_zone_at(124.0, 11.05)$$, 'customer_zone_at works for c_own');
select lives_ok($$select public.save_customer_address('Poblacion', 'Blue gate near the chapel', 'home', 124.0, 11.059)$$, 'save_customer_address works for c_own');
select pg_temp.as_('c_other');
select public.save_customer_address('Poblacion', 'Green gate by the school', 'home', 124.0, 11.058);
select public.quote_delivery('bogo-city', 'pabili', 124.0, 11.059, 124.0, 11.05, 10000);

select pg_temp.as_('r_pick');
select lives_ok($$select public.rider_set_online(true, pg_temp.bogo(), 124.0, 11.051)$$, 'rider_set_online works for r_pick');
select lives_ok($$select public.rider_update_declared_cash(150000)$$, 'rider_update_declared_cash works for r_pick');
select lives_ok($$select public.rider_update_location(124.0, 11.051)$$, 'rider_update_location works for r_pick');
select lives_ok($$select public.rider_set_service_toggles(true, true)$$, 'rider_set_service_toggles works for r_pick');
select lives_ok($$select public.rider_credit_summary()$$, 'rider_credit_summary works for r_pick');
select lives_ok($$select public.rider_request_topup(30000, '1701170117011')$$, 'rider_request_topup works for r_pick');
select pg_temp.as_('r_other');
select public.rider_set_online(true, pg_temp.bogo(), 124.0, 11.051);
select public.rider_update_declared_cash(150000);

-- r_pend applies (tier 2) and waits for review.
select pg_temp.as_('r_pend');
select lives_ok($$select public.rider_register(2::smallint)$$, 'rider_register works for r_pend');
select lives_ok($$select public.rider_accept_kyc_consent('test')$$, 'rider_accept_kyc_consent works for r_pend');
select lives_ok($$select public.rider_save_identity('Pia', null, 'Ramos', '1995-01-01', 'umid', 'TSTP-1701')$$, 'rider_save_identity works for r_pend');
select lives_ok($$select public.rider_save_vehicle('ZZT 1701', 'OR', 'CR', 'Honda', 'Beat', 'Red', null, null, null, 'Z17-17-170117', current_date + 365)$$, 'rider_save_vehicle works for r_pend');
reset role;
select public.kyc_record_upload(pg_temp.u('r_pend'), k, pg_temp.u('r_pend') || '/' || k || '/' || gen_random_uuid() || '.jpg', md5(k))
from unnest(array['government_id','drivers_license_front','drivers_license_back','vehicle_or','vehicle_cr','selfie','vehicle_photo']) as k;
select pg_temp.upload('kyc-documents', pg_temp.u('r_pend') || '/selfie/s.jpg', 'r_pend');
set local role authenticated;
select pg_temp.as_('r_pend');
select lives_ok($$select public.rider_submit_kyc()$$, 'rider_submit_kyc works for r_pend');
select is(pg_temp.q(format('select kyc_status from public.rider_profiles where profile_id = %L', pg_temp.u('r_pend'))), 'pending', 'r_pend is pending review');

-- Riders who may not work, and customers who are not riders, are refused.
select throws_ok($$select public.rider_set_online(true, pg_temp.bogo(), 124.0, 11.051)$$, null, null, 'rider_set_online refuses r_pend');
select throws_ok($$select public.rider_update_location(124.0, 11.051)$$, null, null, 'rider_update_location refuses r_pend');
select throws_ok($$select public.rider_request_topup(30000, '1701170117012')$$, null, null, 'rider_request_topup refuses r_pend');
select pg_temp.as_('c_own');
select throws_ok($$select public.rider_set_online(true, pg_temp.bogo(), 124.0, 11.051)$$, null, null, 'rider_set_online refuses c_own');
select throws_ok($$select public.rider_update_location(124.0, 11.051)$$, null, null, 'rider_update_location refuses c_own');
select throws_ok($$select public.rider_request_topup(30000, '1701170117013')$$, null, null, 'rider_request_topup refuses c_own');
select throws_ok($$select public.rider_submit_kyc()$$, null, null, 'rider_submit_kyc refuses c_own');
select is(pg_temp.q(format('select count(*) from public.rider_presence where online and rider_id in (%L, %L)', pg_temp.u('r_pend'), pg_temp.u('c_own'))), '0', 'rider_set_online refusals put nobody online');
select is(pg_temp.q(format('select count(*) from public.rider_credit_topups where rider_id in (%L, %L)', pg_temp.u('r_pend'), pg_temp.u('c_own'))), '0', 'rider_request_topup refusals record no top-up');
select is(pg_temp.q(format('select count(*) from public.rider_profiles where profile_id = %L', pg_temp.u('c_own'))), '0', 'rider_submit_kyc refusal makes c_own no rider');

set local role anon;
select pg_temp.as_('anon');
select throws_ok($$select public.ensure_user_profile()$$, '42501', null, 'ensure_user_profile refuses anon');
select throws_ok($$select public.customer_complete_profile('Anon', '2026-12-05')$$, '42501', null, 'customer_complete_profile refuses anon');
select throws_ok($$select public.customer_zone_at(124.0, 11.05)$$, '42501', null, 'customer_zone_at refuses anon');
select throws_ok($$select public.save_customer_address('Poblacion', 'Nowhere gate', 'home', 124.0, 11.059)$$, '42501', null, 'save_customer_address refuses anon');
select throws_ok($$select public.match_riders_nearby('bogo-city', 124.0, 11.05, 'pabili', 'rider_fronts_cod', 10000)$$, '42501', null, 'match_riders_nearby refuses anon');
select throws_ok($$select public.nearby_riders_preview('bogo-city', 124.0, 11.05)$$, '42501', null, 'nearby_riders_preview refuses anon');
select throws_ok($$select public.customer_rider_position(gen_random_uuid())$$, '42501', null, 'customer_rider_position refuses anon');
select throws_ok($$select public.register_push_token('ExponentPushToken[actor-anon-0000]', 'android')$$, '42501', null, 'register_push_token refuses anon');
select throws_ok($$select public.unregister_push_token('ExponentPushToken[actor-anon-0000]')$$, '42501', null, 'unregister_push_token refuses anon');
select throws_ok($$select public.quote_delivery('bogo-city', 'pabili', 124.0, 11.059, 124.0, 11.05, 10000)$$, '42501', null, 'quote_delivery refuses anon');
select throws_ok($$select public.rider_register(2::smallint)$$, '42501', null, 'rider_register refuses anon');
select throws_ok($$select public.rider_accept_kyc_consent('test')$$, '42501', null, 'rider_accept_kyc_consent refuses anon');
select throws_ok($$select public.rider_save_identity('Pia', null, 'Ramos', '1995-01-01', 'umid', 'TSTP-1702')$$, '42501', null, 'rider_save_identity refuses anon');
select throws_ok($$select public.rider_save_vehicle('ZZT 1702', 'OR', 'CR', 'Honda', 'Beat', 'Red', null, null, null, 'Z17-17-170118', current_date + 365)$$, '42501', null, 'rider_save_vehicle refuses anon');
select throws_ok($$select public.rider_submit_kyc()$$, '42501', null, 'rider_submit_kyc refuses anon');
select throws_ok($$select public.rider_set_online(true, pg_temp.bogo(), 124.0, 11.051)$$, '42501', null, 'rider_set_online refuses anon');
select throws_ok($$select public.rider_update_declared_cash(150000)$$, '42501', null, 'rider_update_declared_cash refuses anon');
select throws_ok($$select public.rider_update_location(124.0, 11.051)$$, '42501', null, 'rider_update_location refuses anon');
select throws_ok($$select public.rider_set_service_toggles(true, true)$$, '42501', null, 'rider_set_service_toggles refuses anon');
select throws_ok($$select public.rider_credit_summary()$$, '42501', null, 'rider_credit_summary refuses anon');
select throws_ok($$select public.rider_request_topup(30000, '1701170117014')$$, '42501', null, 'rider_request_topup refuses anon');
set local role authenticated;

-- 2. Rider-priced errand 'pa v2': create_errand_v2, quote_rider_fees, customer_select_rider_v2,
--    rider_decline_errand, customer_cancel_errand ------------------------------------------------------
reset role;
select public.admin_set_zone_fare(pg_temp.u('adm'), pg_temp.bogo(),
  '{"pricing_model":"per_km","base_fee_centavos":5000,"included_meters":0,"per_km_centavos":1000,"rounding_step_centavos":100,"no_store_fee_centavos":5000,"distance_basis":"rider_store_dropoff"}', 'test fare change',
  pg_temp.fare_ver(), pg_temp.zname());
set local role authenticated;
select pg_temp.as_('c_own');
create temp table qv as select * from public.quote_delivery('bogo-city', 'pabili', 124.0, 11.059, 124.0, 11.05, 10000);
grant select on qv to public;
select pg_temp.as_('c_susp');
create temp table qs as select * from public.quote_delivery('bogo-city', 'pabili', 124.0, 11.059, 124.0, 11.05, 10000);
grant select on qs to public;
select throws_ok($$select public.create_errand_v2((select id from qs), 'rider_fronts_cod', 10000, 'Plaza', 'susp own')$$, null, null, 'create_errand_v2 refuses c_susp (own quote, suspended)');
select throws_ok($$select public.create_errand_v2((select id from qv), 'rider_fronts_cod', 10000, 'Plaza', 'stolen')$$, null, null, 'create_errand_v2 refuses c_susp');
select pg_temp.as_('c_other');
select throws_ok($$select public.create_errand_v2((select id from qv), 'rider_fronts_cod', 10000, 'Plaza', 'stolen')$$, null, null, 'create_errand_v2 refuses c_other');
select pg_temp.as_('r_pick');
select throws_ok($$select public.create_errand_v2((select id from qv), 'rider_fronts_cod', 10000, 'Plaza', 'stolen')$$, null, null, 'create_errand_v2 refuses r_pick');
select pg_temp.as_('r_other');
select throws_ok($$select public.create_errand_v2((select id from qv), 'rider_fronts_cod', 10000, 'Plaza', 'stolen')$$, null, null, 'create_errand_v2 refuses r_other');
select pg_temp.as_('r_pend');
select throws_ok($$select public.create_errand_v2((select id from qv), 'rider_fronts_cod', 10000, 'Plaza', 'stolen')$$, null, null, 'create_errand_v2 refuses r_pend');
set local role anon;
select pg_temp.as_('anon');
select throws_ok($$select public.create_errand_v2((select id from qv), 'rider_fronts_cod', 10000, 'Plaza', 'stolen')$$, '42501', null, 'create_errand_v2 refuses anon');
set local role authenticated;
select is(pg_temp.q(format('select row(used_at is null, errand_id is null)::text from public.delivery_quotes where id = %L', (select id from qv))), '(t,t)', 'create_errand_v2 refusals leave c_own''s quote unused');
select is(pg_temp.q(format('select used_at is null from public.delivery_quotes where id = %L', (select id from qs))), 'true', 'create_errand_v2 refusal leaves c_susp''s quote unused');
select is(pg_temp.q('select count(*) from public.errands where description in (''stolen'', ''susp own'')'), '0', 'create_errand_v2 refusals create no errand');
select pg_temp.as_('c_own');
select lives_ok($$select public.create_errand_v2((select id from qv), 'rider_fronts_cod', 10000, 'Plaza', 'pa v2')$$, 'create_errand_v2 works for c_own');

select pg_temp.as_('c_other');
select throws_ok($$select public.quote_rider_fees(pg_temp.eid('pa v2'))$$, null, null, 'quote_rider_fees refuses c_other');
select pg_temp.as_('c_susp');
select throws_ok($$select public.quote_rider_fees(pg_temp.eid('pa v2'))$$, null, null, 'quote_rider_fees refuses c_susp');
select pg_temp.as_('r_pick');
select throws_ok($$select public.quote_rider_fees(pg_temp.eid('pa v2'))$$, null, null, 'quote_rider_fees refuses r_pick');
select pg_temp.as_('r_other');
select throws_ok($$select public.quote_rider_fees(pg_temp.eid('pa v2'))$$, null, null, 'quote_rider_fees refuses r_other');
select pg_temp.as_('r_pend');
select throws_ok($$select public.quote_rider_fees(pg_temp.eid('pa v2'))$$, null, null, 'quote_rider_fees refuses r_pend');
set local role anon;
select pg_temp.as_('anon');
select throws_ok($$select public.quote_rider_fees(pg_temp.eid('pa v2'))$$, '42501', null, 'quote_rider_fees refuses anon');
set local role authenticated;
select is(pg_temp.q(format('select row(rider_fees_quoted_at is null, (select count(*) from public.delivery_quotes as d where d.errand_id = e.id))::text from public.errands as e where e.id = %L', pg_temp.eid('pa v2'))),
  '(t,0)', 'quote_rider_fees refusals price no rider and leave pa v2 untouched');
select pg_temp.as_('c_own');
create temp table rq as select * from public.quote_rider_fees(pg_temp.eid('pa v2'));
grant select on rq to public;
select ok((select count(*) from rq where rider_id = pg_temp.u('r_pick')) = 1, 'quote_rider_fees works for c_own');

select pg_temp.as_('c_other');
select throws_ok($$select public.customer_select_rider_v2(pg_temp.eid('pa v2'), (select id from rq where rider_id = pg_temp.u('r_pick')))$$, null, null, 'customer_select_rider_v2 refuses c_other');
select pg_temp.as_('c_susp');
select throws_ok($$select public.customer_select_rider_v2(pg_temp.eid('pa v2'), (select id from rq where rider_id = pg_temp.u('r_pick')))$$, null, null, 'customer_select_rider_v2 refuses c_susp');
select pg_temp.as_('r_pick');
select throws_ok($$select public.customer_select_rider_v2(pg_temp.eid('pa v2'), (select id from rq where rider_id = pg_temp.u('r_pick')))$$, null, null, 'customer_select_rider_v2 refuses r_pick');
select pg_temp.as_('r_other');
select throws_ok($$select public.customer_select_rider_v2(pg_temp.eid('pa v2'), (select id from rq where rider_id = pg_temp.u('r_pick')))$$, null, null, 'customer_select_rider_v2 refuses r_other');
select pg_temp.as_('r_pend');
select throws_ok($$select public.customer_select_rider_v2(pg_temp.eid('pa v2'), (select id from rq where rider_id = pg_temp.u('r_pick')))$$, null, null, 'customer_select_rider_v2 refuses r_pend');
set local role anon;
select pg_temp.as_('anon');
select throws_ok($$select public.customer_select_rider_v2(pg_temp.eid('pa v2'), (select id from rq where rider_id = pg_temp.u('r_pick')))$$, '42501', null, 'customer_select_rider_v2 refuses anon');
set local role authenticated;
select is(pg_temp.st('pa v2'), 'awaiting_rider', 'customer_select_rider_v2 refusals leave pa v2 awaiting_rider with no rider');
select pg_temp.as_('c_own');
select lives_ok($$select public.customer_select_rider_v2(pg_temp.eid('pa v2'), (select id from rq where rider_id = pg_temp.u('r_pick')))$$, 'customer_select_rider_v2 works for c_own');

select throws_ok($$select public.rider_decline_errand(pg_temp.eid('pa v2'))$$, null, null, 'rider_decline_errand refuses c_own');
select pg_temp.as_('c_other');
select throws_ok($$select public.rider_decline_errand(pg_temp.eid('pa v2'))$$, null, null, 'rider_decline_errand refuses c_other');
select pg_temp.as_('c_susp');
select throws_ok($$select public.rider_decline_errand(pg_temp.eid('pa v2'))$$, null, null, 'rider_decline_errand refuses c_susp');
select pg_temp.as_('r_other');
select throws_ok($$select public.rider_decline_errand(pg_temp.eid('pa v2'))$$, null, null, 'rider_decline_errand refuses r_other');
select pg_temp.as_('r_pend');
select throws_ok($$select public.rider_decline_errand(pg_temp.eid('pa v2'))$$, null, null, 'rider_decline_errand refuses r_pend');
set local role anon;
select pg_temp.as_('anon');
select throws_ok($$select public.rider_decline_errand(pg_temp.eid('pa v2'))$$, '42501', null, 'rider_decline_errand refuses anon');
set local role authenticated;
select is(pg_temp.st('pa v2'), 'awaiting_confirm/r_pick', 'rider_decline_errand refusals leave pa v2 with r_pick');
select pg_temp.as_('r_pick');
select lives_ok($$select public.rider_decline_errand(pg_temp.eid('pa v2'))$$, 'rider_decline_errand works for r_pick');

select pg_temp.as_('c_other');
select throws_ok($$select public.customer_cancel_errand(pg_temp.eid('pa v2'))$$, null, null, 'customer_cancel_errand refuses c_other');
select pg_temp.as_('c_susp');
select throws_ok($$select public.customer_cancel_errand(pg_temp.eid('pa v2'))$$, null, null, 'customer_cancel_errand refuses c_susp');
select pg_temp.as_('r_pick');
select throws_ok($$select public.customer_cancel_errand(pg_temp.eid('pa v2'))$$, null, null, 'customer_cancel_errand refuses r_pick');
select pg_temp.as_('r_other');
select throws_ok($$select public.customer_cancel_errand(pg_temp.eid('pa v2'))$$, null, null, 'customer_cancel_errand refuses r_other');
select pg_temp.as_('r_pend');
select throws_ok($$select public.customer_cancel_errand(pg_temp.eid('pa v2'))$$, null, null, 'customer_cancel_errand refuses r_pend');
set local role anon;
select pg_temp.as_('anon');
select throws_ok($$select public.customer_cancel_errand(pg_temp.eid('pa v2'))$$, '42501', null, 'customer_cancel_errand refuses anon');
set local role authenticated;
select is(pg_temp.st('pa v2'), 'awaiting_rider', 'customer_cancel_errand refusals leave pa v2 awaiting_rider');
select pg_temp.as_('c_own');
select lives_ok($$select public.customer_cancel_errand(pg_temp.eid('pa v2'))$$, 'customer_cancel_errand works for c_own');

reset role;
select public.admin_set_zone_fare(pg_temp.u('adm'), pg_temp.bogo(), '{"pricing_model":"flat","base_fee_centavos":5500,"no_store_fee_centavos":5500}', 'test fare change',
  pg_temp.fare_ver(), pg_temp.zname());
set local role authenticated;

-- 3. Errand 'pa main' through every state, picked by r_pick --------------------------------------------
select pg_temp.as_('c_own');
-- match_riders_nearby is internal since 20251219090000 (the app calls customer_match_riders, checked in audit_fixes.test.sql).
select throws_ok($$select public.match_riders_nearby('bogo-city', 124.0, 11.05, 'pabili', 'rider_fronts_cod', 10000)$$, '42501', null, 'match_riders_nearby refuses c_own');
select lives_ok($$select public.nearby_riders_preview('bogo-city', 124.0, 11.05)$$, 'nearby_riders_preview works for c_own');
select lives_ok($$select public.customer_rider_position(gen_random_uuid())$$, 'customer_rider_position works for c_own');
select lives_ok($$select public.register_push_token('ExponentPushToken[actor-c-own-0000]', 'android')$$, 'register_push_token works for c_own');
select lives_ok($$select public.unregister_push_token('ExponentPushToken[actor-c-own-0000]')$$, 'unregister_push_token works for c_own');
create temp table qm as select * from public.quote_delivery('bogo-city', 'pabili', 124.0, 11.059, 124.0, 11.05, 10000);
select lives_ok($$select public.quote_delivery('bogo-city', 'pabili', 124.0, 11.059, 124.0, 11.05, 10000)$$, 'quote_delivery works for c_own');
select public.create_errand_v2((select id from qm), 'rider_fronts_cod', 10000, 'Plaza', 'pa main');

-- 3a. awaiting_rider: customer_select_rider
select pg_temp.as_('c_other');
select throws_ok($$select public.customer_select_rider(pg_temp.eid('pa main'), pg_temp.u('r_pick'))$$, null, null, 'customer_select_rider refuses c_other');
select pg_temp.as_('c_susp');
select throws_ok($$select public.customer_select_rider(pg_temp.eid('pa main'), pg_temp.u('r_pick'))$$, null, null, 'customer_select_rider refuses c_susp');
select pg_temp.as_('r_pick');
select throws_ok($$select public.customer_select_rider(pg_temp.eid('pa main'), pg_temp.u('r_pick'))$$, null, null, 'customer_select_rider refuses r_pick');
select pg_temp.as_('r_other');
select throws_ok($$select public.customer_select_rider(pg_temp.eid('pa main'), pg_temp.u('r_pick'))$$, null, null, 'customer_select_rider refuses r_other');
select pg_temp.as_('r_pend');
select throws_ok($$select public.customer_select_rider(pg_temp.eid('pa main'), pg_temp.u('r_pick'))$$, null, null, 'customer_select_rider refuses r_pend');
set local role anon;
select pg_temp.as_('anon');
select throws_ok($$select public.customer_select_rider(pg_temp.eid('pa main'), pg_temp.u('r_pick'))$$, '42501', null, 'customer_select_rider refuses anon');
set local role authenticated;
select is(pg_temp.st('pa main'), 'awaiting_rider', 'customer_select_rider refusals leave pa main awaiting_rider with no rider');
select pg_temp.as_('c_own');
select lives_ok($$select public.customer_select_rider(pg_temp.eid('pa main'), pg_temp.u('r_pick'))$$, 'customer_select_rider works for c_own');

-- 3b. awaiting_confirm: rider_accept_errand, rider_errand_customer
select throws_ok($$select public.rider_accept_errand(pg_temp.eid('pa main'))$$, null, null, 'rider_accept_errand refuses c_own');
select is((select count(*)::int from public.rider_errand_customer(pg_temp.eid('pa main'))), 0, 'rider_errand_customer gives c_own nothing');
select pg_temp.as_('c_other');
select throws_ok($$select public.rider_accept_errand(pg_temp.eid('pa main'))$$, null, null, 'rider_accept_errand refuses c_other');
select is((select count(*)::int from public.rider_errand_customer(pg_temp.eid('pa main'))), 0, 'rider_errand_customer gives c_other nothing');
select pg_temp.as_('c_susp');
select throws_ok($$select public.rider_accept_errand(pg_temp.eid('pa main'))$$, null, null, 'rider_accept_errand refuses c_susp');
select pg_temp.as_('r_other');
select throws_ok($$select public.rider_accept_errand(pg_temp.eid('pa main'))$$, null, null, 'rider_accept_errand refuses r_other');
select is((select count(*)::int from public.rider_errand_customer(pg_temp.eid('pa main'))), 0, 'rider_errand_customer gives r_other nothing');
select pg_temp.as_('r_pend');
select throws_ok($$select public.rider_accept_errand(pg_temp.eid('pa main'))$$, null, null, 'rider_accept_errand refuses r_pend');
select is((select count(*)::int from public.rider_errand_customer(pg_temp.eid('pa main'))), 0, 'rider_errand_customer gives r_pend nothing');
set local role anon;
select pg_temp.as_('anon');
select throws_ok($$select public.rider_accept_errand(pg_temp.eid('pa main'))$$, '42501', null, 'rider_accept_errand refuses anon');
select throws_ok($$select * from public.rider_errand_customer(pg_temp.eid('pa main'))$$, '42501', null, 'rider_errand_customer refuses anon');
set local role authenticated;
select is(pg_temp.st('pa main'), 'awaiting_confirm/r_pick', 'rider_accept_errand refusals leave pa main awaiting r_pick');
select pg_temp.as_('r_pick');
select is((select count(*)::int from public.rider_errand_customer(pg_temp.eid('pa main'))), 1, 'rider_errand_customer works for r_pick');
select lives_ok($$select public.rider_accept_errand(pg_temp.eid('pa main'))$$, 'rider_accept_errand works for r_pick');

-- 3c. confirmed: rider_advance_errand, cancel_active_errand
select pg_temp.as_('c_own');
select throws_ok($$select public.rider_advance_errand(pg_temp.eid('pa main'), 'purchasing')$$, null, null, 'rider_advance_errand refuses c_own');
select pg_temp.as_('c_other');
select throws_ok($$select public.rider_advance_errand(pg_temp.eid('pa main'), 'purchasing')$$, null, null, 'rider_advance_errand refuses c_other');
select throws_ok($$select public.cancel_active_errand(pg_temp.eid('pa main'))$$, null, null, 'cancel_active_errand refuses c_other');
select pg_temp.as_('c_susp');
select throws_ok($$select public.rider_advance_errand(pg_temp.eid('pa main'), 'purchasing')$$, null, null, 'rider_advance_errand refuses c_susp');
select throws_ok($$select public.cancel_active_errand(pg_temp.eid('pa main'))$$, null, null, 'cancel_active_errand refuses c_susp');
select pg_temp.as_('r_other');
select throws_ok($$select public.rider_advance_errand(pg_temp.eid('pa main'), 'purchasing')$$, null, null, 'rider_advance_errand refuses r_other');
select throws_ok($$select public.cancel_active_errand(pg_temp.eid('pa main'))$$, null, null, 'cancel_active_errand refuses r_other');
select pg_temp.as_('r_pend');
select throws_ok($$select public.rider_advance_errand(pg_temp.eid('pa main'), 'purchasing')$$, null, null, 'rider_advance_errand refuses r_pend');
select throws_ok($$select public.cancel_active_errand(pg_temp.eid('pa main'))$$, null, null, 'cancel_active_errand refuses r_pend');
set local role anon;
select pg_temp.as_('anon');
select throws_ok($$select public.rider_advance_errand(pg_temp.eid('pa main'), 'purchasing')$$, '42501', null, 'rider_advance_errand refuses anon');
select throws_ok($$select public.cancel_active_errand(pg_temp.eid('pa main'))$$, '42501', null, 'cancel_active_errand refuses anon');
set local role authenticated;
select is(pg_temp.st('pa main'), 'confirmed/r_pick', 'rider_advance_errand and cancel_active_errand refusals leave pa main confirmed');
select pg_temp.as_('r_pick');
select lives_ok($$select public.rider_advance_errand(pg_temp.eid('pa main'), 'purchasing')$$, 'rider_advance_errand works for r_pick');

-- 3d. purchasing: rider_submit_receipt, rider_report_wrong_pin
select pg_temp.upload('errand-receipts', pg_temp.eid('pa main') || '/r.jpg', 'r_pick');
select pg_temp.as_('c_own');
select throws_ok($$select public.rider_submit_receipt(pg_temp.eid('pa main'), pg_temp.receipt_photo(pg_temp.eid('pa main')), 'image/jpeg', 8000)$$, null, null, 'rider_submit_receipt refuses c_own');
select throws_ok($$select public.rider_report_wrong_pin(pg_temp.eid('pa main'), 'dropoff', 'House is two streets over')$$, null, null, 'rider_report_wrong_pin refuses c_own');
select pg_temp.as_('c_other');
select throws_ok($$select public.rider_submit_receipt(pg_temp.eid('pa main'), pg_temp.receipt_photo(pg_temp.eid('pa main')), 'image/jpeg', 8000)$$, null, null, 'rider_submit_receipt refuses c_other');
select throws_ok($$select public.rider_report_wrong_pin(pg_temp.eid('pa main'), 'dropoff', 'House is two streets over')$$, null, null, 'rider_report_wrong_pin refuses c_other');
select pg_temp.as_('c_susp');
select throws_ok($$select public.rider_submit_receipt(pg_temp.eid('pa main'), pg_temp.receipt_photo(pg_temp.eid('pa main')), 'image/jpeg', 8000)$$, null, null, 'rider_submit_receipt refuses c_susp');
select throws_ok($$select public.rider_report_wrong_pin(pg_temp.eid('pa main'), 'dropoff', 'House is two streets over')$$, null, null, 'rider_report_wrong_pin refuses c_susp');
select pg_temp.as_('r_other');
select throws_ok($$select public.rider_submit_receipt(pg_temp.eid('pa main'), pg_temp.receipt_photo(pg_temp.eid('pa main')), 'image/jpeg', 8000)$$, null, null, 'rider_submit_receipt refuses r_other');
select throws_ok($$select public.rider_report_wrong_pin(pg_temp.eid('pa main'), 'dropoff', 'House is two streets over')$$, null, null, 'rider_report_wrong_pin refuses r_other');
select pg_temp.as_('r_pend');
select throws_ok($$select public.rider_submit_receipt(pg_temp.eid('pa main'), pg_temp.receipt_photo(pg_temp.eid('pa main')), 'image/jpeg', 8000)$$, null, null, 'rider_submit_receipt refuses r_pend');
select throws_ok($$select public.rider_report_wrong_pin(pg_temp.eid('pa main'), 'dropoff', 'House is two streets over')$$, null, null, 'rider_report_wrong_pin refuses r_pend');
set local role anon;
select pg_temp.as_('anon');
select throws_ok($$select public.rider_submit_receipt(pg_temp.eid('pa main'), pg_temp.receipt_photo(pg_temp.eid('pa main')), 'image/jpeg', 8000)$$, '42501', null, 'rider_submit_receipt refuses anon');
select throws_ok($$select public.rider_report_wrong_pin(pg_temp.eid('pa main'), 'dropoff', 'House is two streets over')$$, '42501', null, 'rider_report_wrong_pin refuses anon');
set local role authenticated;
select is(pg_temp.st('pa main'), 'purchasing/r_pick', 'rider_submit_receipt refusals leave pa main purchasing');
select is(pg_temp.q(format('select count(*) from public.errand_receipts where errand_id = %L', pg_temp.eid('pa main'))), '0', 'rider_submit_receipt refusals record no receipt');
select is(pg_temp.q(format('select count(*) from public.job_pin_reports where job_id = %L', pg_temp.eid('pa main'))), '0', 'rider_report_wrong_pin refusals record no report');
select pg_temp.as_('r_pick');
select lives_ok($$select public.rider_report_wrong_pin(pg_temp.eid('pa main'), 'dropoff', 'House is two streets over')$$, 'rider_report_wrong_pin works for r_pick');
select lives_ok($$select public.rider_submit_receipt(pg_temp.eid('pa main'), pg_temp.receipt_photo(pg_temp.eid('pa main')), 'image/jpeg', 8000)$$, 'rider_submit_receipt works for r_pick');

-- 3e. in_transit: rider_submit_dropoff_proof, rider_settle_errand
select pg_temp.upload('job-proofs', pg_temp.eid('pa main') || '/d.jpg', 'r_pick');
select pg_temp.as_('c_own');
select throws_ok($$select public.rider_submit_dropoff_proof(pg_temp.eid('pa main'), pg_temp.eid('pa main') || '/d.jpg', 'image/jpeg')$$, null, null, 'rider_submit_dropoff_proof refuses c_own');
select pg_temp.as_('c_other');
select throws_ok($$select public.rider_submit_dropoff_proof(pg_temp.eid('pa main'), pg_temp.eid('pa main') || '/d.jpg', 'image/jpeg')$$, null, null, 'rider_submit_dropoff_proof refuses c_other');
select pg_temp.as_('c_susp');
select throws_ok($$select public.rider_submit_dropoff_proof(pg_temp.eid('pa main'), pg_temp.eid('pa main') || '/d.jpg', 'image/jpeg')$$, null, null, 'rider_submit_dropoff_proof refuses c_susp');
select pg_temp.as_('r_other');
select throws_ok($$select public.rider_submit_dropoff_proof(pg_temp.eid('pa main'), pg_temp.eid('pa main') || '/d.jpg', 'image/jpeg')$$, null, null, 'rider_submit_dropoff_proof refuses r_other');
select pg_temp.as_('r_pend');
select throws_ok($$select public.rider_submit_dropoff_proof(pg_temp.eid('pa main'), pg_temp.eid('pa main') || '/d.jpg', 'image/jpeg')$$, null, null, 'rider_submit_dropoff_proof refuses r_pend');
set local role anon;
select pg_temp.as_('anon');
select throws_ok($$select public.rider_submit_dropoff_proof(pg_temp.eid('pa main'), pg_temp.eid('pa main') || '/d.jpg', 'image/jpeg')$$, '42501', null, 'rider_submit_dropoff_proof refuses anon');
set local role authenticated;
select is(pg_temp.st('pa main'), 'in_transit/r_pick', 'rider_submit_dropoff_proof refusals leave pa main in transit');
select is(pg_temp.q(format('select count(*) from public.job_proofs where job_id = %L', pg_temp.eid('pa main'))), '0', 'rider_submit_dropoff_proof refusals record no proof');
select pg_temp.as_('r_pick');
select lives_ok($$select public.rider_submit_dropoff_proof(pg_temp.eid('pa main'), pg_temp.eid('pa main') || '/d.jpg', 'image/jpeg')$$, 'rider_submit_dropoff_proof works for r_pick');
-- Settle refusals run once the drop-off proof exists, so only the actor differs from the success.
select pg_temp.as_('c_own');
select throws_ok($$select public.rider_settle_errand(pg_temp.eid('pa main'), 200000)$$, null, null, 'rider_settle_errand refuses c_own');
select pg_temp.as_('c_other');
select throws_ok($$select public.rider_settle_errand(pg_temp.eid('pa main'), 200000)$$, null, null, 'rider_settle_errand refuses c_other');
select pg_temp.as_('c_susp');
select throws_ok($$select public.rider_settle_errand(pg_temp.eid('pa main'), 200000)$$, null, null, 'rider_settle_errand refuses c_susp');
select pg_temp.as_('r_other');
select throws_ok($$select public.rider_settle_errand(pg_temp.eid('pa main'), 200000)$$, null, null, 'rider_settle_errand refuses r_other');
select pg_temp.as_('r_pend');
select throws_ok($$select public.rider_settle_errand(pg_temp.eid('pa main'), 200000)$$, null, null, 'rider_settle_errand refuses r_pend');
set local role anon;
select pg_temp.as_('anon');
select throws_ok($$select public.rider_settle_errand(pg_temp.eid('pa main'), 200000)$$, '42501', null, 'rider_settle_errand refuses anon');
set local role authenticated;
select is(pg_temp.st('pa main'), 'in_transit/r_pick', 'rider_settle_errand refusals leave pa main in transit');
select is(pg_temp.q(format('select count(*) from public.errand_settlements where errand_id = %L', pg_temp.eid('pa main'))), '0', 'rider_settle_errand refusals record no settlement');
select pg_temp.as_('r_pick');
select lives_ok($$select public.rider_settle_errand(pg_temp.eid('pa main'), 200000)$$, 'rider_settle_errand works for r_pick');
select is(pg_temp.st('pa main'), 'delivered/r_pick', 'pa main is delivered');

-- 4. 'pa case': r_pick can't drop it mid-shopping (cancel_active_errand); ops cancel it and settle the case ---------------
select pg_temp.as_('c_own');
create temp table qc as select * from public.quote_delivery('bogo-city', 'pabili', 124.0, 11.059, 124.0, 11.05, 10000);
select public.create_errand_v2((select id from qc), 'rider_fronts_cod', 10000, 'Plaza', 'pa case');
select public.customer_select_rider(pg_temp.eid('pa case'), pg_temp.u('r_pick'));
select pg_temp.as_('r_pick');
select public.rider_accept_errand(pg_temp.eid('pa case'));
select public.rider_advance_errand(pg_temp.eid('pa case'), 'purchasing');
select throws_ok($$select public.cancel_active_errand(pg_temp.eid('pa case'))$$, '42501', null, 'cancel_active_errand refuses r_pick');
select is(pg_temp.st('pa case'), 'purchasing/r_pick', 'the refusal leaves pa case shopping');
set local role service_role;
select lives_ok($$select public.admin_cancel_errand(pg_temp.u('adm'), pg_temp.eid('pa case'), 'Rider asked ops to cancel mid-shopping')$$, 'admin_cancel_errand works for adm mid-shopping');
set local role authenticated;
select isnt(pg_temp.case_id(), null, 'cancelling pa case opens a cancel case');

set local role service_role;
select throws_ok($$select public.admin_resolve_cancel_case(pg_temp.u('c_other'), pg_temp.case_id(), 'rider_kept_goods', null, null, false)$$, null, null, 'admin_resolve_cancel_case refuses notadm');
set local role authenticated;
select pg_temp.as_('c_own');
select throws_ok($$select public.admin_resolve_cancel_case(pg_temp.u('adm'), pg_temp.case_id(), 'rider_kept_goods', null, null, false)$$, '42501', null, 'admin_resolve_cancel_case refuses c_own');
select is(pg_temp.q(format('select status from public.errand_cancel_cases where id = %L', pg_temp.case_id())), 'open', 'admin_resolve_cancel_case refusals leave the case open');
set local role service_role;
select lives_ok($$select public.admin_resolve_cancel_case(pg_temp.u('adm'), pg_temp.case_id(), 'rider_kept_goods', null, null, false)$$, 'admin_resolve_cancel_case works for adm');
set local role authenticated;

-- 5. Padeliver 'pd seller': customer_attach_seller_proof, then ops cancel it (admin_cancel_errand) ------
select pg_temp.as_('c_own');
create temp table qp as select * from public.quote_delivery('bogo-city', 'padeliver', 124.0, 11.059, 124.0, 11.05, 50000);
select public.create_errand_v2((select id from qp), 'customer_paid_seller', 0, 'Blue gate', 'pd seller');
select pg_temp.upload('job-proofs', pg_temp.eid('pd seller') || '/seller.jpg', 'c_own');
select pg_temp.as_('c_other');
select throws_ok($$select public.customer_attach_seller_proof(pg_temp.eid('pd seller'), pg_temp.eid('pd seller') || '/seller.jpg', 'Paid by GCash')$$, null, null, 'customer_attach_seller_proof refuses c_other');
select pg_temp.as_('c_susp');
select throws_ok($$select public.customer_attach_seller_proof(pg_temp.eid('pd seller'), pg_temp.eid('pd seller') || '/seller.jpg', 'Paid by GCash')$$, null, null, 'customer_attach_seller_proof refuses c_susp');
select pg_temp.as_('r_pick');
select throws_ok($$select public.customer_attach_seller_proof(pg_temp.eid('pd seller'), pg_temp.eid('pd seller') || '/seller.jpg', 'Paid by GCash')$$, null, null, 'customer_attach_seller_proof refuses r_pick');
select pg_temp.as_('r_other');
select throws_ok($$select public.customer_attach_seller_proof(pg_temp.eid('pd seller'), pg_temp.eid('pd seller') || '/seller.jpg', 'Paid by GCash')$$, null, null, 'customer_attach_seller_proof refuses r_other');
select pg_temp.as_('r_pend');
select throws_ok($$select public.customer_attach_seller_proof(pg_temp.eid('pd seller'), pg_temp.eid('pd seller') || '/seller.jpg', 'Paid by GCash')$$, null, null, 'customer_attach_seller_proof refuses r_pend');
set local role anon;
select pg_temp.as_('anon');
select throws_ok($$select public.customer_attach_seller_proof(pg_temp.eid('pd seller'), pg_temp.eid('pd seller') || '/seller.jpg', 'Paid by GCash')$$, '42501', null, 'customer_attach_seller_proof refuses anon');
set local role authenticated;
select is(pg_temp.q(format('select count(*) from public.errand_seller_proofs where errand_id = %L', pg_temp.eid('pd seller'))), '0', 'customer_attach_seller_proof refusals record no proof');
select pg_temp.as_('c_own');
select lives_ok($$select public.customer_attach_seller_proof(pg_temp.eid('pd seller'), pg_temp.eid('pd seller') || '/seller.jpg', 'Paid by GCash')$$, 'customer_attach_seller_proof works for c_own');

set local role service_role;
select throws_ok($$select public.admin_cancel_errand(pg_temp.u('c_other'), pg_temp.eid('pd seller'), 'Customer asked us to cancel')$$, null, null, 'admin_cancel_errand refuses notadm');
set local role authenticated;
select pg_temp.as_('c_own');
select throws_ok($$select public.admin_cancel_errand(pg_temp.u('adm'), pg_temp.eid('pd seller'), 'Customer asked us to cancel')$$, '42501', null, 'admin_cancel_errand refuses c_own');
select is(pg_temp.st('pd seller'), 'awaiting_rider', 'admin_cancel_errand refusals leave pd seller open');
set local role service_role;
select lives_ok($$select public.admin_cancel_errand(pg_temp.u('adm'), pg_temp.eid('pd seller'), 'Customer asked us to cancel')$$, 'admin_cancel_errand works for adm');
set local role authenticated;

-- 6. 'pa expire': r_other never answers, c_own takes the errand back --------------------------------
select pg_temp.as_('c_own');
create temp table qe as select * from public.quote_delivery('bogo-city', 'pabili', 124.0, 11.059, 124.0, 11.05, 10000);
select public.create_errand_v2((select id from qe), 'rider_fronts_cod', 10000, 'Plaza', 'pa expire');
select public.customer_select_rider(pg_temp.eid('pa expire'), pg_temp.u('r_other'));
reset role;
update public.errands set confirm_expires_at = now() - interval '1 second' where description = 'pa expire';
set local role authenticated;
-- Here r_other is the picked rider and r_pick the bystander.
select pg_temp.as_('c_other');
select throws_ok($$select public.customer_expire_rider_confirm(pg_temp.eid('pa expire'))$$, null, null, 'customer_expire_rider_confirm refuses c_other');
select pg_temp.as_('c_susp');
select throws_ok($$select public.customer_expire_rider_confirm(pg_temp.eid('pa expire'))$$, null, null, 'customer_expire_rider_confirm refuses c_susp');
select pg_temp.as_('r_other');
select throws_ok($$select public.customer_expire_rider_confirm(pg_temp.eid('pa expire'))$$, null, null, 'customer_expire_rider_confirm refuses r_other (the picked rider)');
select pg_temp.as_('r_pick');
select throws_ok($$select public.customer_expire_rider_confirm(pg_temp.eid('pa expire'))$$, null, null, 'customer_expire_rider_confirm refuses r_pick');
select pg_temp.as_('r_pend');
select throws_ok($$select public.customer_expire_rider_confirm(pg_temp.eid('pa expire'))$$, null, null, 'customer_expire_rider_confirm refuses r_pend');
set local role anon;
select pg_temp.as_('anon');
select throws_ok($$select public.customer_expire_rider_confirm(pg_temp.eid('pa expire'))$$, '42501', null, 'customer_expire_rider_confirm refuses anon');
set local role authenticated;
select is(pg_temp.st('pa expire'), 'awaiting_confirm/r_other', 'customer_expire_rider_confirm refusals leave pa expire with r_other');
select pg_temp.as_('c_own');
select lives_ok($$select public.customer_expire_rider_confirm(pg_temp.eid('pa expire'))$$, 'customer_expire_rider_confirm works for c_own');
select is(pg_temp.st('pa expire'), 'awaiting_rider', 'pa expire is back with c_own');

-- 7. Admin RPCs on riders, credit, reports and customers ---------------------------------------------------
insert into snap values
  ('ledger', pg_temp.q(format('select count(*) from public.rider_credit_ledger where rider_id = %L', pg_temp.u('r_pick')))),
  ('kyc_events', pg_temp.q(format('select count(*) from public.rider_kyc_events where rider_id = %L', pg_temp.u('r_pend'))));

set local role service_role;
select throws_ok($$select public.admin_review_topup(pg_temp.u('c_other'), pg_temp.topup(), true, null)$$, null, null, 'admin_review_topup refuses notadm');
select throws_ok($$select public.admin_adjust_rider_credit(pg_temp.u('c_other'), pg_temp.u('r_pick'), 5000, 'Goodwill credit for testing')$$, null, null, 'admin_adjust_rider_credit refuses notadm');
select throws_ok($$select public.admin_customers(pg_temp.u('c_other'))$$, null, null, 'admin_customers refuses notadm');
select throws_ok($$select public.admin_add_expense(pg_temp.u('c_other'), '2024-01-05', 100, 'sms', 'Semaphore', null)$$, '42501', null, 'admin_add_expense refuses notadm');
select throws_ok($$select public.admin_void_expense(pg_temp.u('c_other'), gen_random_uuid(), 'Entered by mistake')$$, '42501', null, 'admin_void_expense refuses notadm');
select throws_ok($$select public.admin_finance_months(pg_temp.u('c_other'), '2024-01-01')$$, '42501', null, 'admin_finance_months refuses notadm');
select throws_ok($$select public.admin_review_pin_report(pg_temp.u('c_other'), pg_temp.pin_report(), 'Checked the map')$$, null, null, 'admin_review_pin_report refuses notadm');
select throws_ok($$select public.admin_review_kyc_document(pg_temp.u('c_other'), pg_temp.u('r_pend'), 'government_id', true, null, pg_temp.kyc_at())$$, null, null, 'admin_review_kyc_document refuses notadm');
select throws_ok($$select public.admin_release_rider_claims(pg_temp.u('c_other'), pg_temp.u('r_pend'))$$, null, null, 'admin_release_rider_claims refuses notadm');
select throws_ok($$select public.admin_set_rider_status(pg_temp.u('c_other'), pg_temp.u('r_pend'), 'rejected', 'Plate photo is unreadable', pg_temp.kyc_at())$$, null, null, 'admin_set_rider_status refuses notadm');
set local role authenticated;
select pg_temp.as_('c_own');
select throws_ok($$select public.admin_review_topup(pg_temp.u('adm'), pg_temp.topup(), true, null)$$, '42501', null, 'admin_review_topup refuses c_own');
select throws_ok($$select public.admin_adjust_rider_credit(pg_temp.u('adm'), pg_temp.u('r_pick'), 5000, 'Goodwill credit for testing')$$, '42501', null, 'admin_adjust_rider_credit refuses c_own');
select throws_ok($$select public.admin_customers(pg_temp.u('adm'))$$, '42501', null, 'admin_customers refuses c_own');
select throws_ok($$select public.admin_add_expense(pg_temp.u('adm'), '2024-01-05', 100, 'sms', 'Semaphore', null)$$, '42501', null, 'admin_add_expense refuses c_own');
select throws_ok($$select public.admin_void_expense(pg_temp.u('adm'), gen_random_uuid(), 'Entered by mistake')$$, '42501', null, 'admin_void_expense refuses c_own');
select throws_ok($$select public.admin_finance_months(pg_temp.u('adm'), '2024-01-01')$$, '42501', null, 'admin_finance_months refuses c_own');
select throws_ok($$select public.admin_review_pin_report(pg_temp.u('adm'), pg_temp.pin_report(), 'Checked the map')$$, '42501', null, 'admin_review_pin_report refuses c_own');
select throws_ok($$select public.admin_review_kyc_document(pg_temp.u('adm'), pg_temp.u('r_pend'), 'government_id', true, null, pg_temp.kyc_at())$$, '42501', null, 'admin_review_kyc_document refuses c_own');
select throws_ok($$select public.admin_release_rider_claims(pg_temp.u('adm'), pg_temp.u('r_pend'))$$, '42501', null, 'admin_release_rider_claims refuses c_own');
select throws_ok($$select public.admin_set_rider_status(pg_temp.u('adm'), pg_temp.u('r_pend'), 'rejected', 'Plate photo is unreadable', pg_temp.kyc_at())$$, '42501', null, 'admin_set_rider_status refuses c_own');
select throws_ok($$select public.admin_rider_credit_balances(array[pg_temp.u('r_pick')])$$, '42501', null, 'admin_rider_credit_balances refuses c_own');
select is(pg_temp.q(format('select status from public.rider_credit_topups where id = %L', pg_temp.topup())), 'pending', 'admin_review_topup refusals leave the top-up pending');
select is(pg_temp.q(format('select count(*) from public.rider_credit_ledger where rider_id = %L', pg_temp.u('r_pick'))), (select v from snap where k = 'ledger'), 'admin_adjust_rider_credit and admin_review_topup refusals add no ledger entry');
select is(pg_temp.q(format('select status || coalesce(reviewed_by::text, '''') from public.job_pin_reports where id = %L', pg_temp.pin_report())), 'open', 'admin_review_pin_report refusals leave the report open');
select is(pg_temp.q(format('select string_agg(distinct review_status, '','') from public.rider_kyc_documents where rider_id = %L', pg_temp.u('r_pend'))), 'pending', 'admin_review_kyc_document refusals review no document');
select is(pg_temp.q(format('select count(*) from public.rider_kyc_events where rider_id = %L', pg_temp.u('r_pend'))), (select v from snap where k = 'kyc_events'), 'admin_release_rider_claims refusals log nothing');
select is(pg_temp.q(format('select kyc_status from public.rider_profiles where profile_id = %L', pg_temp.u('r_pend'))), 'pending', 'admin_set_rider_status refusals leave r_pend pending');

set local role service_role;
select lives_ok($$select public.admin_review_topup(pg_temp.u('adm'), pg_temp.topup(), true, null, 30000)$$, 'admin_review_topup works for adm');
select lives_ok($$select public.admin_adjust_rider_credit(pg_temp.u('adm'), pg_temp.u('r_pick'), 5000, 'Goodwill credit for testing')$$, 'admin_adjust_rider_credit works for adm');
select lives_ok($$select public.admin_customers(pg_temp.u('adm'))$$, 'admin_customers works for adm');
select lives_ok($$select public.admin_rider_credit_balances(array[pg_temp.u('r_pick')])$$, 'admin_rider_credit_balances works for service_role');
select lives_ok($$select public.admin_review_pin_report(pg_temp.u('adm'), pg_temp.pin_report(), 'Checked the map')$$, 'admin_review_pin_report works for adm');
select lives_ok($$select public.admin_review_kyc_document(pg_temp.u('adm'), pg_temp.u('r_pend'), 'government_id', true, null, pg_temp.kyc_at())$$, 'admin_review_kyc_document works for adm');
select lives_ok($$select public.admin_release_rider_claims(pg_temp.u('adm'), pg_temp.u('r_pend'))$$, 'admin_release_rider_claims works for adm');
select lives_ok($$select public.admin_set_rider_status(pg_temp.u('adm'), pg_temp.u('r_pend'), 'rejected', 'Plate photo is unreadable', pg_temp.kyc_at())$$, 'admin_set_rider_status works for adm');
set local role authenticated;

-- 8. RLS reads: each actor sees only their own rows -------------------------------------------------------
select ok(pg_temp.own('rider_credit_ledger', 'rider_id', 'r_pick') > 0 and pg_temp.own('delivery_quotes', 'customer_id', 'c_own') > 0, 'own-row fixtures exist');

select pg_temp.as_('c_own');
select is((select count(id) from public.profiles), 1::bigint, 'c_own reads only their own profile');
select is((select count(*) from public.errands), 5::bigint, 'c_own reads their 5 errands (pa v2, pa main, pa case, pd seller, pa expire)');
select is((select count(*) from public.errand_receipts), 1::bigint, 'c_own reads the receipt of their errand');
select is((select count(*) from public.job_proofs), 1::bigint, 'c_own reads the drop-off proof of their errand');
select is((select count(*) from public.rider_credit_ledger), 0::bigint, 'c_own reads no rider credit');
select is((select count(*) from public.errand_cancel_cases), 0::bigint, 'c_own reads no cancel case (rider-only policy)');
select throws_ok($$select count(*) from public.customer_status_events$$, '42501', null, 'c_own cannot read customer_status_events');
select is((select count(*) from public.delivery_quotes), pg_temp.own('delivery_quotes', 'customer_id', 'c_own'), 'c_own reads only their own quotes');
select is((select count(*) from public.customer_addresses), 1::bigint, 'c_own reads only their own address');
select is((select count(rider_id) from public.rider_kyc_documents), 0::bigint, 'c_own reads no KYC document');
select is((select count(*) from storage.objects where bucket_id = 'errand-receipts'), 1::bigint, 'c_own opens the receipt photo of their errand');
select is((select count(*) from storage.objects where bucket_id = 'job-proofs'), 2::bigint, 'c_own opens the drop-off photo and their seller screenshot');
select is((select count(*) from storage.objects where bucket_id = 'kyc-documents'), 0::bigint, 'c_own opens no KYC file');

select pg_temp.as_('c_other');
select is((select count(id) from public.profiles), 1::bigint, 'c_other reads only their own profile');
select is((select count(*) from public.errands), 0::bigint, 'c_other reads none of c_own''s errands');
select is((select count(*) from public.errand_receipts), 0::bigint, 'c_other reads no receipt');
select is((select count(*) from public.job_proofs), 0::bigint, 'c_other reads no proof');
select is((select count(*) from public.rider_credit_ledger), 0::bigint, 'c_other reads no rider credit');
select is((select count(*) from public.errand_cancel_cases), 0::bigint, 'c_other reads no cancel case');
select throws_ok($$select count(*) from public.customer_status_events$$, '42501', null, 'c_other cannot read customer_status_events');
select is((select count(*) from public.delivery_quotes), 1::bigint, 'c_other reads only their own quote');
select is((select count(*) from public.customer_addresses), 1::bigint, 'c_other reads only their own address');
select is((select count(rider_id) from public.rider_kyc_documents), 0::bigint, 'c_other reads no KYC document');
select is((select count(*) from storage.objects where bucket_id in ('errand-receipts', 'job-proofs', 'kyc-documents')), 0::bigint, 'c_other opens no private file');

select pg_temp.as_('c_susp');
select is((select count(id) from public.profiles), 1::bigint, 'c_susp reads only their own profile');
select is((select count(*) from public.errands), 0::bigint, 'c_susp reads no errand');
select is((select count(*) from public.errand_receipts), 0::bigint, 'c_susp reads no receipt');
select is((select count(*) from public.job_proofs), 0::bigint, 'c_susp reads no proof');
select is((select count(*) from public.rider_credit_ledger), 0::bigint, 'c_susp reads no rider credit');
select is((select count(*) from public.errand_cancel_cases), 0::bigint, 'c_susp reads no cancel case');
select throws_ok($$select count(*) from public.customer_status_events$$, '42501', null, 'c_susp cannot read customer_status_events (not even their own suspension)');
select is((select count(*) from public.delivery_quotes), 1::bigint, 'c_susp reads only their own quote');
select is((select count(*) from public.customer_addresses), 0::bigint, 'c_susp reads no address');
select is((select count(rider_id) from public.rider_kyc_documents), 0::bigint, 'c_susp reads no KYC document');
select is((select count(*) from storage.objects where bucket_id in ('errand-receipts', 'job-proofs', 'kyc-documents')), 0::bigint, 'c_susp opens no private file');

select pg_temp.as_('r_pick');
select is((select count(id) from public.profiles), 1::bigint, 'r_pick reads only their own profile');
select is((select count(*) from public.errands), 2::bigint, 'r_pick reads only the 2 errands they kept (pa main, pa case)');
select is((select count(*) from public.errand_receipts), 1::bigint, 'r_pick reads the receipt of their errand');
select is((select count(*) from public.job_proofs), 1::bigint, 'r_pick reads the proof of their errand');
select is((select count(*) from public.rider_credit_ledger), pg_temp.own('rider_credit_ledger', 'rider_id', 'r_pick'), 'r_pick reads only their own credit ledger');
select is((select count(*) from public.errand_cancel_cases), 1::bigint, 'r_pick reads the case of the errand they dropped');
select throws_ok($$select count(*) from public.customer_status_events$$, '42501', null, 'r_pick cannot read customer_status_events');
select is((select count(*) from public.delivery_quotes), 0::bigint, 'r_pick reads no quote (not even rider fees priced for them)');
select is((select count(*) from public.customer_addresses), 0::bigint, 'r_pick reads no customer address');
select is((select count(rider_id) from public.rider_kyc_documents), 0::bigint, 'r_pick reads no other rider''s KYC document');
select is((select count(*) from storage.objects where bucket_id = 'errand-receipts'), 1::bigint, 'r_pick opens the receipt photo of their errand');
select is((select count(*) from storage.objects where bucket_id = 'job-proofs'), 1::bigint, 'r_pick opens the drop-off photo of their errand (not the screenshot of an errand they never had)');
select is((select count(*) from storage.objects where bucket_id = 'kyc-documents'), 0::bigint, 'r_pick opens no other rider''s KYC file');

select pg_temp.as_('r_other');
select is((select count(id) from public.profiles), 1::bigint, 'r_other reads only their own profile');
select is((select count(*) from public.errands), 0::bigint, 'r_other reads no errand (pa expire left them when it expired)');
select is((select count(*) from public.errand_receipts), 0::bigint, 'r_other reads no receipt of the picked errand');
select is((select count(*) from public.job_proofs), 0::bigint, 'r_other reads no proof of the picked errand');
select is((select count(*) from public.rider_credit_ledger), pg_temp.own('rider_credit_ledger', 'rider_id', 'r_other'), 'r_other reads only their own credit ledger');
select is((select count(*) from public.errand_cancel_cases), 0::bigint, 'r_other reads no cancel case');
select throws_ok($$select count(*) from public.customer_status_events$$, '42501', null, 'r_other cannot read customer_status_events');
select is((select count(*) from public.delivery_quotes), 0::bigint, 'r_other reads no quote');
select is((select count(*) from public.customer_addresses), 0::bigint, 'r_other reads no customer address');
select is((select count(rider_id) from public.rider_kyc_documents), 0::bigint, 'r_other reads no KYC document');
select is((select count(*) from storage.objects where bucket_id in ('errand-receipts', 'job-proofs', 'kyc-documents')), 0::bigint, 'r_other opens no private file');

select pg_temp.as_('r_pend');
select is((select count(id) from public.profiles), 1::bigint, 'r_pend reads only their own profile');
select is((select count(*) from public.errands), 0::bigint, 'r_pend reads no errand');
select is((select count(*) from public.errand_receipts), 0::bigint, 'r_pend reads no receipt');
select is((select count(*) from public.job_proofs), 0::bigint, 'r_pend reads no proof');
select is((select count(*) from public.rider_credit_ledger), 0::bigint, 'r_pend reads no credit ledger');
select is((select count(*) from public.errand_cancel_cases), 0::bigint, 'r_pend reads no cancel case');
select throws_ok($$select count(*) from public.customer_status_events$$, '42501', null, 'r_pend cannot read customer_status_events');
select is((select count(*) from public.delivery_quotes), 0::bigint, 'r_pend reads no quote');
select is((select count(*) from public.customer_addresses), 0::bigint, 'r_pend reads no customer address');
select is((select count(rider_id) from public.rider_kyc_documents), 7::bigint, 'r_pend reads only their own 7 KYC documents');
select is((select count(*) from storage.objects where bucket_id = 'kyc-documents'), 1::bigint, 'r_pend opens only their own KYC file');
select is((select count(*) from storage.objects where bucket_id in ('errand-receipts', 'job-proofs')), 0::bigint, 'r_pend opens no errand file');

set local role anon;
select pg_temp.as_('anon');
select ok(not has_any_column_privilege('anon', 'public.' || t, 'select'), 'anon cannot read ' || t)
from unnest(array['profiles', 'errands', 'errand_receipts', 'job_proofs', 'rider_credit_ledger', 'errand_cancel_cases',
  'customer_status_events', 'delivery_quotes', 'customer_addresses', 'rider_kyc_documents']) as t;
select is((select count(*) from storage.objects where bucket_id in ('errand-receipts', 'job-proofs', 'kyc-documents')), 0::bigint, 'anon opens no private file');
reset role;

select * from finish();
rollback;
