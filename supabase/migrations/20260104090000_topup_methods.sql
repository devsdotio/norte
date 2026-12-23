-- F6.3 — Xendit rider top-ups, part 1: the schema, and the manual "verified amount" fix.
-- Design: docs/superpowers/specs/2026-12-23-xendit-topups-design.md. The Xendit RPCs come in 20260104100000.
--
-- 1. rider_credit_topups gains a method (gcash_manual | xendit), the Xendit ids and payment facts, and the statuses
--    pending, approved, rejected, expired, failed, cancelled, review. Existing rows are gcash_manual and stay valid.
--    One unpaid (pending) Xendit payment per rider at a time.
-- 2. payment_webhook_events: the inbox for provider notifications (unique per provider + dedupe key).
-- 3. xendit_reconciliation_runs / _items: the sweep and the daily reconciliation, and what they found.
--    All three: RLS on, no app access, service_role reads only; writes go through RPCs (20260104100000).
-- 4. payment_settings gains the Xendit on/off and manual on/off switches and the payment expiry.
--    admin_set_payment_settings takes them as trailing optional parameters (null keeps the saved value).
-- 5. xendit_settings: where xendit-reconcile lives and the secret cron sends it (like push_settings).
-- 6. admin_review_topup (from 20251204160000): approving takes the amount ops sees in Norte's GCash history, which
--    must equal the rider's amount; Xendit rows are refused (they are added automatically).
--    rider_request_topup (from 20251204160000): refused while manual top-ups are off; the 3-waiting count is manual
--    only. rider_credit_summary (from 20251217090000): waiting credit counts manual only; adds both switches.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. Top-up methods and statuses
-- ---------------------------------------------------------------------------
alter table public.rider_credit_topups
  add column if not exists method text not null default 'gcash_manual'
    constraint rider_credit_topups_method_check check (method in ('gcash_manual', 'xendit')),
  add column if not exists xendit_reference_id text
    constraint rider_credit_topups_xendit_reference_id_key unique,
  add column if not exists xendit_payment_request_id text
    constraint rider_credit_topups_xendit_payment_request_id_key unique,
  add column if not exists checkout_url text
    constraint rider_credit_topups_checkout_url_check check (checkout_url is null or checkout_url ~ '^https://'),
  add column if not exists expires_at timestamptz,
  add column if not exists paid_at timestamptz,
  add column if not exists paid_amount_centavos bigint
    constraint rider_credit_topups_paid_amount_check check (paid_amount_centavos > 0),
  add column if not exists paid_currency text,
  add column if not exists fee_centavos bigint
    constraint rider_credit_topups_fee_check check (fee_centavos >= 0),
  add column if not exists flag text
    constraint rider_credit_topups_flag_check check (char_length(flag) <= 200),
  add column if not exists resolved_note text
    constraint rider_credit_topups_resolved_note_check check (resolved_note is null or char_length(resolved_note) between 1 and 500);

comment on column public.rider_credit_topups.method is
  'gcash_manual: the rider sent a GCash reference and ops checks it. xendit: paid through Xendit, credited on confirmation.';
comment on column public.rider_credit_topups.fee_centavos is
  'Xendit''s fee, filled by reconciliation. Norte''s cost: never deducted from the rider''s credit.';
comment on column public.rider_credit_topups.flag is
  'Why a paid Xendit payment is in review (amount, currency or reference mismatch).';

-- A GCash reference is the manual path's evidence; a Xendit row has none.
alter table public.rider_credit_topups alter column gcash_reference drop not null;
alter table public.rider_credit_topups drop constraint if exists rider_credit_topups_method_reference;
alter table public.rider_credit_topups
  add constraint rider_credit_topups_method_reference
    check ((method = 'gcash_manual') = (gcash_reference is not null));

alter table public.rider_credit_topups drop constraint if exists rider_credit_topups_status_check;
alter table public.rider_credit_topups
  add constraint rider_credit_topups_status_check
    check (status in ('pending', 'approved', 'rejected', 'expired', 'failed', 'cancelled', 'review'));

alter table public.rider_credit_topups drop constraint if exists rider_credit_topups_review_shape;
alter table public.rider_credit_topups
  add constraint rider_credit_topups_review_shape check (
    case method
      when 'gcash_manual' then
        (status = 'pending' and reviewed_by is null and reviewed_at is null and review_note is null)
        or (status = 'approved' and reviewed_by is not null and reviewed_at is not null)
        or (status = 'rejected' and reviewed_by is not null and reviewed_at is not null and review_note is not null)
      when 'xendit' then
        status in ('pending', 'expired', 'failed', 'cancelled')
        or (status = 'approved' and paid_at is not null)
        or (status = 'review' and flag is not null)
        -- Closing a review without credit: ops, with a note.
        or (status = 'rejected' and reviewed_by is not null and reviewed_at is not null and resolved_note is not null)
      else false
    end
  );

