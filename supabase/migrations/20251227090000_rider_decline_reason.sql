-- F2.3 — a rider says why they decline a pick.
--
--   rider_decline_errand(p_errand_id, p_reason)   as the one-argument version (20251127160000_errands_core.sql):
--       the errand's rider declines while it awaits their confirmation and it goes back to the customer to re-pick
--       (PHASE1_LOCKED: decline → customer re-picks). Adds a required reason, typed or picked from the app's
--       suggestions, trimmed, 1–200 characters.
--   errand_rider_declines   who declined which errand and why. Written only by rider_decline_errand(uuid, text).
--       Ops-only for the customer: not in errand_status_events.note, which the errand's customer can read
--       (errand_events_select_participant). The rider sees their own declines; web-admin reads with service_role.
--
-- The one-argument version stays for app builds that don't send a reason yet; it records no note.

set local lock_timeout = '5s';

create table public.errand_rider_declines (
  id uuid primary key default gen_random_uuid(),
  errand_id uuid not null references public.errands (id) on delete cascade,
  rider_id uuid not null references public.rider_profiles (profile_id) on delete cascade,
  reason text not null check (char_length(reason) between 1 and 200 and reason = btrim(reason)),
  created_at timestamptz not null default now()
);

comment on table public.errand_rider_declines is
  'F2.3: why a rider declined a pick. Written only by rider_decline_errand(uuid, text); never shown to the customer.';

-- Ops looks declines up by rider (who declines a lot, and why).
create index errand_rider_declines_rider_idx on public.errand_rider_declines (rider_id, created_at desc);
create index errand_rider_declines_errand_idx on public.errand_rider_declines (errand_id);

alter table public.errand_rider_declines enable row level security;

create policy errand_rider_declines_select_own on public.errand_rider_declines
  for select to authenticated
  using (rider_id = (select auth.uid()));

revoke all on table public.errand_rider_declines from public, anon, authenticated;
grant select on table public.errand_rider_declines to authenticated;
revoke insert, update, delete, truncate on table public.errand_rider_declines from service_role;
grant select on table public.errand_rider_declines to service_role;

create or replace function public.rider_decline_errand(p_errand_id uuid, p_reason text)
returns public.errands
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
  v_reason text := btrim(coalesce(p_reason, ''));
  v_row public.errands;
  v_from text;
begin
  if v_rider_id is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if char_length(v_reason) = 0 then
    raise exception 'Say why you are declining.' using errcode = '22023';
  end if;
  if char_length(v_reason) > 200 then
    raise exception 'Keep the reason under 200 characters.' using errcode = '22023';
  end if;

  select * into v_row
  from public.errands
  where id = p_errand_id and rider_id = v_rider_id
  for update;
  if not found then
    raise exception 'errand not found' using errcode = 'P0002';
  end if;

  if v_row.status != 'awaiting_confirm' then
    raise exception 'errand not awaiting confirm' using errcode = '22023';
  end if;

  v_from := v_row.status;

  update public.errands
  set
    status = 'awaiting_rider',
    rider_id = null,
    confirm_expires_at = null,
    updated_at = now()
  where id = p_errand_id
  returning * into v_row;

  -- The event stays note-free: the customer can read their errand's events. The reason goes to the ops-only table.
  perform public.log_errand_status_event(p_errand_id, v_from, 'awaiting_rider', v_rider_id);
  insert into public.errand_rider_declines (errand_id, rider_id, reason)
  values (p_errand_id, v_rider_id, v_reason);

  return v_row;
end;
$$;

revoke all on function public.rider_decline_errand(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.rider_decline_errand(uuid, text) to authenticated, service_role;
