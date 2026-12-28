-- F9.1 / F1.15: deleting an account gives the unused vouchers' value back to the reward budget.
--
-- account_delete (20260106090000, last redefined in 20260111090000) voided a customer's `issued` vouchers but left
-- their face value in reward_budget_months.committed_centavos. admin_void_voucher and expire_customer_vouchers
-- (20260102090000) both release it. Each deleted account with an unused welcome voucher kept its value committed for
-- good, shrinking what Norte could issue that month and breaking committed = open face value, which 20260102090000
-- asserts. Found by the feature audit (docs/team/AUDIT-2026-12-28.md §2 #1).
--
-- 1. account_delete: same function, except the voucher step locks the vouchers' budget months first (in month order,
--    like expire_customer_vouchers) and releases each month's share in the same statement.
-- 2. Reconcile, after (1): set each month's committed_centavos back to the face value of its open (issued / reserved)
--    vouchers. Deletions can only have left committed too high; the notice reports corrections up and down separately
--    (a month below its open face value would point to another bug).
-- `supabase db push` runs each statement on its own (no transaction around the file), so the table locks live inside
-- the reconcile's DO block, and (1) comes first: a delete that commits before the recount is counted by it, one that
-- starts after it runs the new body.
-- No shared domain change: the budget rules in packages/shared/src/domain/vouchers.ts are unchanged.

-- ---------------------------------------------------------------------------
-- 1. account_delete releases what it voids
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

  -- Unused vouchers are voided and their value goes back to the month each was issued from (as admin_void_voucher and
  -- expire_customer_vouchers do). Budget months are locked first, in month order, like expire_customer_vouchers.
  -- Shortcut (as there): a voucher issued to this customer between this lock and the update below locks its month
  -- inside the update, out of order; the worst case is a deadlock that rolls the delete back, never wrong money.
  perform 1 from public.reward_budget_months as b
  where b.month in (select v.budget_month from public.customer_vouchers as v
                    where v.customer_id = p_user_id and v.status = 'issued')
  order by b.month
  for update;
  with voided as (
    update public.customer_vouchers
    set status = 'void', void_reason = 'Account deleted.', voided_by = p_user_id, voided_at = now()
    where customer_id = p_user_id and status = 'issued'
    returning budget_month, face_centavos
  ), per_month as (
    select budget_month, sum(face_centavos) as face from voided group by budget_month
  )
  update public.reward_budget_months as b
  set committed_centavos = b.committed_centavos - pm.face, updated_at = now()
  from per_month as pm
  where b.month = pm.budget_month;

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

comment on function public.account_delete(uuid) is
  'F1.15 (ADR-054): anonymise and close an account for the delete-account Edge Function (service role only); voids unused vouchers and releases their reward budget (20260117090000).';

revoke all on function public.account_delete(uuid) from public, anon, authenticated;
grant execute on function public.account_delete(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 2. Reconcile existing drift
-- ---------------------------------------------------------------------------

do $$
declare
  v_months int;
  v_released bigint;
  v_added bigint;
begin
  -- Nothing may issue, reserve, spend or void a voucher while the months are recounted; the locks last until this
  -- block's transaction ends. Voucher writers do not share one lock order (settling locks the voucher, then the
  -- month; issuing, expiry and voids lock the month first), so a writer caught half-way can make this block hit
  -- lock_timeout or a deadlock (40P01) and roll back. Nothing is lost: re-run the push in a quiet window.
  perform set_config('lock_timeout', '5s', true);
  lock table public.reward_budget_months in exclusive mode;
  lock table public.customer_vouchers in share mode;

  create temp table reward_budget_drift on commit drop as
  select b.month, b.committed_centavos - o.face as drift, o.face
  from public.reward_budget_months as b
  cross join lateral (
    select coalesce(sum(v.face_centavos), 0)::bigint as face
    from public.customer_vouchers as v
    where v.budget_month = b.month and v.status in ('issued', 'reserved')
  ) as o
  where b.committed_centavos <> o.face;

  select count(*)::int,
         coalesce(sum(d.drift) filter (where d.drift > 0), 0),
         coalesce(-sum(d.drift) filter (where d.drift < 0), 0)
  into v_months, v_released, v_added
  from reward_budget_drift as d;

  update public.reward_budget_months as b
  set committed_centavos = d.face, updated_at = now()
  from reward_budget_drift as d
  where b.month = d.month;

  raise notice 'reward budget reconcile: % month(s) corrected, % centavos released, % centavos added back', v_months, v_released, v_added;
end;
$$;
