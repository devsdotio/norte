-- F5.6 / C6 — a customer can cancel only before the rider starts.
--
-- `cancel_active_errand` let the customer cancel in any active status,
-- including after the rider had bought the goods with their own cash
-- (`rider_fronts_cod`) or was on the way. Now:
--   - customer: only while `confirmed` (rider accepted, nothing bought yet);
--     `awaiting_rider` / `awaiting_confirm` go through `customer_cancel_errand`.
--   - rider: unchanged (any active status), so a rider can still drop a job.
--   - ops has no cancel yet (F7.4): a rider who goes silent mid-errand needs
--     the SQL editor until it ships.
-- Mirrors customerCancelPath() in @norte/shared.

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

  perform public.release_errand_float(p_errand_id);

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
