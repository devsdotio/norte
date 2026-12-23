-- F6.3 — Xendit rider top-ups, part 2: the RPCs.
-- Design: docs/superpowers/specs/2026-12-23-xendit-topups-design.md. Schema: 20260104090000_topup_methods.sql.
--
-- Every Xendit call and secret lives in the Edge Functions (xendit-topup, xendit-webhook, xendit-reconcile). They hand
-- these functions only values fetched from Xendit. Credit moves exactly once: the ledger's unique index
-- rider_credit_ledger_topup_idx allows one 'topup' row per top-up, and settle locks the top-up row first.
--
-- Rider (authenticated):  rider_start_xendit_topup, rider_cancel_xendit_topup
-- Edge Functions (service_role): xendit_attach_payment_request, xendit_mark_start_failed, xendit_record_webhook,
--   xendit_finish_webhook, xendit_settle_topup, xendit_record_fee, xendit_open_reconciliation_run,
--   xendit_add_reconciliation_item, xendit_close_reconciliation_run, xendit_pending_for_sweep
-- web-admin (service_role, admin id checked): admin_resolve_topup_review, admin_resolve_reconciliation_item
--
-- push_on_topup_review (from 20251211090000) is redefined: it now pushes on any change INTO approved or rejected, so
-- a Xendit payment credited after it was cancelled/expired/failed, or resolved from review, still tells the rider.
-- settle relies on it (one push per credit) instead of calling push_enqueue itself.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. Rider: start and cancel
-- ---------------------------------------------------------------------------

-- Starts (or reopens) the rider's one unpaid Xendit payment. xendit-topup calls it with the rider's JWT, then asks
-- Xendit for a payment request and records it with xendit_attach_payment_request.
-- Same amount, checkout already open and not about to expire: the same row comes back (the same checkout reopens).
-- Otherwise the open row ends 'cancelled' (Norte-side only; if Xendit later reports it paid, settle still credits it)
-- and a new one is inserted.
create or replace function public.rider_start_xendit_topup(p_amount_centavos bigint)
returns public.rider_credit_topups
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
  v_settings public.payment_settings;
  v_open public.rider_credit_topups;
  v_id uuid := gen_random_uuid();
  v_row public.rider_credit_topups;
begin
  if v_rider_id is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  perform public.rider_assert_approved(v_rider_id);

  select * into v_settings from public.payment_settings where id;
  if not coalesce(v_settings.xendit_topups_enabled, false) then
    raise exception 'Pay with GCash is off. Ask Norte or use a GCash reference.';
  end if;

  if p_amount_centavos is null or p_amount_centavos < v_settings.topup_min_centavos then
    raise exception 'Top up at least ₱%.', to_char(v_settings.topup_min_centavos / 100.0, 'FM999,999,990');
  end if;
  if p_amount_centavos > v_settings.topup_max_centavos then
    raise exception 'Top up at most ₱% at a time.', to_char(v_settings.topup_max_centavos / 100.0, 'FM999,999,990');
  end if;

  -- Two taps at once: one waits for the other, then sees its row.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('topup:' || v_rider_id::text, 0));

  select * into v_open
  from public.rider_credit_topups as t
  where t.rider_id = v_rider_id and t.method = 'xendit' and t.status = 'pending'
  for update;

  if found then
    if v_open.amount_centavos = p_amount_centavos
       and v_open.checkout_url is not null
       and (v_open.expires_at is null or v_open.expires_at > now() + interval '2 minutes') then
      return v_open;
    end if;
    -- A double tap: the first tap's payment request is still being created (no checkout yet). Return it as it is
    -- rather than cancelling it under the first tap.
    if v_open.amount_centavos = p_amount_centavos
       and v_open.checkout_url is null
       and v_open.created_at > now() - interval '30 seconds' then
      return v_open;
    end if;

    update public.rider_credit_topups
    set status = 'cancelled'
    where id = v_open.id and status = 'pending';
  end if;

  insert into public.rider_credit_topups (id, rider_id, amount_centavos, method, xendit_reference_id, expires_at)
  values (
    v_id, v_rider_id, p_amount_centavos, 'xendit', 'norte-topup-' || v_id::text,
    now() + pg_catalog.make_interval(mins => v_settings.xendit_payment_expiry_minutes)
  )
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.rider_start_xendit_topup(bigint) from public, anon, authenticated;
grant execute on function public.rider_start_xendit_topup(bigint) to authenticated, service_role;

-- The rider closes an unpaid payment. Any other state: the row comes back unchanged.
create or replace function public.rider_cancel_xendit_topup(p_topup_id uuid)
returns public.rider_credit_topups
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
  v_row public.rider_credit_topups;
