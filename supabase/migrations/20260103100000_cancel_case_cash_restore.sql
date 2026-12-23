-- Audit fixes 2026-12-21 (accounting) — a "to settle" goods case gives the rider's cash back when it should.
--
-- Until now a cancel after shopping took the spent amount off the rider's declared cash
-- (release_errand_float_on_cancel) and nothing ever added it back, even when nothing was bought, the goods were
-- returned or the rider was paid back; the rider dropped out of cash jobs until they re-declared by hand. And
-- "Rider paid back" took any amount above 0.
--
--   errand_cancel_cases     two new columns:
--       declared_cash_reduced_centavos       what the cancel actually took off (the old update floors at the
--                                            reserved float, so it can be less than assumed_spent_centavos);
--       declared_cash_after_cancel_centavos  the rider's declared cash right after that;
--       cash_restored_centavos               what resolving the case gave back (0 when nothing was).
--   release_errand_float_on_cancel   as in 20251225090000, plus it records the first two.
--   admin_resolve_cancel_case        as in 20251225090000, plus:
--       - "Rider paid back" can't be more than the case's assumed spent amount;
--       - goods case: nothing_bought / goods_returned give back what the cancel took off; rider_paid_back gives
--         back the amount paid (never more than was taken off); rider_kept_goods gives back nothing;
--       - only while the rider's declared cash is still what the cancel left: a rider who has re-declared since
--         already told us what they hold, so nothing is added on top (no double count);
--       - never above the rider's tier cap.
--     The "unchanged" test errs low: with two open cases for one rider, the earlier one resolved after the later
--     cancel gives nothing back (cash_restored_centavos = 0 tells ops to have the rider re-declare). It never adds
--     cash that wasn't taken off.
-- Cases opened before this migration have no recorded amounts, so resolving them gives nothing back (as before).
-- Copied bodies are verbatim except the lines marked "audit 2026-12-21".

set local lock_timeout = '5s';

alter table public.errand_cancel_cases
  add column if not exists declared_cash_reduced_centavos bigint
    check (declared_cash_reduced_centavos is null or declared_cash_reduced_centavos >= 0),
  add column if not exists declared_cash_after_cancel_centavos bigint
    check (declared_cash_after_cancel_centavos is null or declared_cash_after_cancel_centavos >= 0),
  add column if not exists cash_restored_centavos bigint
    check (cash_restored_centavos is null or cash_restored_centavos >= 0);

comment on column public.errand_cancel_cases.declared_cash_reduced_centavos is
  'What the cancel took off the rider''s declared cash (goods case). Null on cases opened before 20260103100000.';
comment on column public.errand_cancel_cases.declared_cash_after_cancel_centavos is
  'The rider''s declared cash right after the cancel; resolving only gives cash back while it is unchanged.';
comment on column public.errand_cancel_cases.cash_restored_centavos is
  'What resolving the case added back to the rider''s declared cash (0 when nothing).';

-- ---------------------------------------------------------------------------
-- 1. release_errand_float_on_cancel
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
  v_before bigint;  -- audit 2026-12-21
  v_after bigint;   -- audit 2026-12-21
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

  -- audit 2026-12-21: remember what was taken off, so resolving the case can give it back.
  select pr.declared_cash_centavos into v_before
  from public.rider_presence as pr
  where pr.rider_id = v_errand.rider_id
  for update;

  -- Never below what is still reserved for other errands (one active job today).
  update public.rider_presence
  set
    declared_cash_centavos = greatest(declared_cash_centavos - v_spent, reserved_float_centavos),
    updated_at = now()
  where rider_id = v_errand.rider_id
  returning declared_cash_centavos into v_after;

  insert into public.errand_cancel_cases (
    errand_id, rider_id, customer_id, cancelled_from, cancelled_by,
    receipt_id, receipt_goods_centavos, budget_goods_centavos, assumed_spent_centavos,
    declared_cash_reduced_centavos, declared_cash_after_cancel_centavos  -- audit 2026-12-21
  ) values (
    p_errand_id, v_errand.rider_id, v_errand.customer_id, v_errand.status, p_actor,
    v_receipt.id, v_receipt.goods_total_centavos, v_errand.estimated_goods_centavos, v_spent,
    greatest(coalesce(v_before, 0) - coalesce(v_after, 0), 0), v_after  -- audit 2026-12-21
  )
  on conflict (errand_id) do nothing;
end;
$$;

-- Only the cancel RPCs (definer, owner) call it; not even web-admin.
revoke all on function public.release_errand_float_on_cancel(uuid, uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. admin_resolve_cancel_case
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
  v_restore bigint := 0;  -- audit 2026-12-21
  v_restored bigint := 0; -- audit 2026-12-21
  v_tier smallint;        -- audit 2026-12-21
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

  -- audit 2026-12-21: the rider can't be paid back more than the case says they spent.
  if p_outcome = 'rider_paid_back' and p_paid_back_centavos > v_case.assumed_spent_centavos then
    raise exception 'The amount paid back can''t be more than ₱%, what the rider spent on this errand.',
      to_char(v_case.assumed_spent_centavos / 100.0, 'FM999,999,990.00')
      using errcode = '22023';
  end if;

  -- audit 2026-12-21: give back the cash the cancel took off the rider's declared cash.
  if v_case.kind = 'goods' and v_case.declared_cash_reduced_centavos is not null then
    v_restore := case p_outcome
      when 'nothing_bought' then v_case.declared_cash_reduced_centavos
      when 'goods_returned' then v_case.declared_cash_reduced_centavos
      when 'rider_paid_back' then least(p_paid_back_centavos, v_case.declared_cash_reduced_centavos)
      else 0
    end;
  end if;

  if v_restore > 0 then
    select rp.vehicle_tier into v_tier
    from public.rider_profiles as rp
    where rp.profile_id = v_case.rider_id;

    -- Only while the declared cash is still what the cancel left: a rider who re-declared since
    -- has already told us what they hold.
    update public.rider_presence as pr
    set
      declared_cash_centavos = least(
        pr.declared_cash_centavos + v_restore,
        greatest(public.tier_cap_centavos(v_tier), pr.declared_cash_centavos)
      ),
      updated_at = now()
    where pr.rider_id = v_case.rider_id
      and pr.declared_cash_centavos = v_case.declared_cash_after_cancel_centavos
    returning pr.declared_cash_centavos - v_case.declared_cash_after_cancel_centavos into v_restored;

    v_restored := coalesce(v_restored, 0);
  end if;

  update public.errand_cancel_cases
  set
    status = 'resolved',
    outcome = p_outcome,
    paid_back_centavos = case when p_outcome = 'rider_paid_back' then p_paid_back_centavos end,
    resolution_note = v_note,
    customer_at_fault = p_customer_at_fault,
    resolved_by = p_admin_id,
    resolved_at = now(),
    cash_restored_centavos = v_restored  -- audit 2026-12-21
  where id = p_case_id
  returning * into v_case;

  return v_case;
end;
$$;

revoke all on function public.admin_resolve_cancel_case(uuid, uuid, text, bigint, text, boolean) from public, anon, authenticated;
grant execute on function public.admin_resolve_cancel_case(uuid, uuid, text, bigint, text, boolean) to service_role;
