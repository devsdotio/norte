-- F6.5 — the customer approves going over budget.
--
-- A Pabili rider who pays for the goods may spend up to 110% of the customer's budget (the float reserve). Above that,
-- the receipt is refused (`over_budget_needs_approval`) until the customer, or ops for a customer who called, approves
-- a request for the new total. Requests and answers touch `errands.updated_at`, so both open screens refresh through
-- the Realtime they already use, and push the other side (no amounts in the push text).
--
-- Rule mirrored in packages/shared/src/domain/goods-budget.ts (goodsLimitCentavos, needsBudgetApproval).

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. Requests
-- ---------------------------------------------------------------------------
create table public.errand_budget_requests (
  id uuid primary key default gen_random_uuid(),
  errand_id uuid not null references public.errands (id) on delete cascade,
  rider_id uuid not null references public.profiles (id) on delete restrict,
  customer_id uuid not null references public.profiles (id) on delete restrict,
  requested_goods_centavos bigint not null check (requested_goods_centavos > 0),
  budget_goods_centavos bigint not null check (budget_goods_centavos >= 0),
  -- The service fee the customer pays at the door if the rider buys exactly this much (ADR-029).
  service_fee_centavos bigint not null check (service_fee_centavos >= 0),
  note text check (note is null or char_length(note) <= 200),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'replaced')),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  decision_note text check (decision_note is null or char_length(decision_note) <= 500),
  -- clock_timestamp: several requests in one transaction still order.
  created_at timestamptz not null default clock_timestamp()
);

comment on table public.errand_budget_requests is
  'F6.5: a Pabili rider asks the customer to approve a goods total above 110% of the budget. Written only by '
  'rider_request_budget, customer_answer_budget and admin_answer_budget.';

create unique index errand_budget_requests_one_pending_idx
  on public.errand_budget_requests (errand_id) where status = 'pending';
create index errand_budget_requests_errand_idx on public.errand_budget_requests (errand_id, created_at);
create index errand_budget_requests_pending_idx on public.errand_budget_requests (created_at) where status = 'pending';

alter table public.errand_budget_requests enable row level security;

create policy errand_budget_requests_select_party
  on public.errand_budget_requests
  for select
  to authenticated
  using (rider_id = (select auth.uid()) or customer_id = (select auth.uid()));

revoke all on table public.errand_budget_requests from public, anon, authenticated, service_role;
grant select on table public.errand_budget_requests to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Push kinds
-- ---------------------------------------------------------------------------
-- Must match packages/shared/src/domain/push.ts (checked by supabase/functions/send-push tests).
alter table public.push_outbox drop constraint push_outbox_kind_check;
alter table public.push_outbox add constraint push_outbox_kind_check check (kind in (
  'job_picked', 'job_cancelled', 'topup_approved', 'topup_rejected',
  'kyc_approved', 'kyc_resubmit', 'kyc_rejected', 'budget_answer',
  'rider_accepted', 'rider_unavailable', 'shopping', 'picking_up', 'on_the_way', 'delivered', 'errand_cancelled',
  'budget_request',
  'message'
));

