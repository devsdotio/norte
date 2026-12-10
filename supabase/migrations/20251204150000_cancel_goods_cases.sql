-- F7.4 / F6 — goods the rider paid for on a cancelled errand ("to settle" cases).
--
-- On `rider_fronts_cod` the rider buys the goods with their own cash. If the
-- errand is cancelled after shopping started (a rider drop through
-- `cancel_active_errand`, or ops through `admin_cancel_errand`), that cash is
-- gone but nothing recorded it, and releasing the float told matching the rider
-- still had it. Now, in that case:
--   1. the money counts as spent: the rider's declared cash goes down by the
--      receipt total, or by the errand's goods budget when no receipt was
--      submitted yet. Their available float stays the same, so they are not
--      matched to jobs they can't cover; they can re-declare at any time;
--   2. an open case is written to `errand_cancel_cases`;
--   3. ops closes it in web-admin with what happened (`admin_resolve_cancel_case`).
-- Nothing here moves money: Norte has no wallet yet (rider credit, ADR-028).
-- Not covered: `customer_prefund_rider` (the rider holds the customer's money;
-- not offered in the app yet) and Padeliver (`customer_paid_seller`, no rider cash).

-- ---------------------------------------------------------------------------
-- 1. Cases
-- ---------------------------------------------------------------------------
create table if not exists public.errand_cancel_cases (
  id uuid primary key default gen_random_uuid(),
  errand_id uuid not null unique references public.errands (id) on delete cascade,
  rider_id uuid not null references public.profiles (id) on delete restrict,
  customer_id uuid not null references public.profiles (id) on delete restrict,
  cancelled_from text not null check (cancelled_from in ('purchasing', 'in_transit')),
  cancelled_by uuid references public.profiles (id) on delete set null,
  receipt_id uuid references public.errand_receipts (id) on delete set null,
  -- Receipt total if one was submitted; null = the rider hadn't sent a receipt.
  receipt_goods_centavos bigint check (receipt_goods_centavos >= 0),
  -- The customer's goods budget, to compare with the rider's receipt total.
  budget_goods_centavos bigint not null check (budget_goods_centavos >= 0),
  -- What was taken off the rider's declared cash.
  assumed_spent_centavos bigint not null check (assumed_spent_centavos >= 0),
  status text not null default 'open' check (status in ('open', 'resolved')),
  outcome text check (outcome in ('rider_paid_back', 'rider_kept_goods', 'goods_returned', 'nothing_bought')),
  paid_back_centavos bigint check (paid_back_centavos > 0),
  resolution_note text check (resolution_note is null or char_length(resolution_note) between 1 and 500),
  resolved_by uuid references public.profiles (id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  constraint errand_cancel_cases_resolved_shape check (
    (status = 'open' and outcome is null and paid_back_centavos is null and resolution_note is null
     and resolved_by is null and resolved_at is null)
    or (status = 'resolved' and outcome is not null and resolved_by is not null and resolved_at is not null
        and (outcome = 'rider_paid_back') = (paid_back_centavos is not null))
  )
);

-- Admin "To settle" list (few rows; partial index keeps it cheap).
create index if not exists errand_cancel_cases_open_idx
  on public.errand_cancel_cases (created_at) where status = 'open';
create index if not exists errand_cancel_cases_rider_idx
  on public.errand_cancel_cases (rider_id, created_at desc);

alter table public.errand_cancel_cases enable row level security;

-- (resolved_by is "on delete set null" but the check needs it: deleting an
-- admin who settled cases is refused, which keeps the audit trail.)

-- The rider sees their own cases (for a future "money owed" screen). Customers
-- don't: what Norte pays the rider is between ops and the rider. Admin reads
-- with the service role. No client writes.
drop policy if exists errand_cancel_cases_select_rider on public.errand_cancel_cases;
create policy errand_cancel_cases_select_rider
  on public.errand_cancel_cases
  for select
  to authenticated
  using (rider_id = (select auth.uid()));

revoke all on table public.errand_cancel_cases from public, anon, authenticated;
grant select on table public.errand_cancel_cases to authenticated;
-- Web-admin reads with the service role and writes only through admin_resolve_cancel_case.
revoke insert, update, delete, truncate on table public.errand_cancel_cases from service_role;
grant select on table public.errand_cancel_cases to service_role;

-- ---------------------------------------------------------------------------
-- 2. Release on cancel: plain release, or "spent" + case for fronted goods
-- ---------------------------------------------------------------------------
-- Call with the errand still in its pre-cancel status and locked by the caller.
create or replace function public.release_errand_float_on_cancel(p_errand_id uuid, p_actor uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_errand public.errands;
  v_receipt public.errand_receipts;
  v_spent bigint;
begin
  select * into v_errand from public.errands where id = p_errand_id for update;
  if not found then
    raise exception 'errand not found';
  end if;
  -- Callers must run this before they change the status, or no case would open.
  if v_errand.status not in (
    'awaiting_rider', 'awaiting_confirm', 'confirmed', 'purchasing', 'picking_up', 'in_transit'
  ) then
    raise exception 'release_errand_float_on_cancel: errand is already %', v_errand.status;
  end if;

  perform public.release_errand_float(p_errand_id);

  if v_errand.rider_id is null
     or v_errand.kind <> 'pabili'
     or v_errand.settlement_mode <> 'rider_fronts_cod'
     or v_errand.status not in ('purchasing', 'in_transit') then
    return;
  end if;

  select * into v_receipt from public.errand_receipts where errand_id = p_errand_id;
  v_spent := coalesce(v_receipt.goods_total_centavos, v_errand.estimated_goods_centavos, 0);

  -- Never below what is still reserved for other errands (one active job today).
  update public.rider_presence
  set
    declared_cash_centavos = greatest(declared_cash_centavos - v_spent, reserved_float_centavos),
    updated_at = now()
  where rider_id = v_errand.rider_id;

  insert into public.errand_cancel_cases (
    errand_id, rider_id, customer_id, cancelled_from, cancelled_by,
    receipt_id, receipt_goods_centavos, budget_goods_centavos, assumed_spent_centavos
  ) values (
    p_errand_id, v_errand.rider_id, v_errand.customer_id, v_errand.status, p_actor,
    v_receipt.id, v_receipt.goods_total_centavos, v_errand.estimated_goods_centavos, v_spent
  )
  on conflict (errand_id) do nothing;
end;
$$;

-- Only the two cancel RPCs (definer, owner) call it; not even web-admin.
revoke all on function public.release_errand_float_on_cancel(uuid, uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Both cancel paths use it (bodies otherwise as 20251204130000 / 140000)
-- ---------------------------------------------------------------------------
create or replace function public.cancel_active_errand(p_errand_id uuid)
returns public.errands
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_row public.errands;
  v_from text;
begin
  if v_actor is null then
    raise exception 'not authenticated';
  end if;

  select * into v_row
  from public.errands
  where id = p_errand_id
    and (customer_id = v_actor or rider_id = v_actor)
  for update;

  if not found then
    raise exception 'errand not found';
  end if;

  if v_row.status not in ('confirmed', 'purchasing', 'picking_up', 'in_transit') then
    raise exception 'cannot cancel errand in current status';
  end if;

  -- The rider may have spent their own cash on the goods by now.
  if v_actor = v_row.customer_id and v_row.status <> 'confirmed' then
    raise exception 'Your rider has already started, so this errand can''t be cancelled. Message your rider or contact Norte.';
  end if;

  v_from := v_row.status;

  perform public.release_errand_float_on_cancel(p_errand_id, v_actor);

  update public.errands
  set
    status = 'cancelled',
    confirm_expires_at = null,
    updated_at = now()
  where id = p_errand_id
  returning * into v_row;

  perform public.log_errand_status_event(p_errand_id, v_from, 'cancelled', v_actor);
  return v_row;
end;
$$;

revoke all on function public.cancel_active_errand(uuid) from public, anon;
grant execute on function public.cancel_active_errand(uuid) to authenticated;

create or replace function public.admin_cancel_errand(
  p_admin_id uuid,
  p_errand_id uuid,
  p_note text
)
returns public.errands
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.errands;
  v_from text;
  v_note text := btrim(coalesce(p_note, ''));
begin
  if not exists (
    select 1 from public.profiles as p where p.id = p_admin_id and p.role = 'admin'
  ) then
    raise exception 'admin required' using errcode = '42501';
  end if;

  if char_length(v_note) < 10 then
    raise exception 'Give a reason of at least 10 characters.' using errcode = '22023';
  end if;
  if char_length(v_note) > 500 then
    raise exception 'Keep the reason under 500 characters.' using errcode = '22023';
  end if;

  select * into v_row
  from public.errands
  where id = p_errand_id
  for update;

  if not found then
    raise exception 'errand not found';
  end if;

  if p_admin_id in (v_row.customer_id, v_row.rider_id) then
    raise exception 'You cannot cancel an errand you are part of.' using errcode = '42501';
  end if;

  if v_row.status not in (
    'awaiting_rider', 'awaiting_confirm', 'confirmed', 'purchasing', 'picking_up', 'in_transit'
  ) then
    raise exception 'This errand is already %, so it can''t be cancelled.', v_row.status;
  end if;

  v_from := v_row.status;

  -- No-op when nothing is reserved (awaiting_*); must run before rider_id changes.
  perform public.release_errand_float_on_cancel(p_errand_id, p_admin_id);

  update public.errands
  set
    status = 'cancelled',
    rider_id = case when v_from in ('awaiting_rider', 'awaiting_confirm') then null else rider_id end,
    confirm_expires_at = null,
    updated_at = now()
  where id = p_errand_id
  returning * into v_row;

  insert into public.errand_status_events (errand_id, from_status, to_status, actor_id, note)
  values (p_errand_id, v_from, 'cancelled', p_admin_id, v_note);

  return v_row;
end;
$$;

revoke all on function public.admin_cancel_errand(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.admin_cancel_errand(uuid, uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- 4. Ops closes a case
-- ---------------------------------------------------------------------------
create or replace function public.admin_resolve_cancel_case(
  p_admin_id uuid,
  p_case_id uuid,
  p_outcome text,
  p_paid_back_centavos bigint,
  p_note text
)
returns public.errand_cancel_cases
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_case public.errand_cancel_cases;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not exists (
    select 1 from public.profiles as p where p.id = p_admin_id and p.role = 'admin'
  ) then
    raise exception 'admin required' using errcode = '42501';
  end if;

  if p_outcome is null
     or p_outcome not in ('rider_paid_back', 'rider_kept_goods', 'goods_returned', 'nothing_bought') then
    raise exception 'Choose what happened to the goods.' using errcode = '22023';
  end if;

  if p_outcome = 'rider_paid_back' and (p_paid_back_centavos is null or p_paid_back_centavos <= 0) then
    raise exception 'Enter how much the rider was paid back.' using errcode = '22023';
  end if;
  if p_outcome <> 'rider_paid_back' and p_paid_back_centavos is not null then
    raise exception 'Only "Rider paid back" takes an amount.' using errcode = '22023';
  end if;
  if v_note is not null and char_length(v_note) > 500 then
    raise exception 'Keep the note under 500 characters.' using errcode = '22023';
  end if;

  select * into v_case from public.errand_cancel_cases where id = p_case_id for update;
  if not found then
    raise exception 'case not found';
  end if;

  if p_admin_id in (v_case.rider_id, v_case.customer_id) then
    raise exception 'You cannot settle an errand you are part of.' using errcode = '42501';
  end if;

  if v_case.status <> 'open' then
    raise exception 'This case is already settled. Refresh the page to see the latest.';
  end if;

  update public.errand_cancel_cases
  set
    status = 'resolved',
    outcome = p_outcome,
    paid_back_centavos = case when p_outcome = 'rider_paid_back' then p_paid_back_centavos end,
    resolution_note = v_note,
    resolved_by = p_admin_id,
    resolved_at = now()
  where id = p_case_id
  returning * into v_case;

  return v_case;
end;
$$;

revoke all on function public.admin_resolve_cancel_case(uuid, uuid, text, bigint, text) from public, anon, authenticated;
grant execute on function public.admin_resolve_cancel_case(uuid, uuid, text, bigint, text) to service_role;