begin
  if v_rider_id is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  select * into v_row
  from public.rider_credit_topups as t
  where t.id = p_topup_id and t.rider_id = v_rider_id and t.method = 'xendit'
  for update;
  if not found then
    raise exception 'top-up not found';
  end if;

  if v_row.status = 'pending' then
    update public.rider_credit_topups
    set status = 'cancelled'
    where id = v_row.id
    returning * into v_row;
  end if;

  return v_row;
end;
$$;

revoke all on function public.rider_cancel_xendit_topup(uuid) from public, anon, authenticated;
grant execute on function public.rider_cancel_xendit_topup(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. xendit-topup: what Xendit returned, or that it failed
-- ---------------------------------------------------------------------------

-- Records Xendit's payment request once. Recorded whatever the row's status (a tap that replaced it meanwhile
-- leaves it 'cancelled'), so a payment against it can still be found and settled.
create or replace function public.xendit_attach_payment_request(
  p_topup_id uuid,
  p_payment_request_id text,
  p_checkout_url text,
  p_expires_at timestamptz
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.rider_credit_topups;
begin
  if nullif(btrim(coalesce(p_payment_request_id, '')), '') is null then
    raise exception 'payment request id required' using errcode = '22023';
  end if;
  if p_checkout_url is null or p_checkout_url !~ '^https://' then
    raise exception 'checkout url must be https' using errcode = '22023';
  end if;

  select * into v_row from public.rider_credit_topups where id = p_topup_id for update;
  if not found or v_row.method <> 'xendit' then
    raise exception 'top-up not found';
  end if;
  if v_row.xendit_payment_request_id is not null then
    raise exception 'already attached';
  end if;

  update public.rider_credit_topups
  set xendit_payment_request_id = btrim(p_payment_request_id),
      checkout_url = p_checkout_url,
      expires_at = coalesce(p_expires_at, expires_at)
  where id = p_topup_id;
end;
$$;

revoke all on function public.xendit_attach_payment_request(uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.xendit_attach_payment_request(uuid, text, text, timestamptz) to service_role;

-- Xendit refused or didn't answer when starting: the unpaid row ends 'failed', with a short generic reason in flag.
-- The rider can read their own row (flag and fee_centavos included), so p_error must hold no secrets, tokens or
-- payloads; xendit-topup passes a short generic reason. Not pending any more: nothing changes.
create or replace function public.xendit_mark_start_failed(p_topup_id uuid, p_error text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.rider_credit_topups
  set status = 'failed',
      flag = left('start failed: ' || coalesce(nullif(btrim(p_error), ''), 'unknown error'), 200)
  -- A payment request already attached means Xendit has a live checkout: the webhook or the sweep settles it, so a
  -- late start-failure report must not close it.
  where id = p_topup_id and method = 'xendit' and status = 'pending' and xendit_payment_request_id is null;
end;
$$;

revoke all on function public.xendit_mark_start_failed(uuid, text) from public, anon, authenticated;
grant execute on function public.xendit_mark_start_failed(uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- 3. xendit-webhook: the inbox
-- ---------------------------------------------------------------------------

-- True = process it: a new notification, or one stored before whose processing never finished (processed_at still
-- null: an earlier attempt failed or timed out, so Xendit's retry processes it again). False = already processed
-- (answer 200 at once). Two copies arriving together may both be processed: settle is idempotent.
create or replace function public.xendit_record_webhook(p_dedupe_key text, p_event text, p_payload jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_processed_at timestamptz;
begin
  -- A concurrent insert of the same key waits here until the other transaction ends, then sees its row.
  insert into public.payment_webhook_events (provider, event, dedupe_key, payload)
  values ('xendit', p_event, p_dedupe_key, coalesce(p_payload, '{}'::jsonb))
  on conflict (provider, dedupe_key) do nothing;

  select e.processed_at into v_processed_at
  from public.payment_webhook_events as e
  where e.provider = 'xendit' and e.dedupe_key = p_dedupe_key;

  return v_processed_at is null;
end;
$$;

revoke all on function public.xendit_record_webhook(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.xendit_record_webhook(text, text, jsonb) to service_role;

create or replace function public.xendit_finish_webhook(p_dedupe_key text, p_outcome text, p_error text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- An attempt that failed (p_error given) keeps processed_at null, so Xendit's retry is processed again
  -- (xendit_record_webhook returns true for it). A later successful attempt sets processed_at and clears the error.
  update public.payment_webhook_events
  set processed_at = case when nullif(btrim(coalesce(p_error, '')), '') is null then now() end,
      outcome = left(nullif(btrim(coalesce(p_outcome, '')), ''), 50),
      error = left(nullif(btrim(coalesce(p_error, '')), ''), 1000)
  where provider = 'xendit' and dedupe_key = p_dedupe_key;
  if not found then
    raise exception 'webhook event not found';
  end if;
end;
$$;

revoke all on function public.xendit_finish_webhook(text, text, text) from public, anon, authenticated;
grant execute on function public.xendit_finish_webhook(text, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- 4. Settle: the one place a Xendit payment becomes credit
-- ---------------------------------------------------------------------------

-- Called by the webhook and the sweep with the payment as FETCHED from Xendit (never the notification's copy).
-- Returns: 'unknown' | 'credited' | 'review' | 'failed' | 'expired' | 'cancelled' | 'unchanged'.
--   SUCCEEDED, reference + PHP + amount match, row pending/expired/cancelled/failed → approved + one ledger row
--     (paid after Norte closed it is still credited: the money was received).
--   SUCCEEDED with a mismatch → review (flag names the fields); no credit; the rider can start a new payment.
--   FAILED / EXPIRED / CANCELED at Xendit while pending → that status.
--   Already approved / review / rejected, or any other Xendit status → 'unchanged'.
create or replace function public.xendit_settle_topup(
  p_payment_request_id text,
  p_status text,
  p_amount_centavos bigint,
  p_currency text,
  p_reference_id text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.rider_credit_topups;
  v_status text := upper(btrim(coalesce(p_status, '')));
  v_flag text;
begin
  select * into v_row
  from public.rider_credit_topups as t
  where t.xendit_payment_request_id = p_payment_request_id
  for update;
  if not found then
    return 'unknown';
  end if;

  if v_row.status in ('approved', 'review', 'rejected') then
    return 'unchanged';
  end if;

  if v_status = 'SUCCEEDED' then
    v_flag := nullif(array_to_string(array_remove(array[
      case when p_reference_id is distinct from v_row.xendit_reference_id then 'reference_id' end,
      case when upper(btrim(coalesce(p_currency, ''))) <> 'PHP' then 'currency' end,
      case when p_amount_centavos is distinct from v_row.amount_centavos then 'amount' end
    ], null), ', '), '');

    perform public.rider_credit_lock(v_row.rider_id);

    if v_flag is null then
      -- The push to the rider comes from the push_on_topup_review trigger.
      update public.rider_credit_topups
      set status = 'approved',
          paid_at = now(),
          paid_amount_centavos = p_amount_centavos,
          paid_currency = 'PHP',
          flag = null
      where id = v_row.id;

      insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, topup_id)
      values (v_row.rider_id, 'topup', v_row.amount_centavos, v_row.id)
      on conflict do nothing;

      return 'credited';
    end if;

    update public.rider_credit_topups
    set status = 'review',
        paid_at = now(),
        paid_amount_centavos = case when p_amount_centavos > 0 then p_amount_centavos end,
        paid_currency = left(upper(btrim(p_currency)), 10),
        flag = left('mismatch: ' || v_flag, 200)
    where id = v_row.id;
    return 'review';
  end if;

  if v_status in ('FAILED', 'EXPIRED', 'CANCELED', 'CANCELLED') and v_row.status = 'pending' then
    update public.rider_credit_topups
    set status = case v_status when 'FAILED' then 'failed' when 'EXPIRED' then 'expired' else 'cancelled' end
    where id = v_row.id
    returning status into v_status;
    return v_status;
  end if;

  return 'unchanged';
end;
$$;

revoke all on function public.xendit_settle_topup(text, text, bigint, text, text) from public, anon, authenticated;
grant execute on function public.xendit_settle_topup(text, text, bigint, text, text) to service_role;

-- Ops closes a payment in review: credit what was actually paid (it may differ from what was asked, or exceed the
-- per-request maximum: the money was received), or close it without credit after handling a refund outside Norte.
create or replace function public.admin_resolve_topup_review(
  p_admin_id uuid,
  p_topup_id uuid,
  p_credit boolean,
  p_note text
)
returns public.rider_credit_topups
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.rider_credit_topups;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  perform public.assert_admin_actor(p_admin_id);

  if p_credit is null then
    raise exception 'Choose to add the credit or close it without credit.' using errcode = '22023';
  end if;
  if v_note is null or char_length(v_note) < 10 then
    raise exception 'Write a note of at least 10 characters.' using errcode = '22023';
  end if;
  if char_length(v_note) > 500 then
    raise exception 'Keep the note under 500 characters.' using errcode = '22023';
  end if;

  select * into v_row from public.rider_credit_topups where id = p_topup_id for update;
  if not found then
    raise exception 'top-up not found';
  end if;
  if v_row.rider_id = p_admin_id then
    raise exception 'You cannot review your own top-up.' using errcode = '42501';
  end if;
  if v_row.status <> 'review' then
    raise exception 'This top-up isn''t waiting for review. Refresh the page to see the latest.';
  end if;
  if p_credit and v_row.paid_amount_centavos is null then
    raise exception 'There is no paid amount to add. Close it without credit instead.' using errcode = '22023';
  end if;
  -- Only an amount difference can be credited here: a payment in another currency, or one whose reference_id isn't
  -- this top-up's, is closed with a note and corrected with admin_adjust_rider_credit.
  if p_credit and (v_row.paid_currency is distinct from 'PHP' or coalesce(v_row.flag, '') like '%reference_id%') then
    raise exception 'This payment can''t be credited as it is. Close it with a note and adjust the rider''s credit by hand.'
      using errcode = '22023';
  end if;

  perform public.rider_credit_lock(v_row.rider_id);

  update public.rider_credit_topups
  set status = case when p_credit then 'approved' else 'rejected' end,
      paid_at = coalesce(paid_at, now()),
      reviewed_by = p_admin_id,
      reviewed_at = now(),
      resolved_note = v_note
  where id = p_topup_id
  returning * into v_row;

  if p_credit then
    insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, topup_id, actor_id)
    values (v_row.rider_id, 'topup', v_row.paid_amount_centavos, v_row.id, p_admin_id);
  end if;

  -- Reconciliation's open_review findings for this top-up are handled by this decision.
  update public.xendit_reconciliation_items
  set resolved_by = p_admin_id,
      resolved_at = now(),
      note = v_note
  where topup_id = p_topup_id and kind = 'open_review' and resolved_at is null;

  return v_row;
end;
$$;

revoke all on function public.admin_resolve_topup_review(uuid, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.admin_resolve_topup_review(uuid, uuid, boolean, text) to service_role;

-- ---------------------------------------------------------------------------
-- 5. xendit-reconcile: fees, runs, findings, the sweep list
-- ---------------------------------------------------------------------------

-- Xendit's fee, from /transactions. Norte's cost: recorded, never deducted. An id Norte doesn't know changes nothing
-- (reconciliation records that as an item).
create or replace function public.xendit_record_fee(p_payment_request_id text, p_fee_centavos bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_fee_centavos is null or p_fee_centavos < 0 then
    raise exception 'fee must be zero or more' using errcode = '22023';
  end if;

  update public.rider_credit_topups
  set fee_centavos = p_fee_centavos
  where xendit_payment_request_id = p_payment_request_id and method = 'xendit';
end;
$$;

revoke all on function public.xendit_record_fee(text, bigint) from public, anon, authenticated;
grant execute on function public.xendit_record_fee(text, bigint) to service_role;

create or replace function public.xendit_open_reconciliation_run(
  p_kind text,
  p_period_start timestamptz,
  p_period_end timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into public.xendit_reconciliation_runs (kind, period_start, period_end)
  values (p_kind, p_period_start, p_period_end)
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.xendit_open_reconciliation_run(text, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.xendit_open_reconciliation_run(text, timestamptz, timestamptz) to service_role;

-- A finding. One open item per kind and payment (or per kind and top-up when there is no payment id): a later run
-- doesn't add the same finding again.
create or replace function public.xendit_add_reconciliation_item(
  p_run_id uuid,
  p_kind text,
  p_payment_request_id text,
  p_topup_id uuid,
  p_xendit_amount_centavos bigint,
  p_norte_amount_centavos bigint
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_payment_request_id is null and p_topup_id is null then
    raise exception 'payment request id or top-up id required' using errcode = '22023';
  end if;
  if not exists (select 1 from public.xendit_reconciliation_runs as r where r.id = p_run_id and r.finished_at is null) then
    raise exception 'reconciliation run not open';
  end if;

  -- Two runs adding the same finding at once: one waits, then sees the other's item.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'xendit_recon_item:' || p_kind || ':' || coalesce(p_payment_request_id, p_topup_id::text), 0));

  if exists (
    select 1 from public.xendit_reconciliation_items as i
    where i.kind = p_kind and i.resolved_at is null
      and (i.payment_request_id = p_payment_request_id
           or (p_payment_request_id is null and i.payment_request_id is null and i.topup_id = p_topup_id))
  ) then
    return;
  end if;

  insert into public.xendit_reconciliation_items
    (run_id, kind, payment_request_id, topup_id, xendit_amount_centavos, norte_amount_centavos)
  values (p_run_id, p_kind, p_payment_request_id, p_topup_id, p_xendit_amount_centavos, p_norte_amount_centavos)
  on conflict do nothing;
end;
$$;

revoke all on function public.xendit_add_reconciliation_item(uuid, text, text, uuid, bigint, bigint)
  from public, anon, authenticated;
grant execute on function public.xendit_add_reconciliation_item(uuid, text, text, uuid, bigint, bigint) to service_role;

create or replace function public.xendit_close_reconciliation_run(
  p_run_id uuid,
  p_checked integer,
  p_mismatches integer,
  p_error text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.xendit_reconciliation_runs
  set checked = greatest(coalesce(p_checked, 0), 0),
      mismatches = greatest(coalesce(p_mismatches, 0), 0),
      error = left(nullif(btrim(coalesce(p_error, '')), ''), 1000),
      finished_at = now()
  where id = p_run_id and finished_at is null;
  if not found then
    raise exception 'reconciliation run not open';
  end if;
end;
$$;

revoke all on function public.xendit_close_reconciliation_run(uuid, integer, integer, text) from public, anon, authenticated;
grant execute on function public.xendit_close_reconciliation_run(uuid, integer, integer, text) to service_role;

-- Xendit payments with a payment request for the sweep to ask Xendit about: unpaid (pending) ones created at least
-- p_older_than ago, plus cancelled/expired/failed ones from the last day (the rider may have paid anyway; settle
-- credits those if Xendit says paid and ignores the rest). Newest first so old rows can't crowd out new ones;
-- bounded so one sweep stays short.
create or replace function public.xendit_pending_for_sweep(p_older_than interval)
returns table (topup_id uuid, payment_request_id text)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id, t.xendit_payment_request_id
  from public.rider_credit_topups as t
  where t.method = 'xendit'
    and t.xendit_payment_request_id is not null
    and (
      (t.status = 'pending' and t.created_at <= now() - coalesce(p_older_than, interval '0'))
      or (t.status in ('cancelled', 'expired', 'failed') and t.created_at >= now() - interval '1 day')
    )
  order by t.created_at desc
  limit 500;
$$;

revoke all on function public.xendit_pending_for_sweep(interval) from public, anon, authenticated;
grant execute on function public.xendit_pending_for_sweep(interval) to service_role;

-- Ops marks a finding handled (e.g. after admin_adjust_rider_credit or a refund), with a note.
create or replace function public.admin_resolve_reconciliation_item(p_admin_id uuid, p_item_id uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  perform public.assert_admin_actor(p_admin_id);

  if v_note is null or char_length(v_note) < 10 then
    raise exception 'Write a note of at least 10 characters.' using errcode = '22023';
  end if;
  if char_length(v_note) > 500 then
    raise exception 'Keep the note under 500 characters.' using errcode = '22023';
  end if;

  update public.xendit_reconciliation_items
  set resolved_by = p_admin_id,
      resolved_at = now(),
      note = v_note
  where id = p_item_id and resolved_at is null;
  if found then
    return;
  end if;

  if exists (select 1 from public.xendit_reconciliation_items where id = p_item_id) then
    raise exception 'This item was already resolved. Refresh the page to see the latest.';
  end if;
  raise exception 'We couldn''t find that item. Refresh the page to see the latest.';
end;
$$;

revoke all on function public.admin_resolve_reconciliation_item(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.admin_resolve_reconciliation_item(uuid, uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- 6. The rider's push on credit
-- ---------------------------------------------------------------------------

-- push_on_topup_review: from 20251211090000_push_notifications.sql. Changed: fires on any change into approved or
-- rejected (was: only from pending), so Xendit payments credited after cancelled/expired/failed, and payments
-- resolved from review, push too. The amount is what was credited (paid_amount_centavos for Xendit).
-- Same signature: CREATE OR REPLACE keeps the trigger and the revoked grants.
create or replace function public.push_on_topup_review()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status is distinct from new.status and new.status in ('approved', 'rejected') then
    perform public.push_enqueue(new.rider_id, 'topup_' || new.status,
      jsonb_build_object('topupId', new.id, 'amountCentavos',
        case when new.method = 'xendit' and new.status = 'approved'
             then coalesce(new.paid_amount_centavos, new.amount_centavos)
             else new.amount_centavos end));
  end if;
  return null;
end;
$$;