-- At most one unpaid Xendit payment per rider (tapping Pay again reopens or replaces it).
create unique index if not exists rider_credit_topups_one_open_xendit
  on public.rider_credit_topups (rider_id) where method = 'xendit' and status = 'pending';
-- The sweep: unpaid Xendit payments, oldest first.
create index if not exists rider_credit_topups_xendit_open_idx
  on public.rider_credit_topups (created_at) where method = 'xendit' and status = 'pending';

-- ---------------------------------------------------------------------------
-- 2. Webhook inbox
-- ---------------------------------------------------------------------------
create table if not exists public.payment_webhook_events (
  id bigint generated always as identity primary key,
  provider text not null check (provider in ('xendit')),
  event text not null check (char_length(event) between 1 and 100),
  dedupe_key text not null check (char_length(dedupe_key) between 1 and 200),
  payload jsonb not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  outcome text check (outcome is null or char_length(outcome) between 1 and 50),
  error text check (error is null or char_length(error) <= 1000),
  constraint payment_webhook_events_dedupe unique (provider, dedupe_key)
);

-- Notifications not yet processed, oldest first.
create index if not exists payment_webhook_events_unprocessed_idx
  on public.payment_webhook_events (received_at) where processed_at is null;

alter table public.payment_webhook_events enable row level security;
revoke all on table public.payment_webhook_events from public, anon, authenticated, service_role;
grant select on table public.payment_webhook_events to service_role;

-- ---------------------------------------------------------------------------
-- 3. Reconciliation
-- ---------------------------------------------------------------------------
create table if not exists public.xendit_reconciliation_runs (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('sweep', 'daily')),
  period_start timestamptz,
  period_end timestamptz,
  checked integer not null default 0 check (checked >= 0),
  mismatches integer not null default 0 check (mismatches >= 0),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  error text check (error is null or char_length(error) <= 1000),
  constraint xendit_reconciliation_runs_period check (
    period_start is null or period_end is null or period_end >= period_start
  )
);

-- The dashboard's "last reconciliation".
create index if not exists xendit_reconciliation_runs_kind_idx
  on public.xendit_reconciliation_runs (kind, started_at desc);

create table if not exists public.xendit_reconciliation_items (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.xendit_reconciliation_runs (id) on delete restrict,
  kind text not null check (kind in (
    'xendit_paid_not_credited', 'credited_not_paid', 'amount_mismatch', 'reversed', 'open_review'
  )),
  payment_request_id text,
  topup_id uuid references public.rider_credit_topups (id) on delete restrict,
  xendit_amount_centavos bigint,
  norte_amount_centavos bigint,
  resolved_by uuid references public.profiles (id) on delete restrict,
  resolved_at timestamptz,
  note text check (note is null or char_length(note) between 1 and 500),
  created_at timestamptz not null default now(),
  constraint xendit_reconciliation_items_resolved_shape check (
    (resolved_by is null and resolved_at is null)
    or (resolved_by is not null and resolved_at is not null and note is not null)
  )
);

-- One open item per kind and payment: a later run doesn't add the same finding again.
create unique index if not exists xendit_reconciliation_items_open_idx
  on public.xendit_reconciliation_items (kind, payment_request_id) where resolved_at is null;
create index if not exists xendit_reconciliation_items_run_idx
  on public.xendit_reconciliation_items (run_id);
create index if not exists xendit_reconciliation_items_topup_idx
  on public.xendit_reconciliation_items (topup_id) where topup_id is not null;
-- Needs attention: unresolved, newest first.
create index if not exists xendit_reconciliation_items_unresolved_idx
  on public.xendit_reconciliation_items (created_at desc) where resolved_at is null;

alter table public.xendit_reconciliation_runs enable row level security;
alter table public.xendit_reconciliation_items enable row level security;
revoke all on table public.xendit_reconciliation_runs from public, anon, authenticated, service_role;
revoke all on table public.xendit_reconciliation_items from public, anon, authenticated, service_role;
grant select on table public.xendit_reconciliation_runs to service_role;
grant select on table public.xendit_reconciliation_items to service_role;

-- ---------------------------------------------------------------------------
-- 4. Payment settings switches
-- ---------------------------------------------------------------------------
alter table public.payment_settings
  add column if not exists xendit_topups_enabled boolean not null default false,
  add column if not exists manual_topups_enabled boolean not null default true,
  add column if not exists xendit_payment_expiry_minutes integer not null default 30
    constraint payment_settings_xendit_expiry_range check (xendit_payment_expiry_minutes between 10 and 1440);

