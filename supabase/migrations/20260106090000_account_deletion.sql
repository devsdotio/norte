-- F1.15 — account deletion from the app (Google Play / App Store requirement).
--
-- Decided with Rendyll 2026-12-25 (ADR-054 draft):
--   - deletion happens right away, no cooling-off period;
--   - customers and riders delete from the app; nobody is deleted while money or goods are still open between them
--     and Norte (see the refusals below);
--   - a rider's ID, licence and plate claims stay (ADR-018), so deleting can't be used to escape a suspension;
--   - credit is never written off: ops refunds and zeroes it first (Riders → Adjust).
--
-- 31 foreign keys point at profiles with `on delete restrict` (errands, ledger, settlements…), so the profile is
-- never deleted. It is anonymised in place and kept as history; the delete-account Edge Function then
-- soft-deletes the auth user (phone obfuscated so the number is free, sessions ended).
--
-- account_delete(p_user_id) — service role only (called by the Edge Function with the id from the caller's
-- verified JWT). Returns a code, never raises for a refusal:
--   'deleted' | 'already_deleted' | 'not_found' | 'admin_account'
--   | 'open_order'    an errand of theirs (as customer) is not finished
--   | 'open_job'      an errand they ride is not finished
--   | 'open_case'     an open to-settle case or handoff review names them (rider or customer: ops needs to reach them)
--   | 'credit_left' | 'credit_owed'   rider credit is not zero
--   | 'topup_pending' a top-up is pending / in review, or a Xendit payment ended in the last 25 hours and could still
--                     be paid late (xendit_settle_topup credits a late SUCCEEDED; payment links live at most 24 h)
-- Mirrored in packages/shared/src/domain/account-deletion.ts. Retrying after 'deleted' returns 'already_deleted',
-- so the Edge Function can retry the auth step safely.
--
-- What it does, in one transaction:
--   profiles: display_name 'Deleted account', phone null, deleted_at now(), customer_status 'suspended'
--     (an access token still valid for up to an hour can't place an order); a customer_status_events row;
--   deletes saved places, push tokens, unsent pushes and sukis (both sides); declines the rider's open
--     fastest-rider offers (rounds move on as after a decline);
--   voids unused ('issued') vouchers; voucher_identity_claims keep the phone hash (referrals, ADR-039);
--   riders: kyc_status 'suspended' with a note (rider RPCs refuse it), a rider_kyc_events row, offline with no
--     location and no declared cash. rider_identities, documents and claims stay for the KYC retention period
--     (12 months from deleted_at, PHASE1_BOGO.kycRetentionMonthsAfterDeactivation; purge job still to build).
--   Kept as history: errands, chat, ratings, settlements, ledger, top-ups, photos (retention still to decide).
--
-- Concurrency (rls-reviewer 2026-12-25):
--   - Lock order is advisory locks first (rider_credit_lock), then the profile and rider rows FOR NO KEY UPDATE, the
--     order every credit writer already uses (credit lock, then rows). NO KEY UPDATE doesn't block the foreign-key
--     checks other inserts make, so it can't deadlock with them.
--   - Every write that could start new business with the account — a new errand as customer, a rider set on an
--     errand, a top-up, a saved place, a push token — runs `refuse_deleted_profile`, which reads the profile
--     FOR SHARE. That conflicts with the deletion's NO KEY UPDATE, so either the write commits first (and the
--     deletion then sees it and refuses) or the deletion commits first (and the write sees deleted_at and fails).
--     A rider's acceptance also needs credit above zero, which deletion requires to be zero.
--
-- Guards (triggers): deleted_at is set only by account_delete and never cleared; once deleted, the name, phone,
-- locale, privacy consent and customer status are frozen, and a deleted rider stays suspended, so neither the
-- person (with a still-valid token) nor ops can bring the account back or rename it.
--
-- Tests: supabase/tests/account_deletion.test.sql.

-- ---------------------------------------------------------------------------
-- 1. Column
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column if not exists deleted_at timestamptz;

-- Not added to the authenticated column grant on profiles (display_name, locale only), so a client
-- UPDATE of deleted_at fails with 42501.

