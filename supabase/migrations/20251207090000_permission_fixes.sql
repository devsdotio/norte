-- Test hardening (RISK_SCENARIOS P1) — close EXECUTE grants the permission matrix found
--
-- supabase/tests/permission_matrix.test.sql classifies every public function. On
-- 20251206120000 it found 35 'internal' functions (triggers and helpers that only
-- other functions call) still executable from outside the database:
--   - all 35 by service_role: the Supabase default grant that 20251129100000 and
--     20251202090000 left in place when they revoked public/anon/authenticated;
--   - 4 pure money helpers also by authenticated (explicit grants from
--     20251127150000, 20251127160000 and 20251204160000): no app calls them,
--     the apps compute the same numbers from @norte/shared.
-- Nothing outside the database calls any of them: the mobile app and web-admin
-- `.rpc(...)` calls and the kyc-upload Edge Function use none of these names.
-- Why revoking is safe:
--   - every SECURITY DEFINER caller is owned by postgres, so it runs callees as
--     the owner;
--   - Postgres checks EXECUTE on a trigger function only when the trigger is
--     created, not when it fires;
--   - no constraint, default, policy or view references a public function;
--   - the only invoker-to-invoker calls (fare_for_config -> fare_for_distance,
--     rider_available_float_centavos -> tier_cap_centavos) are revoked together;
--   - cron jobs run as postgres.
-- No grant is added; nothing here changes data.

-- ---------------------------------------------------------------------------
-- 1. Pure money helpers granted to signed-in users: internal
-- ---------------------------------------------------------------------------
revoke all on function public.commission_for_delivery_fee(bigint) from public, anon, authenticated, service_role;
revoke all on function public.float_reserve_centavos(bigint) from public, anon, authenticated, service_role;
revoke all on function public.rider_available_float_centavos(bigint, bigint, smallint) from public, anon, authenticated, service_role;
revoke all on function public.tier_cap_centavos(smallint) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Trigger functions: internal
-- ---------------------------------------------------------------------------
revoke all on function public.ensure_rider_presence_row() from public, anon, authenticated, service_role;
revoke all on function public.errands_rider_fee_lock() from public, anon, authenticated, service_role;
revoke all on function public.handle_new_user() from public, anon, authenticated, service_role;
revoke all on function public.profiles_guard_customer_trust() from public, anon, authenticated, service_role;
revoke all on function public.profiles_lock_rider_name() from public, anon, authenticated, service_role;
revoke all on function public.profiles_prevent_self_role_change() from public, anon, authenticated, service_role;
revoke all on function public.rider_profiles_force_offline() from public, anon, authenticated, service_role;
revoke all on function public.rider_profiles_guard_protected_columns() from public, anon, authenticated, service_role;
revoke all on function public.set_updated_at() from public, anon, authenticated, service_role;
revoke all on function public.zone_fare_config_append_only() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Helpers only other functions call: internal
-- ---------------------------------------------------------------------------
revoke all on function public.assert_quote_rate(uuid) from public, anon, authenticated, service_role;
revoke all on function public.estimate_road_meters(extensions.geography, extensions.geography, integer) from public, anon, authenticated, service_role;
revoke all on function public.fare_for_config(public.zone_fare_config, integer) from public, anon, authenticated, service_role;
revoke all on function public.fare_for_distance(text, bigint, integer, bigint, jsonb, bigint, bigint, bigint, integer, integer) from public, anon, authenticated, service_role;
revoke all on function public.kyc_match_key(text) from public, anon, authenticated, service_role;
revoke all on function public.log_errand_status_event(uuid, text, text, uuid) from public, anon, authenticated, service_role;
revoke all on function public.log_rider_kyc_event(uuid, uuid, text, text, text) from public, anon, authenticated, service_role;
revoke all on function public.point_or_null(double precision, double precision) from public, anon, authenticated, service_role;
revoke all on function public.pricing_meters(integer) from public, anon, authenticated, service_role;
revoke all on function public.release_errand_float(uuid) from public, anon, authenticated, service_role;
revoke all on function public.rider_assert_approved(uuid) from public, anon, authenticated, service_role;
revoke all on function public.rider_assert_kyc_complete(uuid, boolean) from public, anon, authenticated, service_role;
revoke all on function public.rider_assert_phone_verified() from public, anon, authenticated, service_role;
revoke all on function public.rider_kyc_is_editable(text) from public, anon, authenticated, service_role;
revoke all on function public.rider_lock_editable() from public, anon, authenticated, service_role;
revoke all on function public.rider_name_is_valid(text) from public, anon, authenticated, service_role;
revoke all on function public.rider_required_kyc_kinds(smallint) from public, anon, authenticated, service_role;
revoke all on function public.rider_sync_display_name(uuid) from public, anon, authenticated, service_role;
revoke all on function public.rider_take_claims(uuid) from public, anon, authenticated, service_role;
revoke all on function public.service_fee_for_goods(jsonb, bigint) from public, anon, authenticated, service_role;
revoke all on function public.zone_current_fare(uuid) from public, anon, authenticated, service_role;
