-- F3.4 / F7.4 — a "to settle" case for a Padeliver cancelled after the rider headed to the pickup
--
-- With ADR-048 (PR #75, `20251223090000`) a rider can't give back a Padeliver once it
-- is `picking_up`; only an ops cancel (`admin_cancel_errand`) ends it. Until now that cancel recorded
-- nothing about a parcel that may already be with the rider. Now it opens a case
-- in the same table and "to settle" list as a Pabili's fronted goods:
--   - `errand_cancel_cases.kind`: 'goods' (Pabili, rider_fronts_cod, as before) or
--     'parcel' (Padeliver cancelled in `picking_up` or `in_transit`);
--   - a parcel case is about custody only (developer, 2026-12-19): no amounts, the
--     rider's declared cash is not touched (Padeliver needs no rider cash);
--   - ops closes it with where the parcel ended up: returned to the seller,
--     delivered to the customer, or never picked up (`admin_resolve_cancel_case`,
--     same six arguments; it now checks the outcome against the case's kind).
-- Nothing here moves money. RLS and grants on the table are unchanged.
-- Copied bodies are verbatim except the added branch / checks and one message: an
-- unknown outcome now says "Choose what happened." (the goods wording stays for a
-- goods case given a parcel outcome).

-- ---------------------------------------------------------------------------
-- 1. Case kind, and the shape of each kind
-- ---------------------------------------------------------------------------
alter table public.errand_cancel_cases
  add column if not exists kind text not null default 'goods';

alter table public.errand_cancel_cases
  drop constraint if exists errand_cancel_cases_kind_check;
alter table public.errand_cancel_cases
  add constraint errand_cancel_cases_kind_check check (kind in ('goods', 'parcel'));

-- cancelled_from and outcome now depend on the kind (column checks from 20251204150000).
alter table public.errand_cancel_cases
  drop constraint if exists errand_cancel_cases_cancelled_from_check;
alter table public.errand_cancel_cases
  drop constraint if exists errand_cancel_cases_outcome_check;
alter table public.errand_cancel_cases
  drop constraint if exists errand_cancel_cases_kind_shape;

alter table public.errand_cancel_cases
  add constraint errand_cancel_cases_kind_shape check (
    (kind = 'goods'
     and cancelled_from in ('purchasing', 'in_transit')
     and (outcome is null
          or outcome in ('rider_paid_back', 'rider_kept_goods', 'goods_returned', 'nothing_bought')))
    or (kind = 'parcel'
        and cancelled_from in ('picking_up', 'in_transit')
        -- Custody only: no receipt, no amounts.
        and receipt_id is null
        and receipt_goods_centavos is null
        and budget_goods_centavos = 0
        and assumed_spent_centavos = 0
        and (outcome is null
             or outcome in ('parcel_returned_to_seller', 'parcel_delivered', 'parcel_not_picked_up')))
  );

-- ---------------------------------------------------------------------------
-- 2. release_errand_float_on_cancel: body from 20251218090000_goods_budget_requests.sql,
--    plus the Padeliver branch (parcel case).
-- ---------------------------------------------------------------------------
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
  -- ADR-028: give back the commission held at accept.
  perform public.credit_release_job_hold('errand', p_errand_id, p_actor);

  -- Padeliver after "Head to pickup": the parcel may be with the rider (ADR-048).
  -- Custody only; no amounts and no change to the rider's declared cash. Every Padeliver
  -- is `customer_paid_seller` today (errands check); a mode where the rider holds money
  -- would need its own case shape.
  if v_errand.rider_id is not null
     and v_errand.kind = 'padeliver'
     and v_errand.status in ('picking_up', 'in_transit') then
    insert into public.errand_cancel_cases (
      errand_id, rider_id, customer_id, cancelled_from, cancelled_by, kind,
      receipt_id, receipt_goods_centavos, budget_goods_centavos, assumed_spent_centavos
    ) values (
      p_errand_id, v_errand.rider_id, v_errand.customer_id, v_errand.status, p_actor, 'parcel',
      null, null, 0, 0
    )
    on conflict (errand_id) do nothing;
    return;
  end if;

  if v_errand.rider_id is null
     or v_errand.kind <> 'pabili'
     or v_errand.settlement_mode <> 'rider_fronts_cod'
     or v_errand.status not in ('purchasing', 'in_transit') then
    return;
  end if;

  select * into v_receipt from public.errand_receipts where errand_id = p_errand_id;
  v_spent := coalesce(
    v_receipt.goods_total_centavos,
    greatest(
      v_errand.estimated_goods_centavos,
      (select max(r.requested_goods_centavos) from public.errand_budget_requests as r
       where r.errand_id = p_errand_id and r.status = 'approved')
    ),
    0
  );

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

-- Only the cancel RPCs (definer, owner) call it; not even web-admin.
revoke all on function public.release_errand_float_on_cancel(uuid, uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. admin_resolve_cancel_case: body from 20251206120000_customer_track_record.sql;
--    the outcome is now checked against the case's kind.
-- ---------------------------------------------------------------------------
create or replace function public.admin_resolve_cancel_case(
  p_admin_id uuid,
  p_case_id uuid,
  p_outcome text,
  p_paid_back_centavos bigint,
  p_note text,
  p_customer_at_fault boolean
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
     or p_outcome not in (
       'rider_paid_back', 'rider_kept_goods', 'goods_returned', 'nothing_bought',
       'parcel_returned_to_seller', 'parcel_delivered', 'parcel_not_picked_up'
     ) then
    raise exception 'Choose what happened.' using errcode = '22023';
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
  -- F1.2: every settled case says whether the customer caused it.
  if p_customer_at_fault is null then
    raise exception 'Say whether this was the customer''s fault.' using errcode = '22023';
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

  if v_case.kind = 'parcel' and p_outcome not like 'parcel\_%' then
    raise exception 'Choose what happened to the parcel.' using errcode = '22023';
  end if;
  if v_case.kind = 'goods' and p_outcome like 'parcel\_%' then
    raise exception 'Choose what happened to the goods.' using errcode = '22023';
  end if;

  update public.errand_cancel_cases
  set
    status = 'resolved',
    outcome = p_outcome,
    paid_back_centavos = case when p_outcome = 'rider_paid_back' then p_paid_back_centavos end,
    resolution_note = v_note,
    customer_at_fault = p_customer_at_fault,
    resolved_by = p_admin_id,
    resolved_at = now()
  where id = p_case_id
  returning * into v_case;

  return v_case;
end;
$$;

revoke all on function public.admin_resolve_cancel_case(uuid, uuid, text, bigint, text, boolean) from public, anon, authenticated;
grant execute on function public.admin_resolve_cancel_case(uuid, uuid, text, bigint, text, boolean) to service_role;