comment on column public.payment_settings.xendit_topups_enabled is 'Riders can pay for credit through Xendit (GCash).';
comment on column public.payment_settings.manual_topups_enabled is
  'Riders can send a GCash reference for ops to check (the fallback path).';
comment on column public.payment_settings.xendit_payment_expiry_minutes is
  'How long a Xendit checkout stays open before it expires.';

-- admin_set_payment_settings: from 20251204160000_rider_credit.sql. Changed: three trailing optional parameters
-- (null keeps the saved value), so existing six-argument calls keep working. The old signature is dropped so the
-- six-argument call isn't ambiguous.
drop function if exists public.admin_set_payment_settings(uuid, text, text, bigint, bigint, bigint);

create or replace function public.admin_set_payment_settings(
  p_admin_id uuid,
  p_gcash_account_name text,
  p_gcash_number text,
  p_min_online_credit_centavos bigint,
  p_topup_min_centavos bigint,
  p_topup_max_centavos bigint,
  p_xendit_topups_enabled boolean default null,
  p_manual_topups_enabled boolean default null,
  p_xendit_payment_expiry_minutes integer default null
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
  if p_xendit_payment_expiry_minutes is not null and p_xendit_payment_expiry_minutes not between 10 and 1440 then
    raise exception 'Set the payment expiry between 10 and 1,440 minutes.' using errcode = '22023';
  end if;

  update public.payment_settings as s
  set gcash_account_name = v_name,
      gcash_number = v_number,
      min_online_credit_centavos = p_min_online_credit_centavos,
      topup_min_centavos = p_topup_min_centavos,
      topup_max_centavos = p_topup_max_centavos,
      -- Changed: the switches and expiry; null keeps the saved value.
      xendit_topups_enabled = coalesce(p_xendit_topups_enabled, s.xendit_topups_enabled),
      manual_topups_enabled = coalesce(p_manual_topups_enabled, s.manual_topups_enabled),
      xendit_payment_expiry_minutes = coalesce(p_xendit_payment_expiry_minutes, s.xendit_payment_expiry_minutes),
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

-- ---------------------------------------------------------------------------
-- 5. Where xendit-reconcile lives (one row; ops fills it in the SQL editor, as push_settings)
-- ---------------------------------------------------------------------------
create table if not exists public.xendit_settings (
  id boolean primary key default true check (id),
  function_url text check (function_url is null or function_url ~ '^https?://'),
  auth_secret text check (auth_secret is null or char_length(auth_secret) >= 16),
  updated_at timestamptz not null default now()
);
alter table public.xendit_settings enable row level security;
revoke all on table public.xendit_settings from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. Manual path: verified amount, switch, manual-only counts
-- ---------------------------------------------------------------------------

-- admin_review_topup: from 20251204160000_rider_credit.sql. Changed: p_verified_amount_centavos (approve needs it to
-- equal the rider's amount) and Xendit rows refused. The 4-argument signature is dropped.
drop function if exists public.admin_review_topup(uuid, uuid, boolean, text);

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
  -- Changed: Xendit payments are credited on Xendit's confirmation, never by hand.
  if v_row.method = 'xendit' then
    raise exception 'Xendit top-ups are added automatically.' using errcode = '22023';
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

revoke all on function public.admin_review_topup(uuid, uuid, boolean, text, bigint) from public, anon, authenticated;
grant execute on function public.admin_review_topup(uuid, uuid, boolean, text, bigint) to service_role;

-- rider_request_topup: from 20251204160000_rider_credit.sql. Changed: refused while manual top-ups are off; the
-- 3-waiting count is manual only. Same signature, so CREATE OR REPLACE keeps its grants.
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
  -- Changed: ops can switch the manual path off once Xendit runs.
  if not v_settings.manual_topups_enabled then
    raise exception 'GCash reference top-ups are off. Use Pay with GCash.';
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

  -- Changed: only manual top-ups count (an unpaid Xendit payment doesn't block the rider).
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

-- rider_credit_summary: from 20251217090000_rider_release_and_freshness.sql. Changed: waiting credit counts manual
-- top-ups only, and two trailing columns say which top-up paths are on. A new result type needs DROP + CREATE.
drop function if exists public.rider_credit_summary();

create function public.rider_credit_summary()
returns table (
  available_centavos bigint,
  held_centavos bigint,
  min_online_centavos bigint,
  pending_topup_centavos bigint,
  xendit_enabled boolean,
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
    (select s.xendit_topups_enabled from public.payment_settings as s where s.id),
    (select s.manual_topups_enabled from public.payment_settings as s where s.id);
end;
$$;

revoke all on function public.rider_credit_summary() from public, anon;
grant execute on function public.rider_credit_summary() to authenticated, service_role;