-- ---------------------------------------------------------------------------
-- 2. Guards on the deleted profile
-- ---------------------------------------------------------------------------
create or replace function public.profiles_guard_deletion()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  -- Invoker: account_delete runs as postgres; a service-role or client write does not.
  if new.deleted_at is distinct from old.deleted_at then
    if old.deleted_at is not null then
      raise exception 'A deleted account cannot be restored.' using errcode = '42501';
    end if;
    if current_user not in ('postgres', 'supabase_admin') then
      raise exception 'Accounts are deleted only through account_delete.' using errcode = '42501';
    end if;
  end if;
  if old.deleted_at is not null and (
    new.customer_status is distinct from old.customer_status
    or new.display_name is distinct from old.display_name
    or new.phone is distinct from old.phone
    or new.locale is distinct from old.locale
    or new.customer_privacy_accepted_at is distinct from old.customer_privacy_accepted_at
    or new.customer_privacy_version is distinct from old.customer_privacy_version
  ) then
    raise exception 'This account was deleted by its owner and cannot be reinstated.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_guard_deletion on public.profiles;
create trigger profiles_guard_deletion
  before update on public.profiles
  for each row
  execute function public.profiles_guard_deletion();

create or replace function public.rider_profiles_guard_deletion()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.kyc_status is distinct from old.kyc_status
     and exists (select 1 from public.profiles as p where p.id = new.profile_id and p.deleted_at is not null) then
    raise exception 'This rider deleted their account and cannot be reinstated.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists rider_profiles_guard_deletion on public.rider_profiles;
create trigger rider_profiles_guard_deletion
  before update of kyc_status on public.rider_profiles
  for each row
  execute function public.rider_profiles_guard_deletion();

