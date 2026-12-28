-- F1.11: suspending a customer releases their orders still waiting for a rider.
--
-- admin_set_customer_status (20251206090000) only set customer_status; customer_order_gate then refused new orders,
-- but an order already waiting (no rider yet, or picked and not accepted) could still be picked or accepted, and the
-- rider would spend their own cash on it. Found by the feature audit (docs/team/AUDIT-2026-12-28.md §2 #4).
--
-- 1. errands_guard_suspended_customer: no rider can be picked for (awaiting_rider -> awaiting_confirm) or accept
--    (-> confirmed, by pick or Fastest rider offer) a suspended customer's order. It reads the profile without a
--    lock: an accept that commits before the suspension leaves a confirmed order, which (2) skips. Anyone else
--    gets a neutral sentence, so a rider never learns the customer is on hold.
--    Fastest rider offers are not stopped (a guard in the offer sweep would abort it for every order); accepting
--    one still fails here.
-- 2. admin_set_customer_status: same function, except that suspending then cancels each of the customer's
--    awaiting_rider / awaiting_confirm orders through admin_cancel_errand (float release, status event, pushes),
--    in id order, with a fixed note the customer sees (never the admin's reason). Orders a rider already
--    accepted carry on; ops cancel those by hand. Reinstating cancels nothing and restores nothing.
--    The profile is locked FOR NO KEY UPDATE, not FOR UPDATE: a pick or accept that holds one of the errands
--    writes errand_status_events / push_outbox rows whose foreign keys take FOR KEY SHARE on this profile, and
--    FOR UPDATE would block that while (2) waits on the errand, a deadlock. NO KEY UPDATE still serialises two
--    suspends. Known limits: an order created in the instant before the suspension commits is missed and left to
--    the awaiting_rider timeout sweep (no rider can be picked for it meanwhile); and if the suspending admin is
--    the rider picked for one of the orders, admin_cancel_errand refuses and the suspension rolls back.
-- No shared domain change: no enum, shape or rule in packages/shared changes.

-- ---------------------------------------------------------------------------
-- 1. No rider for a suspended customer's order
-- ---------------------------------------------------------------------------

create or replace function public.errands_guard_suspended_customer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.profiles as p
    where p.id = new.customer_id and p.customer_status = 'suspended'
  ) then
    if (select auth.uid()) = new.customer_id then
      raise exception 'Your account is on hold. Contact Norte support.';
    end if;
    raise exception 'This job is no longer available.';
  end if;
  return new;
end;
$$;

comment on function public.errands_guard_suspended_customer() is
  'F1.11: refuses picking or confirming a rider on a suspended customer''s order (20260118090000).';

revoke all on function public.errands_guard_suspended_customer() from public, anon, authenticated, service_role;

drop trigger if exists errands_guard_suspended_customer on public.errands;
create trigger errands_guard_suspended_customer
  before update of status on public.errands
  for each row
  when (old.status in ('awaiting_rider', 'awaiting_confirm') and new.status in ('awaiting_confirm', 'confirmed'))
  execute function public.errands_guard_suspended_customer();

-- ---------------------------------------------------------------------------
-- 2. Suspending cancels the orders still waiting for a rider
-- ---------------------------------------------------------------------------

create or replace function public.admin_set_customer_status(
  p_admin_id uuid,
  p_customer_id uuid,
  p_status text,
  p_reason text
)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_from text;
  v_row public.profiles;
  v_errand_id uuid;
begin
  if not exists (
    select 1 from public.profiles as p where p.id = p_admin_id and p.role = 'admin'
  ) then
    raise exception 'admin required' using errcode = '42501';
  end if;

  if p_admin_id = p_customer_id then
    raise exception 'You cannot change your own customer account.' using errcode = '42501';
  end if;

  if p_status is null or p_status not in ('active', 'suspended') then
    raise exception 'Unknown customer status: %', p_status;
  end if;

  if p_status = 'suspended' and coalesce(char_length(v_reason), 0) < 10 then
    raise exception 'Give a reason of at least 10 characters.';
  end if;

  if char_length(v_reason) > 500 then
    raise exception 'Keep the reason under 500 characters.';
  end if;

  select p.customer_status into v_from
  from public.profiles as p
  where p.id = p_customer_id
  for no key update;

  if not found then
    raise exception 'Customer not found';
  end if;

  if v_from = p_status then
    raise exception 'This customer is already %. Reload the page.', p_status;
  end if;

  update public.profiles
  set customer_status = p_status, updated_at = now()
  where id = p_customer_id
  returning * into v_row;

  insert into public.customer_status_events (customer_id, from_status, to_status, reason, admin_id)
  values (p_customer_id, v_from, p_status, v_reason, p_admin_id);

  -- Orders still waiting for a rider go too. FOR UPDATE re-checks the status after a wait, so an order a rider
  -- accepted meanwhile is skipped and carries on. The note is the customer's cancel reason ("Cancelled by Norte: …",
  -- apps/mobile/src/lib/cancel-reason.ts), so it never carries the admin's reason, which stays in customer_status_events.
  if p_status = 'suspended' then
    for v_errand_id in
      select e.id
      from public.errands as e
      where e.customer_id = p_customer_id and e.status in ('awaiting_rider', 'awaiting_confirm')
      order by e.id
      for update
    loop
      perform public.admin_cancel_errand(p_admin_id, v_errand_id, 'your account is on hold. Contact Norte support.');
    end loop;
  end if;

  return v_row;
end;
$$;

comment on function public.admin_set_customer_status(uuid, uuid, text, text) is
  'F1.11: ops suspend or reinstate a customer; suspending cancels their orders still waiting for a rider (20260118090000).';

revoke all on function public.admin_set_customer_status(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.admin_set_customer_status(uuid, uuid, text, text) to service_role;
