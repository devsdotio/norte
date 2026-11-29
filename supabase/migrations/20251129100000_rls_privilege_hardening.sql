-- Phase A — authorization hardening (security review items 1–3)
--
-- 1. A rider could promote their own trust/limit state with a plain
--    `update rider_profiles set kyc_status = 'approved'` (table-wide UPDATE
--    grant + own-row policy). Same for `vehicle_tier`, which raises the cap.
-- 2. A rider could bypass tier caps and reservations by writing
--    rider_presence.declared_cash_centavos / reserved_float_centavos / online
--    directly, instead of the validated RPCs.
-- 3. Functions default to EXECUTE for PUBLIC in Postgres. Internal helpers
--    (audit insert, float release) were reachable from a client session.
--
-- After this migration clients hold:
--   profiles            SELECT, UPDATE (display_name etc.; role guarded by trigger)
--   rider_profiles      SELECT, INSERT (onboarding only; status/tier admin-managed)
--   rider_presence      SELECT only  — every mutation goes through RPCs
--   rider_kyc_documents SELECT, INSERT, UPDATE (uploads; approval re-queues)
--
-- Consequence for F5.1: service toggles (`pabili_enabled` / `padeliver_enabled`)
-- now need a dedicated RPC (e.g. `rider_set_service_toggles`) rather than a
-- direct table update. Read paths are unchanged.

-- ---------------------------------------------------------------------------
-- 1. rider_profiles: kyc_status and vehicle_tier are admin-managed
-- ---------------------------------------------------------------------------
create or replace function public.rider_profiles_guard_protected_columns()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.kyc_status is distinct from old.kyc_status
     or new.vehicle_tier is distinct from old.vehicle_tier then
    -- service role (web-admin) and SQL editor / migrations / postgres
    if coalesce((select auth.role()), '') = 'service_role'
       or current_user in ('postgres', 'supabase_admin') then
      return new;
    end if;
    if (select auth.uid()) is null then
      return new;
    end if;
    raise exception 'kyc_status and vehicle_tier are managed by ops'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists rider_profiles_guard_protected_columns on public.rider_profiles;

create trigger rider_profiles_guard_protected_columns
  before update on public.rider_profiles
  for each row
  execute function public.rider_profiles_guard_protected_columns();

revoke all on function public.rider_profiles_guard_protected_columns() from public;

-- No client UPDATE left on rider_profiles (policy + grant).
revoke update on table public.rider_profiles from authenticated;
drop policy if exists rider_profiles_update_own on public.rider_profiles;

-- ---------------------------------------------------------------------------
-- 2. rider_presence: read-only for clients; RPCs are security definer
-- ---------------------------------------------------------------------------
revoke insert, update, delete on table public.rider_presence from authenticated;
drop policy if exists rider_presence_insert_own on public.rider_presence;
drop policy if exists rider_presence_update_own on public.rider_presence;

-- ---------------------------------------------------------------------------
-- 2b. Replacing a document after approval re-enters the review queue
--     (otherwise an approved rider can swap the scanned ID unnoticed).
-- ---------------------------------------------------------------------------
create or replace function public.rider_kyc_documents_reset_review()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.rider_profiles
  set
    kyc_status = 'pending',
    updated_at = now()
  where profile_id = new.rider_id
    and kyc_status = 'approved';

  return new;
end;
$$;

revoke all on function public.rider_kyc_documents_reset_review() from public;

drop trigger if exists rider_kyc_documents_reset_review on public.rider_kyc_documents;

create trigger rider_kyc_documents_reset_review
  before insert or update on public.rider_kyc_documents
  for each row
  execute function public.rider_kyc_documents_reset_review();

-- ---------------------------------------------------------------------------
-- 3. Internal helpers: not callable by anon/authenticated
-- ---------------------------------------------------------------------------
-- Audit rows may only be written by the lifecycle RPCs.
revoke all on function public.log_errand_status_event(uuid, text, text, uuid) from public;

-- Called internally by rider_advance_errand / cancel_active_errand (definer).
revoke all on function public.release_errand_float(uuid) from public;
revoke all on function public.release_errand_float(uuid) from authenticated;

revoke all on function public.handle_new_user() from public;
revoke all on function public.ensure_rider_presence_row() from public;
revoke all on function public.profiles_prevent_self_role_change() from public;

-- Pure money helpers stay readable for clients, but explicitly scoped.
revoke all on function public.float_reserve_centavos(bigint) from public;
revoke all on function public.tier_cap_centavos(smallint) from public;
revoke all on function public.rider_available_float_centavos(bigint, bigint, smallint) from public;