-- ---------------------------------------------------------------------------
-- 3. No new business with a deleted account
-- ---------------------------------------------------------------------------
-- TG_ARGV[0] names the column holding the profile id. Reads the profile FOR SHARE (see Concurrency above).
-- Security definer: the caller may not be able to read the profile row (another person's, under RLS).
create or replace function public.refuse_deleted_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := (pg_catalog.to_jsonb(new) ->> tg_argv[0])::uuid;
  v_deleted_at timestamptz;
begin
  if v_id is null then
    return new;
  end if;
  select p.deleted_at into v_deleted_at from public.profiles as p where p.id = v_id for share;
  if v_deleted_at is not null then
    raise exception 'This account was deleted.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists errands_refuse_deleted_customer on public.errands;
create trigger errands_refuse_deleted_customer
  before insert on public.errands
  for each row
  execute function public.refuse_deleted_profile('customer_id');

drop trigger if exists errands_refuse_deleted_rider on public.errands;
create trigger errands_refuse_deleted_rider
  before insert or update of rider_id on public.errands
  for each row
  when (new.rider_id is not null)
  execute function public.refuse_deleted_profile('rider_id');

drop trigger if exists rider_credit_topups_refuse_deleted on public.rider_credit_topups;
create trigger rider_credit_topups_refuse_deleted
  before insert on public.rider_credit_topups
  for each row
  execute function public.refuse_deleted_profile('rider_id');

drop trigger if exists customer_addresses_refuse_deleted on public.customer_addresses;
create trigger customer_addresses_refuse_deleted
  before insert or update on public.customer_addresses
  for each row
  execute function public.refuse_deleted_profile('user_id');

drop trigger if exists push_tokens_refuse_deleted on public.push_tokens;
create trigger push_tokens_refuse_deleted
  before insert or update on public.push_tokens
  for each row
  execute function public.refuse_deleted_profile('profile_id');

-- ---------------------------------------------------------------------------
-- 4. account_delete
-- ---------------------------------------------------------------------------
create or replace function public.account_delete(p_user_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.profiles;
  v_rider public.rider_profiles;
  v_is_rider boolean;
  v_credit bigint;
  v_open constant text[] := array[
    'awaiting_rider', 'awaiting_confirm', 'confirmed', 'purchasing', 'picking_up', 'in_transit', 'disputed'
  ];
begin
  if p_user_id is null then
    return 'not_found';
  end if;

  -- Advisory locks before any row lock (the order every credit writer uses).
  v_is_rider := exists (select 1 from public.rider_profiles as rp where rp.profile_id = p_user_id);
  if v_is_rider then
    perform public.rider_credit_lock(p_user_id);
  end if;

  select * into v_profile from public.profiles where id = p_user_id for no key update;
  if not found then
    return 'not_found';
  end if;
  if v_profile.deleted_at is not null then
    return 'already_deleted';
  end if;
  if v_profile.role = 'admin' then
    return 'admin_account';
  end if;

  if v_is_rider then
    select * into v_rider from public.rider_profiles where profile_id = p_user_id for no key update;
  end if;

  if exists (
    select 1 from public.errands as e
    where e.customer_id = p_user_id and e.status = any (v_open)
  ) then
    return 'open_order';
  end if;

  if v_is_rider and exists (
    select 1 from public.errands as e
    where e.rider_id = p_user_id and e.status = any (v_open)
  ) then
    return 'open_job';
  end if;

  -- Ops may need to reach either side of an open case, so neither can delete until it is settled.
  if exists (
    select 1 from public.errand_cancel_cases as c
    where c.status = 'open' and (c.rider_id = p_user_id or c.customer_id = p_user_id)
  ) or exists (
    select 1 from public.errand_handoff_reviews as h
    where h.status = 'open' and (h.rider_id = p_user_id or h.customer_id = p_user_id)
  ) then
    return 'open_case';
  end if;

  if v_is_rider then
    if exists (
      select 1 from public.rider_credit_topups as t
      where t.rider_id = p_user_id
        and (
          t.status in ('pending', 'review')
          or (t.method = 'xendit' and t.status in ('expired', 'failed', 'cancelled')
              and t.created_at > now() - interval '25 hours')
        )
    ) then
      return 'topup_pending';
    end if;
    v_credit := public.rider_credit_available_centavos(p_user_id);
    if v_credit > 0 then
      return 'credit_left';
    end if;
    if v_credit < 0 then
      return 'credit_owed';
    end if;
  end if;

  -- Personal data that is only theirs.
  delete from public.customer_addresses where user_id = p_user_id;
  delete from public.push_tokens where profile_id = p_user_id;
  delete from public.push_outbox where recipient_id = p_user_id and finished_at is null;
  delete from public.customer_sukis where customer_id = p_user_id or rider_id = p_user_id;

  update public.customer_vouchers
  set status = 'void', void_reason = 'Account deleted.', voided_by = p_user_id, voided_at = now()
  where customer_id = p_user_id and status = 'issued';

  if v_is_rider then
    -- As if the rider declined: the customer's round moves on instead of waiting for these to time out.
    update public.job_offers
    set status = 'declined', responded_at = now()
    where rider_id = p_user_id and status = 'open';

    update public.rider_presence
    set online = false, last_location = null, last_location_at = null,
        declared_cash_centavos = 0, updated_at = now()
    where rider_id = p_user_id;

    if v_rider.kyc_status <> 'suspended' then
      update public.rider_profiles
      set kyc_status = 'suspended', kyc_status_note = 'The rider deleted their account.', updated_at = now()
      where profile_id = p_user_id;
      perform public.log_rider_kyc_event(p_user_id, p_user_id, 'suspended', null, 'The rider deleted their account.');
    end if;
  end if;

  if v_profile.customer_status <> 'suspended' then
    insert into public.customer_status_events (customer_id, from_status, to_status, reason, admin_id)
    values (p_user_id, v_profile.customer_status, 'suspended', 'The customer deleted their account.', null);
  end if;

  -- Last: the deletion guard on rider_profiles reads deleted_at, so the rider is suspended before it is set.
  update public.profiles
  set display_name = 'Deleted account', phone = null, customer_status = 'suspended',
      deleted_at = now(), updated_at = now()
  where id = p_user_id;

  return 'deleted';
end;
$$;

revoke all on function public.account_delete(uuid) from public, anon, authenticated;
grant execute on function public.account_delete(uuid) to service_role;

revoke all on function public.profiles_guard_deletion() from public, anon, authenticated, service_role;
revoke all on function public.rider_profiles_guard_deletion() from public, anon, authenticated, service_role;
revoke all on function public.refuse_deleted_profile() from public, anon, authenticated, service_role;
