-- F6.3 — Rider top-ups move from Xendit to PayMongo (ADR-066, supersedes ADR-053's provider). Provider-neutral names.
--
-- Riders pay for commission credit online through a PayMongo Checkout Session (GCash, Maya or QR Ph). Credit is
-- added only after Norte's server fetched the session from PayMongo and checked it (ADR-053's rule, unchanged).
-- Xendit is gone: its functions are dropped; its rows (test mode) stay as history with method 'xendit'.
--
-- 1. rider_credit_topups: xendit_reference_id → provider_reference_id, xendit_payment_request_id →
--    provider_payment_id (a PayMongo checkout session id, cs_…). New: provider_charge_id (the paid payment, pay_…),
--    paid_via (gcash | paymaya | qrph, as PayMongo reports it) and provider_closed_at. A PayMongo session never
--    expires on its own: until PayMongo confirms it expired (Norte calls Expire) or paid, it could still take money,
--    and provider_closed_at is null. Method 'paymongo' joins the check; the review shape covers both online methods.
-- 2. payment_webhook_events accepts provider 'paymongo'.
-- 3. xendit_reconciliation_runs / _items → payment_reconciliation_runs / _items, with a provider column; the item
--    kind 'xendit_paid_not_credited' → 'paid_not_credited'; items.payment_request_id → provider_payment_id,
--    xendit_amount_centavos → provider_amount_centavos.
-- 4. payment_settings: xendit_topups_enabled → online_topups_enabled (switched OFF here: ops turns it on once the
--    PayMongo secrets are set), xendit_payment_expiry_minutes → online_payment_expiry_minutes.
-- 5. xendit_settings → payment_reconcile_settings; its URL now points at paymongo-reconcile (same secret).
-- 6. The RPCs, renamed (xendit_* → payment_*, rider_*_xendit_topup → rider_*_online_topup):
--      rider (authenticated):  rider_start_online_topup, rider_cancel_online_topup
--      paymongo-* (service):   payment_attach_checkout, payment_mark_start_failed, payment_record_webhook,
--                              payment_finish_webhook, payment_settle_topup, payment_record_fee,
--                              payment_open_reconciliation_run, payment_add_reconciliation_item,
--                              payment_close_reconciliation_run, payment_pending_for_sweep, payment_topups_for_daily
--      web-admin (service):    admin_resolve_topup_review, admin_resolve_reconciliation_item, admin_set_payment_settings
--    payment_settle_topup also takes the charge id, the channel and PayMongo's fee, and marks the session closed.
--    Redefined for the new names only: rider_credit_summary (online_enabled), rider_request_topup,
--    admin_review_topup, push_on_topup_review, admin_monitoring_snapshot ('payments' key), admin_finance_months
--    (provider_fee_centavos, provider_fees_missing).
--    account_delete: a rider is refused while any online checkout isn't closed at the provider (was: a Xendit
--    payment that ended in the last 25 hours, when Xendit links lived at most 24 hours).
-- 7. Cron: xendit-sweep / xendit-daily → payment-sweep (every 10 minutes) / payment-daily (03:00 Manila), through
--    payment_reconcile_dispatch.
--
-- Grants: supabase/tests/permission_matrix.test.sql. Tests: supabase/tests/payment_topups.test.sql.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. rider_credit_topups
-- ---------------------------------------------------------------------------

-- Xendit is gone. An unpaid Xendit row can't be paid any more (its link lived at most 24 hours).
update public.rider_credit_topups set status = 'cancelled' where method = 'xendit' and status = 'pending';

alter table public.rider_credit_topups rename column xendit_reference_id to provider_reference_id;
alter table public.rider_credit_topups rename column xendit_payment_request_id to provider_payment_id;
alter table public.rider_credit_topups
  rename constraint rider_credit_topups_xendit_reference_id_key to rider_credit_topups_provider_reference_id_key;
alter table public.rider_credit_topups
  rename constraint rider_credit_topups_xendit_payment_request_id_key to rider_credit_topups_provider_payment_id_key;

alter table public.rider_credit_topups
  add column if not exists provider_charge_id text
    constraint rider_credit_topups_provider_charge_id_key unique
    constraint rider_credit_topups_provider_charge_id_check check (char_length(provider_charge_id) between 1 and 100),
  add column if not exists paid_via text
    constraint rider_credit_topups_paid_via_check check (paid_via ~ '^[a-z_]{1,30}$'),
  add column if not exists provider_closed_at timestamptz;

-- Every Xendit link has long ended.
update public.rider_credit_topups
set provider_closed_at = now()
where method = 'xendit' and provider_payment_id is not null and provider_closed_at is null;

comment on column public.rider_credit_topups.method is
  'gcash_manual: the rider sent a GCash reference and ops checks it. paymongo: paid online through PayMongo, credited '
  'on confirmation. xendit: the earlier provider (history only, ADR-053).';
comment on column public.rider_credit_topups.provider_reference_id is
  'Norte''s reference sent to the provider (norte-topup-<id>); the fetched payment must carry it back.';
comment on column public.rider_credit_topups.provider_payment_id is
  'The provider''s checkout: a PayMongo checkout session (cs_…), or a Xendit payment request (history).';
comment on column public.rider_credit_topups.provider_charge_id is 'The provider''s paid payment (PayMongo pay_…).';
comment on column public.rider_credit_topups.paid_via is 'How the rider paid, as the provider reports it (gcash, paymaya, qrph).';
comment on column public.rider_credit_topups.provider_closed_at is
  'When the provider confirmed the checkout takes no more payment (paid, or expired by Norte). Null: it still could.';
comment on column public.rider_credit_topups.fee_centavos is
  'The provider''s fee (PayMongo: amount minus net amount). Norte''s cost: never deducted from the rider''s credit.';
comment on column public.rider_credit_topups.flag is
  'Why a paid online payment is in review (amount, currency or reference mismatch), or why starting it failed.';

alter table public.rider_credit_topups drop constraint if exists rider_credit_topups_method_check;
alter table public.rider_credit_topups
  add constraint rider_credit_topups_method_check check (method in ('gcash_manual', 'xendit', 'paymongo'));

