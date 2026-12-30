-- Permission matrix (RISK_SCENARIOS P1): every public function has an expected audience, and its
-- EXECUTE grants for anon / authenticated / service_role match it; SECURITY DEFINER functions pin
-- search_path; every public table has RLS on and no anon writes. Run with: pnpm test:db
--
-- Adding a function? Add a row to expected_fn below, or fn_all_listed fails.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

-- class: 'client'   = authenticated may execute, anon may not
--        'service'  = service_role only (admin_* and server-side helpers)
--        'internal' = nobody outside the database (triggers, helpers called by other functions)
--        'public'   = anon may execute (only support_contact, F7.4, 20251226090000)
create temp table expected_fn (name text primary key, class text not null check (class in ('client','service','internal','public')));
grant select on expected_fn to public;

insert into expected_fn (name, class) values
  -- service: web-admin calls these through createServiceClient()
  ('admin_adjust_rider_credit', 'service'),
  ('admin_add_expense', 'service'),             -- F7.9
  ('admin_void_expense', 'service'),            -- F7.9
  ('admin_finance_months', 'service'),          -- F7.9
  ('admin_answer_budget', 'service'),           -- F6.5
  ('admin_cancel_errand', 'service'),
  ('admin_customers', 'service'),
  ('admin_errand_messages', 'service'),        -- F5.5: ops reads a thread
  ('admin_release_rider_claims', 'service'),
  ('admin_resolve_cancel_case', 'service'),
  ('admin_review_kyc_document', 'service'),
  ('admin_review_message_report', 'service'),
  ('admin_review_pin_report', 'service'),
  ('admin_review_topup', 'service'),            -- F6.3: 5 args since 20260104090000 (verified amount); old 4-arg dropped
  ('admin_rider_credit_balances', 'service'),
  ('admin_set_customer_status', 'service'),
  ('admin_set_customer_trust_settings', 'service'),
  ('admin_set_payment_settings', 'service'),    -- F6.3: 9 args since 20260104090000 (trailing switches); old 6-arg dropped
  ('admin_set_rider_status', 'service'),
  ('admin_set_zone_fare', 'service'),           -- F7.5: 6 args since 20260105090000 (expected version, zone name); old 4-arg dropped
  ('assert_admin_profile', 'service'),
  ('create_errand', 'service'),               -- old create path, revoked from apps (ADR-031); tests call it as service_role
  ('expire_stale_rider_confirms', 'service'),  -- cron job
  ('kyc_record_upload', 'service'),            -- kyc-upload Edge Function, service key
  ('push_claim', 'service'),                  -- send-push Edge Function, service key (F5.6)
  ('push_finish', 'service'),                 -- send-push Edge Function, service key (F5.6)
  ('purge_delivery_quotes', 'service'),        -- cron job
  ('set_profile_role', 'service'),             -- ops-only role change; refuses anyone but service_role/postgres
  -- F6.3 PayMongo top-ups (20260111090000): Edge Functions (service key) and web-admin
  ('payment_attach_checkout', 'service'),   -- paymongo-topup
  ('payment_mark_start_failed', 'service'),        -- paymongo-topup
  ('payment_record_webhook', 'service'),           -- paymongo-webhook: the inbox
  ('payment_finish_webhook', 'service'),           -- paymongo-webhook
  ('payment_settle_topup', 'service'),             -- paymongo-webhook and paymongo-reconcile: the only credit path
  ('payment_record_fee', 'service'),               -- paymongo-reconcile
  ('payment_open_reconciliation_run', 'service'),  -- paymongo-reconcile
  ('payment_add_reconciliation_item', 'service'),  -- paymongo-reconcile
  ('payment_close_reconciliation_run', 'service'), -- paymongo-reconcile
  ('payment_pending_for_sweep', 'service'),        -- paymongo-reconcile
  ('payment_topups_for_daily', 'service'),       -- paymongo-reconcile: the daily check (20260111090000)
  ('admin_resolve_topup_review', 'service'),      -- web-admin: a paid payment in review
  ('admin_resolve_reconciliation_item', 'service'), -- web-admin: Needs attention
  -- client: the mobile app calls these with the signed-in user's JWT
  ('cancel_active_errand', 'client'),
  ('create_errand_v2', 'client'),
  ('customer_attach_seller_proof', 'client'),
  ('customer_cancel_errand', 'client'),
  ('customer_complete_profile', 'client'),
  ('customer_match_riders', 'client'),          -- F2.2: the rider list for the caller's own errand (20251219090000)
  ('customer_request_fastest_rider', 'client'), -- F2.8: offer the errand to the closest riders (20251230090000)
  ('customer_fastest_offer_state', 'client'),   -- F2.8: offers open / widened / fallback (20251230090000)
  ('rider_open_offers', 'client'),              -- F2.8: the rider's open offers (20251230090000)
  ('rider_accept_offer', 'client'),             -- F2.8: first accept wins (20251230090000)
  ('rider_decline_offer', 'client'),            -- F2.8: pass on an offer (20251230090000)
  ('customer_expire_rider_confirm', 'client'), -- customer RPC by design (20251127170000); no app caller today
  ('customer_select_rider', 'client'),
  ('customer_select_rider_v2', 'client'),
  ('customer_zone_at', 'client'),              -- helper, but the app calls it (customer-address.ts)
  ('ensure_user_profile', 'client'),           -- customer RPC by design (20251128120000); no app caller today
  ('errand_threads', 'client'),                -- F5.5: the Messages tab
  ('match_riders_nearby', 'internal'),         -- called by customer_match_riders and quote_rider_fees (20251219090000)
  ('mark_errand_messages_read', 'client'),
  ('customer_rider_position', 'client'),     -- F5.3: the customer follows their rider (20260113090000)
  ('nearby_riders_preview', 'client'),         -- Home map rider cells (20251210090000)
  ('register_push_token', 'client'),          -- F5.6: the app registers its Expo push token
  ('unregister_push_token', 'client'),        -- F5.6: sign-out removes the token
  ('quote_delivery', 'client'),
  ('rate_errand', 'client'),                  -- F7.3 ratings (20251214090000)
  ('errand_rating_states', 'client'),
  ('rider_rating_summaries', 'client'),
  ('set_suki', 'client'),                     -- F9.5 suki (20251215090000)
  ('suki_states', 'client'),
  ('my_sukis', 'client'),
  ('rider_errand_is_suki', 'client'),
  ('quote_rider_fees', 'client'),
  ('report_errand_message', 'client'),
  ('rider_accept_errand', 'client'),
  ('rider_accept_kyc_consent', 'client'),
  ('rider_advance_errand', 'client'),
  ('rider_credit_summary', 'client'),          -- F6.3: adds online_enabled, manual_enabled (20260104090000)
  ('rider_decline_errand', 'client'),
  ('rider_errand_customer', 'client'),
  ('support_contact', 'public'),            -- F7.4: support phone / Facebook link before sign-in (20251226090000)
  ('admin_set_support_contact', 'service'),   -- F7.4: ops sets them (20251226090000)
  ('account_delete', 'service'),              -- F1.15: via delete-account with the caller's verified id (20260106090000)
  ('rider_release_errand', 'client'),         -- F5.2: the rider gives a job back (20251217090000)
  ('job_photo_is_recorded', 'client'),        -- F2.5/F3.4: rider leftover-photo delete policies call it as the caller (20251224090000)
  ('rider_request_budget', 'client'),           -- F6.5
  ('customer_answer_budget', 'client'),         -- F6.5
  ('rider_register', 'client'),
  ('rider_report_wrong_pin', 'client'),
  ('rider_request_topup', 'client'),
  ('rider_start_online_topup', 'client'),       -- F6.3: via paymongo-topup with the rider's JWT (20260111090000)
  ('rider_cancel_online_topup', 'client'),      -- F6.3 (20260111090000)
  ('rider_save_identity', 'client'),
  ('rider_save_vehicle', 'client'),
  ('rider_set_online', 'client'),
  ('rider_set_service_toggles', 'client'),
  ('rider_settle_errand', 'client'),
  ('rider_submit_dropoff_proof', 'client'),
  ('rider_submit_kyc', 'client'),
  ('rider_submit_receipt', 'client'),
  ('rider_update_declared_cash', 'client'),
  ('rider_update_location', 'client'),
  ('save_customer_address', 'client'),
  ('send_errand_message', 'client'),
  -- internal: trigger functions
  ('ensure_rider_presence_row', 'internal'),
  ('errands_rider_fee_lock', 'internal'),
  ('handle_new_user', 'internal'),
  ('profiles_guard_customer_trust', 'internal'),
  ('profiles_guard_deletion', 'internal'),        -- F1.15 (20260106090000)
  ('rider_profiles_guard_deletion', 'internal'),  -- F1.15 (20260106090000)
  ('refuse_deleted_profile', 'internal'),         -- F1.15: no new business with a deleted account (20260106090000)
  ('errands_guard_suspended_customer', 'internal'), -- F1.11: no rider for a suspended customer's order (20260118090000)
  ('profiles_lock_rider_name', 'internal'),
  ('profiles_prevent_self_role_change', 'internal'),
  ('rider_credit_ledger_append_only', 'internal'),
  ('rider_profiles_force_offline', 'internal'),
  ('rider_profiles_guard_protected_columns', 'internal'),
  ('set_updated_at', 'internal'),
  ('zone_fare_config_append_only', 'internal'),
  -- internal: helpers only other functions call
  ('assert_admin_actor', 'internal'),          -- admin_* call it as owner; 20251204160000 revokes it from service_role too
  ('assert_quote_rate', 'internal'),
  ('commission_for_delivery_fee', 'internal'),
  ('credit_release_job_hold', 'internal'),
  ('customer_order_gate', 'internal'),
  ('customer_track_record', 'internal'),
  ('errand_chat_is_open', 'internal'),
  ('errand_delivered_at', 'internal'),
  ('errand_rating_tag_allowed', 'internal'),
  ('suki_errands_together', 'internal'),
  ('rider_short_name', 'internal'),
  ('rider_location_is_fresh', 'internal'),   -- F5.2: the 10-minute location rule
  ('errand_goods_limit_centavos', 'internal'),  -- F6.5
  ('answer_budget_request', 'internal'),        -- F6.5, called by customer_/admin_answer_budget
  ('rider_availability_word', 'internal'),
  ('estimate_road_meters', 'internal'),
  ('fare_for_config', 'internal'),
  ('fare_for_distance', 'internal'),            -- called by fare_for_config
  ('float_reserve_centavos', 'internal'),
  ('kyc_match_key', 'internal'),
  ('log_errand_status_event', 'internal'),
  ('log_rider_kyc_event', 'internal'),
  ('point_or_null', 'internal'),
  ('pricing_meters', 'internal'),
  ('release_errand_float', 'internal'),
  ('release_errand_float_on_cancel', 'internal'),
  ('push_dispatch', 'internal'),               -- trigger + cron: pg_net call to send-push
  ('payment_reconcile_dispatch', 'internal'),   -- F6.3 cron: pg_net call to paymongo-reconcile (20260111090000)
  ('photo_purge_candidates', 'service'),        -- F7.7: files the purge-photos function removes (20260107090000)
  ('photo_purge_dispatch', 'internal'),         -- F7.7 cron: pg_net call to purge-photos (20260107090000)
  ('kyc_purge_candidates', 'service'),          -- F1.16: riders whose KYC is due (20260108090000)
  ('kyc_purge_finish', 'service'),              -- F1.16: removes their KYC rows once the files are gone (20260108090000)
  ('kyc_purge_begin', 'service'),               -- F1.16: freezes one rider and lists their files (20260108090000)
  ('kyc_purge_due', 'internal'),                -- F1.16 (20260108090000)
  ('kyc_purge_in_progress', 'internal'),        -- F1.16 (20260108090000)
  ('rider_profiles_guard_kyc_purge', 'internal'), -- F1.16 trigger (20260108090000)
  ('realtime_notify_users', 'internal'),          -- live updates: one private Broadcast per user (20260112090000)
  ('errands_realtime_notify', 'internal'),        -- trigger (20260112090000)
  ('errand_messages_realtime_notify', 'internal'), -- trigger (20260112090000)
  ('rider_kyc_guard_purge', 'internal'),        -- F1.16 trigger (20260108090000)
  ('kyc_purge_dispatch', 'internal'),           -- F1.16 cron: pg_net call to purge-photos {job: kyc} (20260108090000)
  ('admin_monitoring_snapshot', 'service'),     -- F7.8: admin Monitoring page snapshot (20260109090000)
  ('monitoring_purge_cron_history', 'internal'), -- F7.8 cron: keeps 14 days of cron history (20260109090000)
  ('monitoring_clean_message', 'internal'),     -- F7.8: first line, masked tokens (20260109090000)
  ('push_enqueue', 'internal'),
  ('push_on_errand_change', 'internal'),
  ('expire_stale_jobs', 'internal'),          -- F2.3: timeouts sweep, pg_cron (20251221090000)
  ('expire_job_offers', 'internal'),          -- F2.8: offers sweep, pg_cron (20251230090000)
  ('fastest_make_offers', 'internal'),        -- F2.8: create offers for a round (20251230090000)
  ('fastest_advance_offers', 'internal'),     -- F2.8: expire offers, widen once (20251230090000)
  ('errands_touch_status_changed_at', 'internal'), -- trigger (20251221090000)
  -- ADR-050/051 at the door (20251228090000)
  ('errands_make_handoff_code', 'internal'),   -- trigger: a code for each new errand
  ('new_handoff_code', 'internal'),
  ('settle_errand_at_door', 'internal'),       -- body of rider_settle_errand and rider_settle_without_code
  ('handoff_fallback_check', 'internal'),
  ('rider_arrive_dropoff', 'client'),
  ('rider_check_handoff_code', 'client'),
  ('rider_settle_without_code', 'client'),
  ('customer_attach_item_photos', 'client'),
  ('item_photo_uploads_pending', 'client'),
  ('can_read_errand_item_photos', 'client'),  -- F2.8: item photo read rule incl. offered riders (20251230090000)
  ('customer_report_problem', 'client'),        -- F7.4: post-delivery problem report (20260114090000)
  ('problem_photo_uploads_pending', 'client'),  -- F7.4: upload cap in the storage policy (20260114090000)
  ('admin_resolve_problem_report', 'service'),  -- F7.4 (20260114090000)
  ('customer_add_store', 'client'),            -- F2.7 store directory (20260115090000)
  ('customer_recent_stores', 'client'),        -- F2.7
  ('customer_set_errand_store', 'client'),     -- F2.7
  ('admin_save_store', 'service'),            -- F2.7
  ('admin_review_store', 'service'),          -- F2.7
  ('stores_hide_deleted_customer', 'internal'),  -- F2.7: trigger, account deletion hides pending stores
  ('popular_stores', 'client'),                -- F2.7 ranking: Home's popular stores (20260116090000)
  ('rider_flag_handoff_problem', 'client'),
  ('handoff_code_needed', 'client'),
  ('errand_needs_handoff_code', 'internal'),
  ('admin_resolve_handoff_review', 'service'),
  ('admin_set_handoff_code_min', 'service'),
  ('push_on_kyc_change', 'internal'),
  ('push_on_topup_review', 'internal'),
  ('push_outbox_after_insert', 'internal'),
  ('push_purge', 'internal'),                  -- cron
  ('rider_assert_approved', 'internal'),
  ('rider_assert_kyc_complete', 'internal'),
  ('rider_assert_phone_verified', 'internal'),
  ('rider_available_float_centavos', 'internal'), -- called by match_riders_nearby; apps use @norte/shared
  ('rider_credit_available_centavos', 'internal'),
  ('rider_credit_lock', 'internal'),
  ('rider_kyc_is_editable', 'internal'),
  ('rider_lock_editable', 'internal'),
  ('rider_checked_point', 'internal'),        -- F5.2: rider position checks (20251220090000)
  ('rider_name_is_valid', 'internal'),
  ('rider_required_kyc_kinds', 'internal'),
  ('rider_sync_display_name', 'internal'),
  ('rider_take_claims', 'internal'),
  ('service_fee_for_goods', 'internal'),
  ('tier_cap_centavos', 'internal'),
  ('zone_current_fare', 'internal'),
  -- F9.1 vouchers (20260101090000)
  ('reward_month', 'internal'),
  ('voucher_discount', 'internal'),
  ('voucher_phone_hash', 'internal'),
  ('zone_reward_rules', 'internal'),
  -- F9.1 vouchers (20260101100000)
  ('customer_apply_promo_code', 'client'),
  ('customer_claim_welcome', 'client'),
  ('voucher_issue', 'internal'),
  ('voucher_on_counted_delivery', 'internal'),
  -- F9.1 vouchers (20260101110000)
  ('delivery_quotes_voucher_preview', 'internal'),
  ('errand_voucher_discount', 'internal'),
  ('errands_voucher_lifecycle', 'internal'),
  ('errands_voucher_reserve', 'internal'),
  ('rider_errand_discount', 'client'),
  -- F9.1 vouchers (20260101120000)
  ('admin_create_promo_code', 'service'),
  ('admin_disable_promo_code', 'service'),
  ('admin_reward_report', 'service'),
  ('admin_search_vouchers', 'service'),
  ('admin_set_reward_budget', 'service'),
  ('admin_set_reward_rules', 'service'),
  ('admin_upsert_campaign', 'service'),
  ('admin_void_voucher', 'service'),
  ('expire_customer_vouchers', 'internal'),
  -- F4.1 / F4.5 Pasakay ride settings and fares (20260120090000)
  ('admin_set_ride_discount', 'service'),
  ('admin_set_zone_ride_fare', 'service'),
  ('admin_set_zone_ride_settings', 'service'),
  ('ride_commission_for', 'internal'),
  ('ride_fare_for', 'internal'),
  ('zone_ride_fare_config_append_only', 'internal'),
  ('zone_ride_types', 'client'),
  -- F4.1 Pasakay part 1: ride profiles and permits (20260121090000)
  ('rider_apply_ride_type', 'client'),
  ('ride_permit_record_upload', 'service'),     -- the ride-permit-upload Edge Function
  ('admin_review_ride_permit', 'service'),
  ('rider_ride_eligible', 'internal'),          -- Part 2 matching
  ('ride_permit_required_kinds', 'internal'),
  ('ride_permit_needs_expiry', 'internal');

