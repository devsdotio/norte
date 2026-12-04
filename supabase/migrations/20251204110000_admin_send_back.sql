-- F1.10 — ops can send a pending application back for changes.
--
-- Before this, a `pending` rider could only be approved or rejected. A rider
-- who submitted before a required photo existed (the unit photo,
-- 20251203100000) could be neither approved (photo missing) nor returned, so
-- the application was stuck. Now ops can move `pending` → `resubmit` with a
-- reason (≥ 10 characters) the rider sees; the rider edits, adds what is
-- missing and submits again.
--
-- Like approve and reject, the decision is pinned to the submission on screen
-- (`p_submitted_at`), and it clears `kyc_submitted_at`, so a decision from a
-- screen opened before the send back fails instead of overriding it.
-- Identity and plate claims stay: the application is the same person and
-- unit, as when a single document is rejected. If the send back was to fix a
-- mistyped ID number, ops releases the old claim after the rider resubmits.
-- Mirrors KycEventType.SentBack in @norte/shared.

-- ---------------------------------------------------------------------------
-- 1. History event
-- ---------------------------------------------------------------------------
alter table public.rider_kyc_events
  drop constraint rider_kyc_events_event_check;

alter table public.rider_kyc_events
  add constraint rider_kyc_events_event_check
  check (event in (
    'submitted', 'document_approved', 'document_rejected', 'approved', 'rejected',
    'reopened', 'suspended', 'reinstated', 'claims_released', 'sent_back'
  ));

-- ---------------------------------------------------------------------------
-- 2. admin_set_rider_status: pending → resubmit
-- ---------------------------------------------------------------------------
-- Allowed changes (from 20251202090000, plus the send back):
--   approved   ← pending / resubmit (complete) or suspended (complete)
--   resubmit   ← suspended               (reason; way back for an incomplete rider)
--   rejected   ← pending / resubmit        (reason; rider may resubmit)
--   pending    ← rejected                  (undo a mistaken reject)
--   suspended  ← any                       (reason; rider is blocked)
--   resubmit   ← pending                   (reason; "send back", F1.10)
create or replace function public.admin_set_rider_status(
  p_admin_id uuid,
  p_rider_id uuid,
  p_status text,
  p_note text default null,
  p_submitted_at timestamptz default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_from text;
  v_submitted_at timestamptz;
  v_event text;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_errand record;
begin
  perform public.assert_admin_profile(p_admin_id, p_rider_id);

  select rp.kyc_status, rp.kyc_submitted_at into v_from, v_submitted_at
  from public.rider_profiles as rp
  where rp.profile_id = p_rider_id
  for update;

  if not found then
    raise exception 'Rider not found';
  end if;

  v_event := case
    when p_status = 'approved' and v_from in ('pending', 'resubmit') then 'approved'
    when p_status in ('approved', 'resubmit') and v_from = 'suspended' then 'reinstated'
    when p_status = 'rejected' and v_from in ('pending', 'resubmit') then 'rejected'
    when p_status = 'pending' and v_from = 'rejected' then 'reopened'
    when p_status = 'suspended' and v_from <> 'suspended' then 'suspended'
    when p_status = 'resubmit' and v_from = 'pending' then 'sent_back'
  end;

  if v_event is null then
    raise exception 'Cannot change a rider from % to %. Reload the page.', v_from, p_status;
  end if;

  if v_event in ('approved', 'rejected', 'reopened', 'sent_back')
     and v_submitted_at is distinct from p_submitted_at then
    raise exception 'This application changed since you opened it. Reload the queue.';
  end if;

  if p_status in ('rejected', 'suspended', 'resubmit') and coalesce(length(v_note), 0) < 10 then
    raise exception 'Give the rider a reason of at least 10 characters.';
  end if;

  if p_status = 'approved' then
    perform public.rider_assert_kyc_complete(p_rider_id, true);
  end if;
  -- Reopening puts the unit back in play, so it needs its plate claim again.
  if p_status in ('approved', 'pending') then
    perform public.rider_take_claims(p_rider_id);
    perform public.rider_sync_display_name(p_rider_id);
  end if;

  -- A rejected unit may be registered by its real owner; the person may not
  -- re-register under another number, so identity claims stay.
  if p_status = 'rejected' then
    delete from public.rider_unique_claims
    where rider_id = p_rider_id and kind = 'plate';
  end if;

  -- A pick the rider can no longer accept goes straight back to the customer.
  -- Confirmed errands stay: the rider may be holding the customer's goods, so
  -- they finish and settle it (ADR-022).
  if p_status = 'suspended' then
    for v_errand in
      select e.id from public.errands as e
      where e.rider_id = p_rider_id and e.status = 'awaiting_confirm'
      for update
    loop
      update public.errands
      set status = 'awaiting_rider', rider_id = null, confirm_expires_at = null,
          updated_at = now()
      where id = v_errand.id;
      perform public.log_errand_status_event(
        v_errand.id, 'awaiting_confirm', 'awaiting_rider', p_admin_id);
    end loop;
  end if;

  update public.rider_profiles
  set
    kyc_status = p_status,
    kyc_status_note = case
      when p_status in ('rejected', 'suspended', 'resubmit') then v_note
    end,
    -- A sent-back application is no longer awaiting review: clearing the pin
    -- makes any approve, reject or document review from a screen opened
    -- before the send back fail. Resubmitting sets a new one.
    kyc_submitted_at = case
      when v_event = 'sent_back' then null
      else kyc_submitted_at
    end,
    updated_at = now()
  where profile_id = p_rider_id;

  perform public.log_rider_kyc_event(p_rider_id, p_admin_id, v_event, null, v_note);
end;
$$;

revoke all on function public.admin_set_rider_status(uuid, uuid, text, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.admin_set_rider_status(uuid, uuid, text, text, timestamptz)
  to service_role;