alter table public.rider_credit_topups drop constraint if exists rider_credit_topups_review_shape;
alter table public.rider_credit_topups
  add constraint rider_credit_topups_review_shape check (
    case
      when method = 'gcash_manual' then
        (status = 'pending' and reviewed_by is null and reviewed_at is null and review_note is null)
        or (status = 'approved' and reviewed_by is not null and reviewed_at is not null)
        or (status = 'rejected' and reviewed_by is not null and reviewed_at is not null and review_note is not null)
      when method in ('xendit', 'paymongo') then
        status in ('pending', 'expired', 'failed', 'cancelled')
        or (status = 'approved' and paid_at is not null)
        or (status = 'review' and flag is not null)
        -- Closing a review without credit: ops, with a note.
        or (status = 'rejected' and reviewed_by is not null and reviewed_at is not null and resolved_note is not null)
      else false
    end
  );

-- At most one unpaid online payment per rider (tapping Pay again reopens or replaces it).
drop index if exists public.rider_credit_topups_one_open_xendit;
drop index if exists public.rider_credit_topups_xendit_open_idx;
create unique index if not exists rider_credit_topups_one_open_online
  on public.rider_credit_topups (rider_id) where method <> 'gcash_manual' and status = 'pending';
-- The sweep: PayMongo checkouts not closed at PayMongo yet.
create index if not exists rider_credit_topups_unclosed_idx
  on public.rider_credit_topups (created_at desc)
  where method = 'paymongo' and provider_payment_id is not null and provider_closed_at is null;
-- The daily check: online payments by when they were paid.
create index if not exists rider_credit_topups_online_paid_idx
  on public.rider_credit_topups (paid_at) where method <> 'gcash_manual' and paid_at is not null;

-- ---------------------------------------------------------------------------
-- 2. Webhook inbox
-- ---------------------------------------------------------------------------
alter table public.payment_webhook_events drop constraint if exists payment_webhook_events_provider_check;
alter table public.payment_webhook_events
  add constraint payment_webhook_events_provider_check check (provider in ('xendit', 'paymongo'));

-- ---------------------------------------------------------------------------
-- 3. Reconciliation
-- ---------------------------------------------------------------------------
alter table public.xendit_reconciliation_runs rename to payment_reconciliation_runs;
alter table public.payment_reconciliation_runs rename constraint xendit_reconciliation_runs_pkey to payment_reconciliation_runs_pkey;
alter table public.payment_reconciliation_runs
  rename constraint xendit_reconciliation_runs_period to payment_reconciliation_runs_period;
alter index public.xendit_reconciliation_runs_kind_idx rename to payment_reconciliation_runs_kind_idx;
alter table public.payment_reconciliation_runs rename constraint xendit_reconciliation_runs_checked_check to payment_reconciliation_runs_checked_check;
alter table public.payment_reconciliation_runs rename constraint xendit_reconciliation_runs_error_check to payment_reconciliation_runs_error_check;
alter table public.payment_reconciliation_runs rename constraint xendit_reconciliation_runs_kind_check to payment_reconciliation_runs_kind_check;
alter table public.payment_reconciliation_runs rename constraint xendit_reconciliation_runs_mismatches_check to payment_reconciliation_runs_mismatches_check;
alter table public.payment_reconciliation_runs add column if not exists provider text;
update public.payment_reconciliation_runs set provider = 'xendit' where provider is null;
alter table public.payment_reconciliation_runs
  alter column provider set default 'paymongo',
  alter column provider set not null,
  add constraint payment_reconciliation_runs_provider_check check (provider in ('xendit', 'paymongo'));

alter table public.xendit_reconciliation_items rename to payment_reconciliation_items;
alter table public.payment_reconciliation_items rename constraint xendit_reconciliation_items_pkey to payment_reconciliation_items_pkey;
alter table public.payment_reconciliation_items
  rename constraint xendit_reconciliation_items_run_id_fkey to payment_reconciliation_items_run_id_fkey;
alter table public.payment_reconciliation_items
  rename constraint xendit_reconciliation_items_resolved_shape to payment_reconciliation_items_resolved_shape;
alter table public.payment_reconciliation_items rename column payment_request_id to provider_payment_id;
alter table public.payment_reconciliation_items rename column xendit_amount_centavos to provider_amount_centavos;
alter index public.xendit_reconciliation_items_open_idx rename to payment_reconciliation_items_open_idx;
alter index public.xendit_reconciliation_items_run_idx rename to payment_reconciliation_items_run_idx;
alter index public.xendit_reconciliation_items_topup_idx rename to payment_reconciliation_items_topup_idx;
alter index public.xendit_reconciliation_items_unresolved_idx rename to payment_reconciliation_items_unresolved_idx;
alter table public.payment_reconciliation_items rename constraint xendit_reconciliation_items_note_check to payment_reconciliation_items_note_check;
alter table public.payment_reconciliation_items rename constraint xendit_reconciliation_items_resolved_by_fkey to payment_reconciliation_items_resolved_by_fkey;
alter table public.payment_reconciliation_items rename constraint xendit_reconciliation_items_topup_id_fkey to payment_reconciliation_items_topup_id_fkey;

alter table public.payment_reconciliation_items drop constraint if exists xendit_reconciliation_items_kind_check;
update public.payment_reconciliation_items set kind = 'paid_not_credited' where kind = 'xendit_paid_not_credited';
alter table public.payment_reconciliation_items
  add constraint payment_reconciliation_items_kind_check check (kind in (
    'paid_not_credited', 'credited_not_paid', 'amount_mismatch', 'reversed', 'open_review', 'unknown_at_provider'
  ));

comment on table public.payment_reconciliation_runs is
  'The sweep and the daily reconciliation of online top-ups against the provider (service_role reads only).';
comment on table public.payment_reconciliation_items is
  'What a reconciliation found, for ops to resolve (Top-ups page). One open item per kind and payment.';

-- ---------------------------------------------------------------------------
-- 4. payment_settings
-- ---------------------------------------------------------------------------
alter table public.payment_settings rename column xendit_topups_enabled to online_topups_enabled;
alter table public.payment_settings rename column xendit_payment_expiry_minutes to online_payment_expiry_minutes;
alter table public.payment_settings
  rename constraint payment_settings_xendit_expiry_range to payment_settings_online_expiry_range;
-- Off until ops has set the PayMongo secrets and turns it on in Settings.
update public.payment_settings set online_topups_enabled = false where id;

