-- F1.2 — no-shows and the customer track record
--
-- Riders want to know who they are fronting cash for, and ops needs a list of
-- customers. A customer's track record is:
--   - delivered errands (errands.status = 'delivered'; cancelled ones never count);
--   - cancel cases ops settled as the customer's fault (a no-show or fake order).
--     A rider drop is not the customer's fault, so ops must answer the question
--     on every case they settle: errand_cancel_cases.customer_at_fault, null until
--     resolved, set through admin_resolve_cancel_case (now six arguments);
--   - wrong-pin reports riders filed about them (job_pin_reports.customer_id;
--     ops only — riders never see this count).
-- Read paths:
--   customer_track_record   internal helper (no client or service-role grant);
--   rider_errand_customer   the rider on an errand (picked or confirmed) sees the
--                           customer's name, delivered count and no-shows;
--   admin_customers         web-admin list (service role only).
-- Nothing here changes trust state except the fault answer, which only
-- admin_resolve_cancel_case writes (ADR-016).

-- ---------------------------------------------------------------------------
-- 1. The fault answer on cancel cases
-- ---------------------------------------------------------------------------
alter table public.errand_cancel_cases
  add column customer_at_fault boolean;

-- Open cases carry no answer. Cases settled before this migration keep null
-- (unknown), which counts as not at fault; the RPC requires it from now on.
alter table public.errand_cancel_cases
  add constraint errand_cancel_cases_fault_after_resolve
    check (status = 'resolved' or customer_at_fault is null);

-- Per-customer counts for the track record (few rows; partial keeps it small).
create index if not exists errand_cancel_cases_customer_fault_idx
  on public.errand_cancel_cases (customer_id) where customer_at_fault;

-- ---------------------------------------------------------------------------
-- 2. admin_resolve_cancel_case (body from 20251204150000) + customer_at_fault
-- ---------------------------------------------------------------------------
drop function public.admin_resolve_cancel_case(uuid, uuid, text, bigint, text);

create function public.admin_resolve_cancel_case(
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

-- ---------------------------------------------------------------------------
-- 3. customer_track_record — internal
-- ---------------------------------------------------------------------------
-- Indexed: errands_customer_created_idx, job_pin_reports_customer_idx and the
-- partial index above.
create or replace function public.customer_track_record(p_customer_id uuid)
returns table (delivered_count int, at_fault_cancel_count int, wrong_pin_reports int)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select count(*)::int from public.errands as e
     where e.customer_id = p_customer_id and e.status = 'delivered'),
    (select count(*)::int from public.errand_cancel_cases as c
     where c.customer_id = p_customer_id and c.customer_at_fault),
    (select count(*)::int from public.job_pin_reports as r
     where r.customer_id = p_customer_id);
$$;

-- Only the definer RPCs below call it; not apps, not web-admin directly.
revoke all on function public.customer_track_record(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. rider_errand_customer — the errand's rider sees who they deliver to
-- ---------------------------------------------------------------------------
-- errands.rider_id is set when the customer picks the rider (awaiting_confirm,
-- customer_select_rider / _v2) and kept once confirmed; it goes back to null
-- on decline or timeout, so a rider who was not chosen sees nothing.
-- TODO(F2.8): when live job_offers land, also answer for a rider holding a live
-- offer on this errand, so they see the track record before accepting.
-- Wrong-pin reports stay ops-only (ADR-031).
create or replace function public.rider_errand_customer(p_errand_id uuid)
returns table (display_name text, delivered_count int, at_fault_cancel_count int)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
  v_customer_id uuid;
begin
  if v_rider_id is null then
    return;
  end if;

  select e.customer_id into v_customer_id
  from public.errands as e
  where e.id = p_errand_id and e.rider_id = v_rider_id;

  if v_customer_id is null then
    return;
  end if;

  return query
  select p.display_name, t.delivered_count, t.at_fault_cancel_count
  from public.profiles as p
  cross join public.customer_track_record(v_customer_id) as t
  where p.id = v_customer_id;
end;
$$;

revoke all on function public.rider_errand_customer(uuid) from public, anon;
grant execute on function public.rider_errand_customer(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. admin_customers — web-admin list (service role only)
-- ---------------------------------------------------------------------------
-- Customers: role 'customer' without a rider_profiles row, or anyone who has
-- ordered an errand (an admin or rider who also orders). Riders keep the
-- default role 'customer', so without the rider_profiles check every rider
-- would be listed. Counts are aggregated once, not per row.
create or replace function public.admin_customers(p_admin_id uuid)
returns table (
  id uuid,
  display_name text,
  phone text,
  created_at timestamptz,
  customer_status text,
  delivered_count int,
  at_fault_cancel_count int,
  wrong_pin_reports int
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin_actor(p_admin_id);

  return query
  with errand_counts as (
    select e.customer_id, count(*) filter (where e.status = 'delivered')::int as delivered
    from public.errands as e
    group by e.customer_id
  ),
  fault_counts as (
    select c.customer_id, count(*)::int as at_fault
    from public.errand_cancel_cases as c
    where c.customer_at_fault
    group by c.customer_id
  ),
  pin_counts as (
    select r.customer_id, count(*)::int as reports
    from public.job_pin_reports as r
    group by r.customer_id
  )
  select
    p.id,
    p.display_name,
    p.phone,
    p.created_at,
    p.customer_status,
    coalesce(ec.delivered, 0),
    coalesce(fc.at_fault, 0),
    coalesce(pc.reports, 0)
  from public.profiles as p
  left join errand_counts as ec on ec.customer_id = p.id
  left join fault_counts as fc on fc.customer_id = p.id
  left join pin_counts as pc on pc.customer_id = p.id
  where (
      p.role = 'customer'
      and not exists (select 1 from public.rider_profiles as rp where rp.profile_id = p.id)
    )
    or ec.customer_id is not null
  order by p.created_at desc;
end;
$$;

revoke all on function public.admin_customers(uuid) from public, anon, authenticated;
grant execute on function public.admin_customers(uuid) to service_role;
