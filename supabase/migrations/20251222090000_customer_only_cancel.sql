-- F5.2 / F7.4 — riders can't cancel a job (decided 2026-12-16).
--
-- cancel_active_errand let the errand's rider cancel at any stage, even with the customer's goods or parcel in hand,
-- and nothing counted it against them (a Padeliver parcel in hand didn't even open a case). The rider app never offers
-- it; anyone signed in as the rider could still call it.
--
-- Now:
--   - before buying or picking up, the rider gives the job back (rider_release_errand): the customer picks someone else;
--   - after that, the rider contacts Norte and ops cancels (admin_cancel_errand), which opens the same "to settle" case;
--   - cancel_active_errand is the customer's, while the rider has only accepted (unchanged rule for the customer).
-- Body from 20251204150000_cancel_goods_cases.sql, with the rider refused.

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

  -- (A customer can't pick themselves, customer_select_rider; if it ever happened they are treated as the customer.)
  if v_row.rider_id = v_actor and v_row.customer_id <> v_actor then
    raise exception 'You can''t cancel a job. Before you buy or pick up, give it back. After that, contact Norte.'
      using errcode = '42501';
  end if;

  if v_row.status not in ('confirmed', 'purchasing', 'picking_up', 'in_transit') then
    raise exception 'cannot cancel errand in current status';
  end if;

  -- The rider may have spent their own cash on the goods by now.
  if v_row.status <> 'confirmed' then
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

comment on function public.cancel_active_errand(uuid) is
  'The customer cancels an errand their rider has accepted but not started. Riders give jobs back '
  '(rider_release_errand) or ask ops, who cancel with admin_cancel_errand.';

-- Unchanged grants, restated (20251204150000).
revoke all on function public.cancel_active_errand(uuid) from public, anon;
grant execute on function public.cancel_active_errand(uuid) to authenticated;