-- ---------------------------------------------------------------------------
-- 3. The limit
-- ---------------------------------------------------------------------------
create or replace function public.errand_goods_limit_centavos(p_errand_id uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(
    public.float_reserve_centavos(e.estimated_goods_centavos),
    coalesce((
      select max(r.requested_goods_centavos) from public.errand_budget_requests as r
      where r.errand_id = e.id and r.status = 'approved'
    ), 0)
  )
  from public.errands as e
  where e.id = p_errand_id;
$$;

comment on function public.errand_goods_limit_centavos(uuid) is
  'F6.5: the most the rider may spend on goods: 110% of the budget, or a larger approved request.';

-- ---------------------------------------------------------------------------
-- 4. The rider asks
-- ---------------------------------------------------------------------------
create or replace function public.rider_request_budget(p_errand_id uuid, p_goods_centavos bigint, p_note text default null)
returns public.errand_budget_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
  v_errand public.errands;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_fee bigint;
  v_row public.errand_budget_requests;
begin
  if v_rider_id is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  select * into v_errand from public.errands
  where id = p_errand_id and rider_id = v_rider_id
  for update;
  if not found then
    raise exception 'errand not found' using errcode = 'P0002';
  end if;

  if v_errand.kind != 'pabili' or v_errand.settlement_mode = 'customer_paid_seller' then
    raise exception 'Only a Pabili the rider pays for has a budget to raise.' using errcode = '22023';
  end if;
  if v_errand.status != 'purchasing' then
    raise exception 'You can ask for a bigger budget only while shopping.' using errcode = '22023';
  end if;
  if p_goods_centavos is null or p_goods_centavos <= public.errand_goods_limit_centavos(p_errand_id) then
    raise exception 'That total is within the budget. Go ahead and buy.' using errcode = '22023';
  end if;
  if char_length(v_note) > 200 then
    raise exception 'Keep the note under 200 characters.' using errcode = '22023';
  end if;
  -- Every request counts, answered or replaced.
  if (select count(*) from public.errand_budget_requests where errand_id = p_errand_id) >= 5 then
    raise exception 'You already asked 5 times on this errand. Contact Norte.' using errcode = '22023';
  end if;
  -- The rider pays the store with their own cash: never ask for more than they said they carry (less what other
  -- jobs hold). Matching reserves only 110% of the budget, so this is the only check on a bigger total.
  if p_goods_centavos > coalesce((
    select pr.declared_cash_centavos - (pr.reserved_float_centavos - v_errand.reserved_float_centavos)
    from public.rider_presence as pr where pr.rider_id = v_rider_id
  ), 0) then
    raise exception 'That''s more cash than you said you carry. Update your cash on Home, then ask again.'
      using errcode = '22023';
  end if;

  -- A new total replaces the one still waiting.
  update public.errand_budget_requests set status = 'replaced'
  where errand_id = p_errand_id and status = 'pending';

  -- ADR-029: the service fee follows the goods total, never below the quoted fee (as rider_submit_receipt charges it).
  v_fee := greatest(
    v_errand.service_fee_centavos,
    coalesce((
      select public.service_fee_for_goods(f.service_fee_bands, p_goods_centavos)
      from public.zone_fare_config as f where f.id = v_errand.fare_config_id
    ), 0)
  );

  insert into public.errand_budget_requests (
    errand_id, rider_id, customer_id, requested_goods_centavos, budget_goods_centavos, service_fee_centavos, note
  )
  values (
    p_errand_id, v_rider_id, v_errand.customer_id, p_goods_centavos, v_errand.estimated_goods_centavos, v_fee, v_note
  )
  returning * into v_row;

  update public.errands set updated_at = now() where id = p_errand_id;
  perform public.push_enqueue(v_errand.customer_id, 'budget_request', jsonb_build_object('errandId', p_errand_id));
  return v_row;
end;
$$;

comment on function public.rider_request_budget(uuid, bigint, text) is
  'F6.5: the errand''s rider asks the customer to approve a goods total above the limit, while shopping.';

-- ---------------------------------------------------------------------------
-- 5. The customer, or ops, answers
-- ---------------------------------------------------------------------------
-- Shared by both answers: the errand is locked first, then the request.
create or replace function public.answer_budget_request(
  p_request_id uuid,
  p_actor uuid,
  p_customer_only boolean,
  p_approve boolean,
  p_note text
)
returns public.errand_budget_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_errand_id uuid;
  v_errand public.errands;
  v_row public.errand_budget_requests;
begin
  select errand_id into v_errand_id from public.errand_budget_requests where id = p_request_id;

  select * into v_errand from public.errands
  where id = v_errand_id and (not p_customer_only or customer_id = p_actor)
  for update;
  if not found then
    raise exception 'request not found' using errcode = 'P0002';
  end if;

  select * into v_row from public.errand_budget_requests where id = p_request_id for update;
  if v_row.status != 'pending' then
    raise exception 'This request was already answered.' using errcode = '22023';
  end if;
  if v_errand.status != 'purchasing' or v_errand.rider_id is distinct from v_row.rider_id then
    raise exception 'The rider is no longer shopping.' using errcode = '22023';
  end if;

  update public.errand_budget_requests
  set status = case when p_approve then 'approved' else 'declined' end,
      decided_by = p_actor,
      decided_at = now(),
      decision_note = p_note
  where id = p_request_id
  returning * into v_row;

  update public.errands set updated_at = now() where id = v_errand_id;
  perform public.push_enqueue(v_row.rider_id, 'budget_answer',
    jsonb_build_object('errandId', v_errand_id, 'approved', p_approve));
  return v_row;
end;
$$;

create or replace function public.customer_answer_budget(p_request_id uuid, p_approve boolean)
returns public.errand_budget_requests
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_approve is null then
    raise exception 'answer required' using errcode = '22023';
  end if;
  return public.answer_budget_request(p_request_id, auth.uid(), true, p_approve, null);
end;
$$;

comment on function public.customer_answer_budget(uuid, boolean) is
  'F6.5: the errand''s customer approves or declines the rider''s pending budget request.';

create or replace function public.admin_answer_budget(p_admin_id uuid, p_request_id uuid, p_approve boolean, p_note text)
returns public.errand_budget_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_note text := btrim(coalesce(p_note, ''));
begin
  perform public.assert_admin_actor(p_admin_id);
  if p_approve is null then
    raise exception 'answer required' using errcode = '22023';
  end if;
  if char_length(v_note) < 10 then
    raise exception 'Give a reason of at least 10 characters.' using errcode = '22023';
  end if;
  if char_length(v_note) > 500 then
    raise exception 'Keep the reason under 500 characters.' using errcode = '22023';
  end if;
  return public.answer_budget_request(p_request_id, p_admin_id, false, p_approve, v_note);
end;
$$;

comment on function public.admin_answer_budget(uuid, uuid, boolean, text) is
  'F6.5: ops approves or declines a pending budget request for a customer who called; a reason is required.';

-- ---------------------------------------------------------------------------
-- 6. rider_submit_receipt: from 20251206110000_customer_over_cap_receipts.sql, plus the budget check.
-- ---------------------------------------------------------------------------
create or replace function public.rider_submit_receipt(
  p_errand_id uuid,
  p_storage_path text,
  p_mime_type text,
  p_goods_total_centavos bigint,
  p_confirm_over_cap boolean default false
)
returns public.errands
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
  v_row public.errands;
  v_from text;
  v_over_cap boolean;
begin
  if v_rider_id is null then
    raise exception 'not authenticated';
  end if;

  select * into v_row
  from public.errands
  where id = p_errand_id and rider_id = v_rider_id
  for update;

  if not found then
    raise exception 'errand not found';
  end if;

  if v_row.kind != 'pabili' then
    raise exception 'receipts are only required for pabili';
  end if;

  if v_row.status != 'purchasing' then
    raise exception 'errand not in purchasing';
  end if;

  if p_goods_total_centavos is null or p_goods_total_centavos <= 0 then
    raise exception 'goods total required';
  end if;

  if p_storage_path is null
    or split_part(p_storage_path, '/', 1) != p_errand_id::text then
    raise exception 'receipt path must live under the errand folder';
  end if;

  if p_mime_type not in ('image/jpeg', 'image/jpg', 'image/png', 'image/webp') then
    raise exception 'unsupported receipt image type';
  end if;

  -- F1.2: more than the cap this errand was created under needs the rider's confirmation.
  v_over_cap := v_row.goods_cap_centavos is not null
    and p_goods_total_centavos > v_row.goods_cap_centavos;

  if v_over_cap and not coalesce(p_confirm_over_cap, false) then
    raise exception 'over_new_customer_cap' using errcode = 'P0001';
  end if;

  -- F6.5: above 110% of the budget, the customer (or ops) must have approved the total first.
  if v_row.settlement_mode != 'customer_paid_seller'
    and p_goods_total_centavos > public.errand_goods_limit_centavos(p_errand_id) then
    raise exception 'over_budget_needs_approval' using errcode = 'P0001';
  end if;

  insert into public.errand_receipts (
    errand_id,
    rider_id,
    storage_path,
    mime_type,
    goods_total_centavos
  )
  values (
    p_errand_id,
    v_rider_id,
    p_storage_path,
    p_mime_type,
    p_goods_total_centavos
  );

  v_from := v_row.status;

  update public.errands
  set
    status = 'in_transit',
    -- ADR-029: the service fee follows what was actually bought, never below the
    -- quoted fee, on the errand's own fare version (a low budget can't avoid it).
    service_fee_centavos = greatest(
      v_row.service_fee_centavos,
      coalesce((
        select public.service_fee_for_goods(f.service_fee_bands, p_goods_total_centavos)
        from public.zone_fare_config as f where f.id = v_row.fare_config_id
      ), 0)
    ),
    -- F1.2: when the rider confirmed a receipt over the new customer's cap.
    receipt_over_cap_confirmed_at = case
      when v_over_cap then now()
      else v_row.receipt_over_cap_confirmed_at
    end,
    updated_at = now()
  where id = p_errand_id
  returning * into v_row;

  perform public.log_errand_status_event(p_errand_id, v_from, 'in_transit', v_rider_id);
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. release_errand_float_on_cancel: from 20251204170000_rider_credit_per_job.sql. Cancelled while shopping with no
--    receipt: assume the rider spent up to the approved total (F6.5), not only the original budget.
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

-- ---------------------------------------------------------------------------
-- 8. Grants
-- ---------------------------------------------------------------------------
revoke all on function public.errand_goods_limit_centavos(uuid) from public, anon, authenticated, service_role;
revoke all on function public.answer_budget_request(uuid, uuid, boolean, boolean, text) from public, anon, authenticated, service_role;

revoke all on function public.rider_request_budget(uuid, bigint, text) from public, anon, authenticated, service_role;
grant execute on function public.rider_request_budget(uuid, bigint, text) to authenticated, service_role;
revoke all on function public.customer_answer_budget(uuid, boolean) from public, anon, authenticated, service_role;
grant execute on function public.customer_answer_budget(uuid, boolean) to authenticated, service_role;
revoke all on function public.admin_answer_budget(uuid, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.admin_answer_budget(uuid, uuid, boolean, text) to service_role;