comment on column public.payment_settings.online_topups_enabled is
  'Riders can pay for credit online through PayMongo (GCash, Maya, QR Ph).';
comment on column public.payment_settings.online_payment_expiry_minutes is
  'How long an online checkout stays open; then the sweep expires it at the provider.';

-- ---------------------------------------------------------------------------
-- 5. Where the reconcile function lives
-- ---------------------------------------------------------------------------
alter table public.xendit_settings rename to payment_reconcile_settings;
alter table public.payment_reconcile_settings rename constraint xendit_settings_pkey to payment_reconcile_settings_pkey;
alter table public.payment_reconcile_settings rename constraint xendit_settings_auth_secret_check to payment_reconcile_settings_auth_secret_check;
alter table public.payment_reconcile_settings rename constraint xendit_settings_function_url_check to payment_reconcile_settings_function_url_check;
alter table public.payment_reconcile_settings rename constraint xendit_settings_id_check to payment_reconcile_settings_id_check;
update public.payment_reconcile_settings
set function_url = replace(function_url, '/functions/v1/xendit-reconcile', '/functions/v1/paymongo-reconcile'),
    updated_at = now()
where function_url like '%/functions/v1/xendit-reconcile%';
comment on table public.payment_reconcile_settings is
  'Where paymongo-reconcile lives and the secret pg_cron sends it (RECONCILE_SECRET). One row; service_role only.';

-- ---------------------------------------------------------------------------
-- 6. The RPCs
-- ---------------------------------------------------------------------------

-- The old names go, with their grants.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname in ('xendit-sweep', 'xendit-daily');
  end if;
end;
$$;

drop function if exists public.rider_start_xendit_topup(bigint);
drop function if exists public.rider_cancel_xendit_topup(uuid);
drop function if exists public.xendit_attach_payment_request(uuid, text, text, timestamptz);
drop function if exists public.xendit_mark_start_failed(uuid, text);
drop function if exists public.xendit_record_webhook(text, text, jsonb);
drop function if exists public.xendit_finish_webhook(text, text, text);
drop function if exists public.xendit_settle_topup(text, text, bigint, text, text);
drop function if exists public.xendit_record_fee(text, bigint);
drop function if exists public.xendit_open_reconciliation_run(text, timestamptz, timestamptz);
drop function if exists public.xendit_add_reconciliation_item(uuid, text, text, uuid, bigint, bigint);
drop function if exists public.xendit_close_reconciliation_run(uuid, integer, integer, text);
drop function if exists public.xendit_pending_for_sweep(interval);
drop function if exists public.xendit_reconcile_dispatch(text);
-- The return columns or parameter names change.
drop function if exists public.rider_credit_summary();
drop function if exists public.admin_set_payment_settings(uuid, text, text, bigint, bigint, bigint, boolean, boolean, integer);
drop function if exists public.admin_finance_months(uuid, date, integer);

