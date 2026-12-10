-- F7.4 — ops can cancel an open errand (admin "Cancel errand").
--
-- Since 20251204130000 a customer can't cancel once the rider starts, so a
-- rider who goes silent mid-errand left nobody able to end it but the SQL
-- editor. `admin_cancel_errand` covers every open status:
--   - awaiting_rider / awaiting_confirm: the pick is cleared (as a customer cancel);
--   - confirmed / purchasing / picking_up / in_transit: the rider's reserved
--     float is released (as a rider drop).
-- The reason is required and kept on the status event (`note`), so the audit
-- trail says who cancelled and why. Participants can already read their
-- errand's events (errand_events_select_participant), so the note is
-- written for the customer and rider to see.
--
-- Money left to reconcile by hand: cancelled in purchasing / picking_up /
-- in_transit on `rider_fronts_cod`, the rider may already have spent their own
-- cash on the goods. Nothing settles that here (no settlement row; a receipt
-- stays on the cancelled errand), and their released float assumes they still
-- hold the cash they declared. Ops settles with the rider and has them
-- re-declare cash (docs/PAYMENTS.md → Known limits). Same as a rider drop.
--
-- Called only by web-admin with the service role after its own admin check
-- (pattern of admin_set_rider_status); the function checks the admin again.

alter table public.errand_status_events
  add column if not exists note text;

alter table public.errand_status_events
  drop constraint if exists errand_status_events_note_length;
alter table public.errand_status_events
  add constraint errand_status_events_note_length
  check (note is null or char_length(note) between 1 and 500);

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
  perform public.release_errand_float(p_errand_id);

  update public.errands
  set
    status = 'cancelled',
    -- A pick that was never accepted is cleared, as customer_cancel_errand does;
    -- an accepted job keeps its rider for the record, as cancel_active_errand does.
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