-- One report row per function overload (by oid) in public, extension-owned functions excluded.
-- ok = listed and its grants match the class rule. Both fn_grants_match and the probe use it.
create function pg_temp.fn_grant_report()
returns table (sig text, cls text, anon_x boolean, auth_x boolean, svc_x boolean, ok boolean)
language sql stable as $$
  with fns as (
    select p.oid, p.proname::text as name, p.oid::regprocedure::text as sig
    from pg_catalog.pg_proc as p
    join pg_catalog.pg_namespace as n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and not exists (
        select 1 from pg_catalog.pg_depend as d
        where d.classid = 'pg_catalog.pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
  ), g as (
    select f.sig, e.class as cls,
      has_function_privilege('anon', f.oid, 'EXECUTE') as anon_x,
      has_function_privilege('authenticated', f.oid, 'EXECUTE') as auth_x,
      has_function_privilege('service_role', f.oid, 'EXECUTE') as svc_x
    from fns as f left join expected_fn as e on e.name = f.name
  )
  select g.sig, g.cls, g.anon_x, g.auth_x, g.svc_x,
    coalesce((g.anon_x, g.auth_x, g.svc_x) = case g.cls
      when 'client'   then (false, true,  true)
      when 'service'  then (false, false, true)
      when 'internal' then (false, false, false)
      when 'public'   then (true,  true,  true)
    end, false) as ok
  from g;
$$;

-- fn_all_listed: a function nobody classified fails here (P1).
select is(
  (select coalesce(array_agg(r.sig order by r.sig), '{}') from pg_temp.fn_grant_report() as r where r.cls is null),
  '{}'::text[],
  'fn_all_listed: every public function has a row in expected_fn (array shows the missing ones)');

-- fn_no_stale_rows: renamed or dropped functions leave no rows behind.
select is(
  (select coalesce(array_agg(e.name order by e.name), '{}') from expected_fn as e
   where not exists (select 1 from pg_catalog.pg_proc as p
                     where p.pronamespace = 'public'::regnamespace and p.proname = e.name)),
  '{}'::text[],
  'fn_no_stale_rows: every expected_fn row names an existing public function (array shows stale rows)');

-- fn_grants_match: each overload's grants equal its class rule.
select is(
  (select coalesce(array_agg(format('%s [%s] anon=%s auth=%s service=%s', r.sig, r.cls, r.anon_x, r.auth_x, r.svc_x)
                             order by r.sig), '{}')
   from pg_temp.fn_grant_report() as r where r.cls is not null and not r.ok),
  '{}'::text[],
  'fn_grants_match: EXECUTE for anon/authenticated/service_role matches the class (array shows mismatches)');

select is(
  (select coalesce(array_agg(r.sig order by r.sig), '{}') from pg_temp.fn_grant_report() as r where r.anon_x),
  array['support_contact()']::text[],
  'fn_grants_match: support_contact is the only public function anon may execute');

-- definer_has_search_path: SECURITY DEFINER functions pin an empty search_path.
select is(
  (select coalesce(array_agg(p.oid::regprocedure::text order by 1), '{}')
   from pg_catalog.pg_proc as p
   where p.pronamespace = 'public'::regnamespace and p.prosecdef
     and not (coalesce(p.proconfig, '{}') && array['search_path=""', 'search_path=']::text[])),
  '{}'::text[],
  'definer_has_search_path: every SECURITY DEFINER function sets search_path = '''' (array shows offenders)');

-- rls_on_every_table / no_anon_table_writes
select is(
  (select coalesce(array_agg(c.relname::text order by 1), '{}')
   from pg_catalog.pg_class as c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relrowsecurity
     and not exists (select 1 from pg_catalog.pg_depend as d
                     where d.classid = 'pg_catalog.pg_class'::regclass and d.objid = c.oid and d.deptype = 'e')),
  '{}'::text[],
  'rls_on_every_table: every public table has row level security on (array shows offenders)');

select is(
  (select coalesce(array_agg(c.relname::text order by 1), '{}')
   from pg_catalog.pg_class as c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
     and has_table_privilege('anon', c.oid, 'INSERT,UPDATE,DELETE')),
  '{}'::text[],
  'no_anon_table_writes: anon cannot insert, update or delete any public table (array shows offenders)');

-- Internal trigger functions still fire for writers without EXECUTE on them (Postgres checks
-- EXECUTE only when the trigger is created): service_role writes a profiles row directly.
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at) values
  ('00000000-0000-4000-8000-00000000a7c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '639990000171', now());
set local role service_role;
select lives_ok(
  $$update public.profiles set display_name = 'Matrix Probe' where id = '00000000-0000-4000-8000-00000000a7c1'$$,
  'internal triggers: a service_role write on profiles fires its triggers without EXECUTE on them');
reset role;
select is(
  (select display_name from public.profiles where id = '00000000-0000-4000-8000-00000000a7c1'),
  'Matrix Probe', 'internal triggers: the service_role write landed');

-- sweep_catches_default_grant (Review Focus 1): a new function shipped with Postgres' default
-- grant (EXECUTE to PUBLIC, as for a function created by a role without our altered default
-- privileges) is reported both as unlisted and as anon-executable by the same report.
create function public.zz_probe() returns int language sql as 'select 1';
grant execute on function public.zz_probe() to public;
select ok(
  exists (select 1 from pg_temp.fn_grant_report() as r
          where r.sig = 'zz_probe()' and r.cls is null and r.anon_x and not r.ok),
  'sweep_catches_default_grant: zz_probe is reported unlisted, anon-executable and not ok');
select ok(
  (select 'zz_probe()' = any(array_agg(r.sig)) from pg_temp.fn_grant_report() as r where r.cls is null),
  'sweep_catches_default_grant: the fn_all_listed query would list zz_probe');
drop function public.zz_probe();

select * from finish();
rollback;