-- 6a. Rider: summary, manual request (comments only), start and cancel
create function public.rider_credit_summary()
returns table (
  available_centavos bigint,
  held_centavos bigint,
  min_online_centavos bigint,
  pending_topup_centavos bigint,
  online_enabled boolean,
  manual_enabled boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
begin
  if v_rider_id is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  return query
  select
    public.rider_credit_available_centavos(v_rider_id),
    coalesce((
      select -sum(h.amount_centavos)
      from public.rider_credit_ledger as h
      where h.rider_id = v_rider_id and h.entry = 'hold'
        and not exists (
          select 1 from public.rider_credit_ledger as r
          where r.job_kind = h.job_kind and r.job_id = h.job_id and r.rider_id = h.rider_id and r.entry = 'release'
        )
    ), 0)::bigint,
    (select s.min_online_credit_centavos from public.payment_settings as s where s.id),
    coalesce((
      select sum(t.amount_centavos) from public.rider_credit_topups as t
      where t.rider_id = v_rider_id and t.status = 'pending' and t.method = 'gcash_manual'
    ), 0)::bigint,
    (select s.online_topups_enabled from public.payment_settings as s where s.id),
    (select s.manual_topups_enabled from public.payment_settings as s where s.id);
end;
$$;
revoke all on function public.rider_credit_summary() from public, anon;
grant execute on function public.rider_credit_summary() to authenticated, service_role;

create or replace function public.rider_request_topup(p_amount_centavos bigint, p_gcash_reference text)
returns public.rider_credit_topups
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
  v_settings public.payment_settings;
  v_reference text := regexp_replace(coalesce(p_gcash_reference, ''), '[\s-]', '', 'g');
  v_row public.rider_credit_topups;
begin
  if v_rider_id is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  perform public.rider_assert_approved(v_rider_id);

  select * into v_settings from public.payment_settings where id;
  -- Changed: ops can switch the manual path off once online top-ups run.
  if not v_settings.manual_topups_enabled then
    raise exception 'GCash reference top-ups are off. Pay online instead.';
  end if;
  if v_settings.gcash_number is null or v_settings.gcash_account_name is null then
    raise exception 'Top-ups aren''t open yet. Contact Norte.';
  end if;

  if p_amount_centavos is null or p_amount_centavos < v_settings.topup_min_centavos then
    raise exception 'Top up at least ₱%.', to_char(v_settings.topup_min_centavos / 100.0, 'FM999,999,990');
  end if;
  if p_amount_centavos > v_settings.topup_max_centavos then
    raise exception 'Top up at most ₱% at a time.', to_char(v_settings.topup_max_centavos / 100.0, 'FM999,999,990');
  end if;
  if v_reference !~ '^[0-9]{10,16}$' then
    raise exception 'Enter the reference number from your GCash receipt.';
  end if;

  perform public.rider_credit_lock(v_rider_id);

  -- Changed: only manual top-ups count (an unpaid online payment doesn't block the rider).
  if (select count(*) from public.rider_credit_topups as t
      where t.rider_id = v_rider_id and t.status = 'pending' and t.method = 'gcash_manual') >= 3 then
    raise exception 'You already have 3 top-ups waiting. Wait for Norte to check them.';
  end if;

  if exists (select 1 from public.rider_credit_topups as t
             where t.gcash_reference = v_reference and t.status <> 'rejected') then
    raise exception 'That GCash reference number was already sent.';
  end if;

  insert into public.rider_credit_topups (rider_id, amount_centavos, gcash_reference)
  values (v_rider_id, p_amount_centavos, v_reference)
  returning * into v_row;

  return v_row;
end;
$$;

create or replace function public.rider_start_online_topup(p_amount_centavos bigint)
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
  if not coalesce(v_settings.online_topups_enabled, false) then
    raise exception 'Paying online is off. Ask Norte, or send a GCash reference instead.';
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
  where t.rider_id = v_rider_id and t.method <> 'gcash_manual' and t.status = 'pending'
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

  insert into public.rider_credit_topups (id, rider_id, amount_centavos, method, provider_reference_id, expires_at)
  values (
    v_id, v_rider_id, p_amount_centavos, 'paymongo', 'norte-topup-' || v_id::text,
    now() + pg_catalog.make_interval(mins => v_settings.online_payment_expiry_minutes)
  )
  returning * into v_row;

  return v_row;
end;
$$;
revoke all on function public.rider_start_online_topup(bigint) from public, anon, authenticated;
grant execute on function public.rider_start_online_topup(bigint) to authenticated, service_role;

create or replace function public.rider_cancel_online_topup(p_topup_id uuid)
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
  where t.id = p_topup_id and t.rider_id = v_rider_id and t.method = 'paymongo'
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
revoke all on function public.rider_cancel_online_topup(uuid) from public, anon, authenticated;
grant execute on function public.rider_cancel_online_topup(uuid) to authenticated, service_role;

-- 6b. paymongo-topup: the checkout PayMongo opened, or that starting failed
create or replace function public.payment_attach_checkout(
  p_topup_id uuid,
  p_provider_payment_id text,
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
  if nullif(btrim(coalesce(p_provider_payment_id, '')), '') is null then
    raise exception 'payment request id required' using errcode = '22023';
  end if;
  if p_checkout_url is null or p_checkout_url !~ '^https://' then
    raise exception 'checkout url must be https' using errcode = '22023';
  end if;

  select * into v_row from public.rider_credit_topups where id = p_topup_id for update;
  if not found or v_row.method <> 'paymongo' then
    raise exception 'top-up not found';
  end if;
  if v_row.provider_payment_id is not null then
    raise exception 'already attached';
  end if;

  update public.rider_credit_topups
  set provider_payment_id = btrim(p_provider_payment_id),
      checkout_url = p_checkout_url,
      expires_at = coalesce(p_expires_at, expires_at)
  where id = p_topup_id;
end;
$$;
revoke all on function public.payment_attach_checkout(uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.payment_attach_checkout(uuid, text, text, timestamptz) to service_role;

create or replace function public.payment_mark_start_failed(p_topup_id uuid, p_error text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.rider_credit_topups
  set status = 'failed',
      flag = left('start failed: ' || coalesce(nullif(btrim(p_error), ''), 'unknown error'), 200)
  -- A payment request already attached means PayMongo has a live checkout: the webhook or the sweep settles it, so a
  -- late start-failure report must not close it.
  where id = p_topup_id and method = 'paymongo' and status = 'pending' and provider_payment_id is null;
end;
$$;
revoke all on function public.payment_mark_start_failed(uuid, text) from public, anon, authenticated;
grant execute on function public.payment_mark_start_failed(uuid, text) to service_role;

-- 6c. paymongo-webhook: the inbox
create or replace function public.payment_record_webhook(p_dedupe_key text, p_event text, p_payload jsonb)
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
  values ('paymongo', p_event, p_dedupe_key, coalesce(p_payload, '{}'::jsonb))
  on conflict (provider, dedupe_key) do nothing;

  select e.processed_at into v_processed_at
  from public.payment_webhook_events as e
  where e.provider = 'paymongo' and e.dedupe_key = p_dedupe_key;

  return v_processed_at is null;
end;
$$;
revoke all on function public.payment_record_webhook(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.payment_record_webhook(text, text, jsonb) to service_role;

create or replace function public.payment_finish_webhook(p_dedupe_key text, p_outcome text, p_error text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- An attempt that failed (p_error given) keeps processed_at null, so the provider's retry is processed again
  -- (payment_record_webhook returns true for it). A later successful attempt sets processed_at and clears the error.
  update public.payment_webhook_events
  set processed_at = case when nullif(btrim(coalesce(p_error, '')), '') is null then now() end,
      outcome = left(nullif(btrim(coalesce(p_outcome, '')), ''), 50),
      error = left(nullif(btrim(coalesce(p_error, '')), ''), 1000)
  where provider = 'paymongo' and dedupe_key = p_dedupe_key;
  if not found then
    raise exception 'webhook event not found';
  end if;
end;
$$;
revoke all on function public.payment_finish_webhook(text, text, text) from public, anon, authenticated;
grant execute on function public.payment_finish_webhook(text, text, text) to service_role;

-- 6d. Settle: the one place an online payment becomes credit
-- Called by the webhook and the sweep with the checkout as FETCHED from PayMongo (never the notification's copy),
-- reduced by paymongo.ts to one status:
--   SUCCEEDED  the session has a paid payment (its amount, currency, reference, id, channel and fee are passed)
--   REFUNDED   it was paid, then refunded at PayMongo before Norte credited it
--   EXPIRED    the session is expired at PayMongo with no paid payment
--   GONE       PayMongo doesn't know the session (404: another account or mode); nothing was paid that Norte can see
--   PENDING    still open (a failed attempt leaves the session open: the rider can try again on the same page)
-- Returns: 'unknown' | 'credited' | 'review' | 'failed' | 'expired' | 'cancelled' | 'unchanged'.
--   SUCCEEDED, reference + PHP + amount match, row pending/expired/cancelled/failed → approved + one ledger row
--     (paid after Norte closed it is still credited: the money was received).
--   SUCCEEDED with a mismatch, or REFUNDED → review (flag names the fields, or 'refunded'); no credit.
--   EXPIRED / GONE / FAILED / CANCELLED while pending → that status (GONE → expired).
--   Already approved / review / rejected, or any other status → 'unchanged' (a missing fee is still recorded).
--   SUCCEEDED, REFUNDED, EXPIRED or GONE marks the session closed (provider_closed_at), whatever the row's status.
create or replace function public.payment_settle_topup(
  p_provider_payment_id text,
  p_status text,
  p_amount_centavos bigint,
  p_currency text,
  p_reference_id text,
  p_charge_id text default null,
  p_paid_via text default null,
  p_fee_centavos bigint default null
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
  v_via text := nullif(lower(btrim(coalesce(p_paid_via, ''))), '');
  v_charge text := nullif(btrim(coalesce(p_charge_id, '')), '');
  v_fee bigint := case when p_fee_centavos >= 0 then p_fee_centavos end;
begin
  if v_via is not null and v_via !~ '^[a-z_]{1,30}$' then
    v_via := null;
  end if;

  select * into v_row
  from public.rider_credit_topups as t
  where t.provider_payment_id = p_provider_payment_id and t.method = 'paymongo'
  for update;
  if not found then
    return 'unknown';
  end if;

  if v_status in ('SUCCEEDED', 'REFUNDED', 'EXPIRED', 'GONE') and v_row.provider_closed_at is null then
    update public.rider_credit_topups set provider_closed_at = now() where id = v_row.id;
  end if;

  if v_row.status in ('approved', 'review', 'rejected') then
    if v_status in ('SUCCEEDED', 'REFUNDED') and v_row.fee_centavos is null and v_fee is not null then
      update public.rider_credit_topups set fee_centavos = v_fee where id = v_row.id;
    end if;
    return 'unchanged';
  end if;

  if v_status in ('SUCCEEDED', 'REFUNDED') then
    v_flag := nullif(array_to_string(array_remove(array[
      case when v_status = 'REFUNDED' then 'refunded' end,
      case when p_reference_id is distinct from v_row.provider_reference_id then 'reference_id' end,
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
          provider_charge_id = coalesce(v_charge, provider_charge_id),
          paid_via = coalesce(v_via, paid_via),
          fee_centavos = coalesce(v_fee, fee_centavos),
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
        provider_charge_id = coalesce(v_charge, provider_charge_id),
        paid_via = coalesce(v_via, paid_via),
        fee_centavos = coalesce(v_fee, fee_centavos),
        flag = left(case when v_status = 'REFUNDED' then '' else 'mismatch: ' end || v_flag, 200)
    where id = v_row.id;
    return 'review';
  end if;

  if v_status in ('FAILED', 'EXPIRED', 'GONE', 'CANCELED', 'CANCELLED') and v_row.status = 'pending' then
    update public.rider_credit_topups
    set status = case v_status when 'FAILED' then 'failed' when 'EXPIRED' then 'expired' when 'GONE' then 'expired' else 'cancelled' end
    where id = v_row.id
    returning status into v_status;
    return v_status;
  end if;

  return 'unchanged';
end;
$$;

revoke all on function public.payment_settle_topup(text, text, bigint, text, text, text, text, bigint)
  from public, anon, authenticated;
grant execute on function public.payment_settle_topup(text, text, bigint, text, text, text, text, bigint) to service_role;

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
  if p_credit and (v_row.paid_currency is distinct from 'PHP' or (coalesce(v_row.flag, '') like '%reference_id%' or coalesce(v_row.flag, '') like 'refunded%')) then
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
  update public.payment_reconciliation_items
  set resolved_by = p_admin_id,
      resolved_at = now(),
      note = v_note
  where topup_id = p_topup_id and kind = 'open_review' and resolved_at is null;

  return v_row;
end;
$$;

-- 6e. paymongo-reconcile: fees, runs, findings, the sweep and daily lists
create or replace function public.payment_record_fee(p_provider_payment_id text, p_fee_centavos bigint)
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
  where provider_payment_id = p_provider_payment_id and method = 'paymongo' and fee_centavos is null;
end;
$$;
revoke all on function public.payment_record_fee(text, bigint) from public, anon, authenticated;
grant execute on function public.payment_record_fee(text, bigint) to service_role;

create or replace function public.payment_open_reconciliation_run(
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
  insert into public.payment_reconciliation_runs (kind, period_start, period_end)
  values (p_kind, p_period_start, p_period_end)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.payment_open_reconciliation_run(text, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.payment_open_reconciliation_run(text, timestamptz, timestamptz) to service_role;

create or replace function public.payment_add_reconciliation_item(
  p_run_id uuid,
  p_kind text,
  p_provider_payment_id text,
  p_topup_id uuid,
  p_provider_amount_centavos bigint,
  p_norte_amount_centavos bigint
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_provider_payment_id is null and p_topup_id is null then
    raise exception 'payment request id or top-up id required' using errcode = '22023';
  end if;
  if not exists (select 1 from public.payment_reconciliation_runs as r where r.id = p_run_id and r.finished_at is null) then
    raise exception 'reconciliation run not open';
  end if;

  -- Two runs adding the same finding at once: one waits, then sees the other's item.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'payment_recon_item:' || p_kind || ':' || coalesce(p_provider_payment_id, p_topup_id::text), 0));

  if exists (
    select 1 from public.payment_reconciliation_items as i
    where i.kind = p_kind and i.resolved_at is null
      and (i.provider_payment_id = p_provider_payment_id
           or (p_provider_payment_id is null and i.provider_payment_id is null and i.topup_id = p_topup_id))
  ) then
    return;
  end if;

  insert into public.payment_reconciliation_items
    (run_id, kind, provider_payment_id, topup_id, provider_amount_centavos, norte_amount_centavos)
  values (p_run_id, p_kind, p_provider_payment_id, p_topup_id, p_provider_amount_centavos, p_norte_amount_centavos)
  on conflict do nothing;
end;
$$;
revoke all on function public.payment_add_reconciliation_item(uuid, text, text, uuid, bigint, bigint)
  from public, anon, authenticated;
grant execute on function public.payment_add_reconciliation_item(uuid, text, text, uuid, bigint, bigint) to service_role;

create or replace function public.payment_close_reconciliation_run(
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
  update public.payment_reconciliation_runs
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
revoke all on function public.payment_close_reconciliation_run(uuid, integer, integer, text) from public, anon, authenticated;
grant execute on function public.payment_close_reconciliation_run(uuid, integer, integer, text) to service_role;

-- PayMongo checkouts for the sweep, newest first, bounded so one sweep stays short. Every checkout not yet closed at
-- PayMongo: unpaid (pending) ones created at least p_older_than ago (younger ones are left to the webhook), and every
-- cancelled / expired / failed one (a PayMongo session never expires on its own: until Norte expires it there, the
-- rider could still pay). The sweep fetches each: paid → settled (credited even after Norte closed it); past
-- expires_at or no longer pending at Norte → expired at PayMongo, then settled as EXPIRED.
create or replace function public.payment_pending_for_sweep(p_older_than interval)
returns table (topup_id uuid, provider_payment_id text, status text, expires_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id, t.provider_payment_id, t.status, t.expires_at
  from public.rider_credit_topups as t
  where t.method = 'paymongo'
    and t.provider_payment_id is not null
    and t.provider_closed_at is null
    and (t.status <> 'pending' or t.created_at <= now() - coalesce(p_older_than, interval '0'))
  order by t.created_at desc
  limit 500;
$$;

revoke all on function public.payment_pending_for_sweep(interval) from public, anon, authenticated;
grant execute on function public.payment_pending_for_sweep(interval) to service_role;

-- The daily check's list: PayMongo top-ups credited by settle in [p_from, p_to) (each is fetched again: still paid,
-- same amount, not refunded), and every PayMongo top-up in review (any date: an open_review item each).
-- credited_centavos = what the ledger got (paid_amount_centavos when set, else amount_centavos).
create or replace function public.payment_topups_for_daily(p_from timestamptz, p_to timestamptz)
returns table (
  topup_id uuid,
  provider_payment_id text,
  status text,
  credited_centavos bigint,
  fee_centavos bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id, t.provider_payment_id, t.status, coalesce(t.paid_amount_centavos, t.amount_centavos), t.fee_centavos
  from public.rider_credit_topups as t
  where t.method = 'paymongo'
    and t.provider_payment_id is not null
    and (
      (t.status = 'approved' and t.paid_at >= p_from and t.paid_at < p_to)
      or t.status = 'review'
    )
  order by t.paid_at nulls last
  limit 2000;
$$;

revoke all on function public.payment_topups_for_daily(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.payment_topups_for_daily(timestamptz, timestamptz) to service_role;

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

  update public.payment_reconciliation_items
  set resolved_by = p_admin_id,
      resolved_at = now(),
      note = v_note
  where id = p_item_id and resolved_at is null;
  if found then
    return;
  end if;

  if exists (select 1 from public.payment_reconciliation_items where id = p_item_id) then
    raise exception 'This item was already resolved. Refresh the page to see the latest.';
  end if;
  raise exception 'We couldn''t find that item. Refresh the page to see the latest.';
end;
$$;

-- 6f. web-admin: payment settings and the manual review
create or replace function public.admin_set_payment_settings(
  p_admin_id uuid,
  p_gcash_account_name text,
  p_gcash_number text,
  p_min_online_credit_centavos bigint,
  p_topup_min_centavos bigint,
  p_topup_max_centavos bigint,
  p_online_topups_enabled boolean default null,
  p_manual_topups_enabled boolean default null,
  p_online_payment_expiry_minutes integer default null
)
returns public.payment_settings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := nullif(btrim(coalesce(p_gcash_account_name, '')), '');
  v_number text := nullif(regexp_replace(coalesce(p_gcash_number, ''), '[\s-]', '', 'g'), '');
  v_row public.payment_settings;
begin
  perform public.assert_admin_actor(p_admin_id);

  if (v_name is null) <> (v_number is null) then
    raise exception 'Enter both the GCash account name and number, or neither.' using errcode = '22023';
  end if;
  if v_number is not null and v_number !~ '^09[0-9]{9}$' then
    raise exception 'Enter the GCash number as 11 digits starting with 09.' using errcode = '22023';
  end if;
  if p_min_online_credit_centavos is null or p_min_online_credit_centavos < 0
     or p_topup_min_centavos is null or p_topup_min_centavos <= 0
     or p_topup_max_centavos is null or p_topup_max_centavos < p_topup_min_centavos then
    raise exception 'Check the amounts: the smallest top-up must be above zero and not more than the largest.' using errcode = '22023';
  end if;
  -- Changed: the payment expiry, when given.
  if p_online_payment_expiry_minutes is not null and p_online_payment_expiry_minutes not between 10 and 1440 then
    raise exception 'Set the payment expiry between 10 and 1,440 minutes.' using errcode = '22023';
  end if;

  update public.payment_settings as s
  set gcash_account_name = v_name,
      gcash_number = v_number,
      min_online_credit_centavos = p_min_online_credit_centavos,
      topup_min_centavos = p_topup_min_centavos,
      topup_max_centavos = p_topup_max_centavos,
      -- Changed: the switches and expiry; null keeps the saved value.
      online_topups_enabled = coalesce(p_online_topups_enabled, s.online_topups_enabled),
      manual_topups_enabled = coalesce(p_manual_topups_enabled, s.manual_topups_enabled),
      online_payment_expiry_minutes = coalesce(p_online_payment_expiry_minutes, s.online_payment_expiry_minutes),
      updated_by = p_admin_id,
      updated_at = now()
  where s.id
  returning * into v_row;

  return v_row;
end;
$$;
revoke all on function public.admin_set_payment_settings(uuid, text, text, bigint, bigint, bigint, boolean, boolean, integer)
  from public, anon, authenticated;
grant execute on function public.admin_set_payment_settings(uuid, text, text, bigint, bigint, bigint, boolean, boolean, integer)
  to service_role;

create or replace function public.admin_review_topup(
  p_admin_id uuid,
  p_topup_id uuid,
  p_approve boolean,
  p_note text,
  p_verified_amount_centavos bigint default null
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

  if p_approve is null then
    raise exception 'Choose approve or reject.' using errcode = '22023';
  end if;
  if not p_approve and (v_note is null or char_length(v_note) < 10) then
    raise exception 'Give the rider a reason of at least 10 characters.' using errcode = '22023';
  end if;
  if v_note is not null and char_length(v_note) > 500 then
    raise exception 'Keep the note under 500 characters.' using errcode = '22023';
  end if;

  select * into v_row from public.rider_credit_topups where id = p_topup_id for update;
  if not found then
    raise exception 'top-up not found';
  end if;
  if v_row.rider_id = p_admin_id then
    raise exception 'You cannot review your own top-up.' using errcode = '42501';
  end if;
  -- Changed: online payments are credited on the provider's confirmation, never by hand.
  if v_row.method <> 'gcash_manual' then
    raise exception 'Online top-ups are added automatically.' using errcode = '22023';
  end if;
  if v_row.status <> 'pending' then
    raise exception 'This top-up was already reviewed. Refresh the page to see the latest.';
  end if;
  -- Changed: ops types the amount seen in Norte's GCash history; it must be the rider's amount.
  if p_approve and p_verified_amount_centavos is distinct from v_row.amount_centavos then
    raise exception 'That doesn''t match the rider''s amount. Reject it with a reason, or ask the rider.'
      using errcode = '22023';
  end if;

  perform public.rider_credit_lock(v_row.rider_id);

  update public.rider_credit_topups
  set status = case when p_approve then 'approved' else 'rejected' end,
      review_note = v_note,
      reviewed_by = p_admin_id,
      reviewed_at = now()
  where id = p_topup_id
  returning * into v_row;

  if p_approve then
    insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, topup_id, actor_id)
    values (v_row.rider_id, 'topup', v_row.amount_centavos, v_row.id, p_admin_id);
  end if;

  return v_row;
end;
$$;

-- 6g. The rider's push on credit (same signature: the trigger and its grants stay)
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
        case when new.method <> 'gcash_manual' and new.status = 'approved'
             then coalesce(new.paid_amount_centavos, new.amount_centavos)
             else new.amount_centavos end));
  end if;
  return null;
end;
$$;

-- 6h. Account deletion, the Monitoring page and the Finance page read the new names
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
          -- An online checkout not closed at the provider could still be paid (a PayMongo session never expires on its
          -- own; the sweep expires it within about 10 minutes of ending at Norte).
          or (t.method = 'paymongo' and t.provider_payment_id is not null and t.provider_closed_at is null)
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

create or replace function public.admin_monitoring_snapshot()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_jobs jsonb := '[]'::jsonb;
  v_http jsonb := null;
  v_push jsonb;
  v_payments jsonb;
begin
  if to_regclass('cron.job') is not null then
    -- One pass over the kept history (14 days, cron-history-purge) instead of one scan per job.
    with runs as materialized (
      select d.jobid, d.status, d.start_time, d.end_time, d.return_message
        from cron.job_run_details as d
       where d.start_time > now() - interval '14 days'
    ),
    last_run as (
      select distinct on (r.jobid) r.jobid, r.status, r.start_time, r.end_time, r.return_message
        from runs as r order by r.jobid, r.start_time desc
    ),
    last_fail as (
      select distinct on (r.jobid) r.jobid, r.start_time, r.return_message
        from runs as r where r.status = 'failed' order by r.jobid, r.start_time desc
    ),
    day as (
      select r.jobid, count(*) as runs, count(*) filter (where r.status = 'failed') as failed
        from runs as r where r.start_time > now() - interval '24 hours' group by r.jobid
    )
    select coalesce(jsonb_agg(jsonb_build_object(
             'name', coalesce(j.jobname, 'job #' || j.jobid),
             'schedule', j.schedule,
             'active', j.active,
             'last_status', lr.status,
             'last_started_at', lr.start_time,
             'last_finished_at', lr.end_time,
             'last_message', public.monitoring_clean_message(lr.return_message),
             'runs_24h', coalesce(dy.runs, 0),
             'failed_24h', coalesce(dy.failed, 0),
             'last_failed_at', lf.start_time,
             'last_failure_message', public.monitoring_clean_message(lf.return_message)
           ) order by coalesce(j.jobname, 'job #' || j.jobid)), '[]'::jsonb)
      into v_jobs
      from cron.job as j
      left join last_run as lr on lr.jobid = j.jobid
      left join last_fail as lf on lf.jobid = j.jobid
      left join day as dy on dy.jobid = j.jobid;
  end if;

  select jsonb_build_object(
      'waiting', count(*) filter (where o.finished_at is null),
      'retrying', count(*) filter (where o.finished_at is null and o.last_error is not null),
      'oldest_waiting_at', min(o.created_at) filter (where o.finished_at is null),
      'sent_24h', count(*) filter (where o.finished_at > now() - interval '24 hours' and o.last_error is null),
      'no_device_24h', count(*) filter (where o.finished_at > now() - interval '24 hours' and o.last_error = 'no_device'),
      'gave_up_24h', count(*) filter (
        where o.finished_at > now() - interval '24 hours' and o.last_error in ('gave_up', 'expired'))
    )
    into v_push
    from public.push_outbox as o;

  select jsonb_build_object(
      'last_sweep', (
        select jsonb_build_object('started_at', r.started_at, 'finished_at', r.finished_at, 'checked', r.checked,
                 'mismatches', r.mismatches, 'error', public.monitoring_clean_message(r.error))
          from public.payment_reconciliation_runs as r where r.kind = 'sweep'
         order by r.started_at desc limit 1),
      'last_daily', (
        select jsonb_build_object('started_at', r.started_at, 'finished_at', r.finished_at, 'checked', r.checked,
                 'mismatches', r.mismatches, 'error', public.monitoring_clean_message(r.error))
          from public.payment_reconciliation_runs as r where r.kind = 'daily'
         order by r.started_at desc limit 1),
      'open_findings', (select count(*) from public.payment_reconciliation_items as i where i.resolved_at is null),
      'webhooks_24h', (
        select coalesce(jsonb_object_agg(w.outcome, w.n), '{}'::jsonb)
          from (
            select coalesce(e.outcome, 'not_processed') as outcome, count(*) as n
              from public.payment_webhook_events as e
             where e.received_at > now() - interval '24 hours'
             group by 1
          ) as w)
    )
    into v_payments;

  if to_regclass('net._http_response') is not null then
    execute $q$
      select jsonb_build_object(
          'oldest_kept_at', min(r.created),
          'calls', count(*),
          'failed', count(*) filter (where r.status_code >= 400 or r.timed_out or r.error_msg is not null),
          'latest_failures', coalesce((
            select jsonb_agg(f order by f.at desc)
              from (
                select x.created as at, x.status_code, x.timed_out, public.monitoring_clean_message(x.error_msg) as error
                  from net._http_response as x
                 where x.status_code >= 400 or x.timed_out or x.error_msg is not null
                 order by x.created desc
                 limit 5
              ) as f), '[]'::jsonb)
        )
        from net._http_response as r
    $q$ into v_http;
  end if;

  return jsonb_build_object(
    'as_of', now(),
    'jobs', v_jobs,
    'push', v_push,
    'payments', v_payments,
    'http', v_http
  );
end;
$$;

create function public.admin_finance_months(p_admin_id uuid, p_month date, p_months integer default 6)
returns table (
  month date,
  commission_centavos bigint,
  voucher_centavos bigint,
  provider_fee_centavos bigint,
  provider_fees_missing integer,
  adjustment_centavos bigint,
  rider_credit_held_centavos bigint,
  expenses jsonb,
  delivered integer,
  active_customers integer,
  new_customers integer,
  active_riders integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_first date;
  v_end date;
  v_from timestamptz;
  v_to timestamptz;
begin
  perform public.assert_admin_actor(p_admin_id);
  if p_month is null or p_months is null or p_months not between 1 and 24 then
    raise exception 'Ask for 1 to 24 months.' using errcode = '22023';
  end if;
  v_end := (date_trunc('month', p_month::timestamp) + interval '1 month')::date;
  v_first := (v_end - make_interval(months => p_months))::date;
  v_from := v_first::timestamp at time zone 'Asia/Manila';
  v_to := v_end::timestamp at time zone 'Asia/Manila';

  -- Each source is added up on its own first, so joining them can't count a row twice.
  return query
  with months as (
    select (v_first + make_interval(months => n))::date as m from generate_series(0, p_months - 1) as n
  ),
  ledger as (
    select date_trunc('month', l.created_at at time zone 'Asia/Manila')::date as m,
      -coalesce(sum(l.amount_centavos) filter (where l.entry = 'commission'), 0) as commission,
      coalesce(sum(l.amount_centavos) filter (where l.entry = 'promo'), 0) as promo,
      coalesce(sum(l.amount_centavos) filter (where l.entry = 'adjustment'), 0) as adjustment,
      -- hold/release left out: credit held for a job still belongs to the rider.
      coalesce(sum(l.amount_centavos) filter (where l.entry not in ('hold', 'release')), 0) as held_change
    from public.rider_credit_ledger as l
    where l.created_at >= v_from and l.created_at < v_to
    group by 1
  ),
  -- shortcut: sums the whole ledger, add monthly balances when this read passes 500 ms
  opening as (
    select coalesce(sum(l.amount_centavos), 0) as held
    from public.rider_credit_ledger as l
    where l.created_at < v_from and l.entry not in ('hold', 'release')
  ),
  fees as (
    select date_trunc('month', t.paid_at at time zone 'Asia/Manila')::date as m,
      coalesce(sum(t.fee_centavos), 0) as fee,
      count(*) filter (where t.fee_centavos is null) as missing
    from public.rider_credit_topups as t
    where t.method <> 'gcash_manual' and t.paid_at >= v_from and t.paid_at < v_to
    group by 1
  ),
  spent as (
    select c.m, jsonb_object_agg(c.category, c.total) as by_category
    from (
      select date_trunc('month', e.spent_on::timestamp)::date as m, e.category, sum(e.amount_centavos) as total
      from public.business_expenses as e
      where e.voided_at is null and e.spent_on >= v_first and e.spent_on < v_end
      group by 1, 2
    ) as c
    group by c.m
  ),
  jobs as (
    select date_trunc('month', s.created_at at time zone 'Asia/Manila')::date as m, s.customer_id, s.rider_id
    from public.errand_settlements as s
    where s.created_at >= v_from and s.created_at < v_to
  ),
  delivered_in as (
    select j.m, count(*) as delivered, count(distinct j.customer_id) as customers, count(distinct j.rider_id) as riders
    from jobs as j
    group by j.m
  ),
  new_in as (
    select f.m, count(*) as customers
    from (select j.customer_id, min(j.m) as m from jobs as j group by j.customer_id) as f
    where not exists (
      select 1 from public.errand_settlements as s where s.customer_id = f.customer_id and s.created_at < v_from
    )
    group by f.m
  )
  select months.m,
    coalesce(ledger.commission, 0)::bigint,
    coalesce(ledger.promo, 0)::bigint,
    coalesce(fees.fee, 0)::bigint,
    coalesce(fees.missing, 0)::integer,
    coalesce(ledger.adjustment, 0)::bigint,
    (opening.held + sum(coalesce(ledger.held_change, 0)) over (order by months.m))::bigint,
    coalesce(spent.by_category, '{}'::jsonb),
    coalesce(delivered_in.delivered, 0)::integer,
    coalesce(delivered_in.customers, 0)::integer,
    coalesce(new_in.customers, 0)::integer,
    coalesce(delivered_in.riders, 0)::integer
  from months
  cross join opening
  left join ledger on ledger.m = months.m
  left join fees on fees.m = months.m
  left join spent on spent.m = months.m
  left join delivered_in on delivered_in.m = months.m
  left join new_in on new_in.m = months.m
  order by months.m;
end;
$$;
revoke all on function public.admin_finance_months(uuid, date, integer) from public, anon, authenticated;
grant execute on function public.admin_finance_months(uuid, date, integer) to service_role;

-- ---------------------------------------------------------------------------
-- 7. Cron: the sweep and the daily reconciliation
-- ---------------------------------------------------------------------------
create or replace function public.payment_reconcile_dispatch(p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  if p_kind is null or p_kind not in ('sweep', 'daily') then
    raise warning 'payment_reconcile_dispatch: unknown kind';
    return;
  end if;
  select s.function_url, s.auth_secret into v_url, v_secret from public.payment_reconcile_settings as s where s.id;
  if v_url is null or v_secret is null then
    return;
  end if;
  -- pg_net sends after the transaction commits; the function answers on its own time (cron ignores the answer).
  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('kind', p_kind),
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_secret),
    timeout_milliseconds := 10000
  );
end;
$$;
revoke all on function public.payment_reconcile_dispatch(text) from public, anon, authenticated, service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname in ('payment-sweep', 'payment-daily');
    perform cron.schedule('payment-sweep', '*/10 * * * *', $job$select public.payment_reconcile_dispatch('sweep');$job$);
    perform cron.schedule('payment-daily', '0 19 * * *', $job$select public.payment_reconcile_dispatch('daily');$job$);
  else
    raise notice 'pg_cron not enabled — the payment sweep and daily reconciliation are not scheduled';
  end if;
end;
$$;
