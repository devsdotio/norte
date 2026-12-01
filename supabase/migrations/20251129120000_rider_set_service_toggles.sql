-- F5.1 — service toggles via RPC (ADR-016)
--
-- 20251129100000_rls_privilege_hardening revoked client UPDATE on
-- rider_profiles, which is where pabili_enabled / padeliver_enabled live.
-- Riders are matched by these flags (match_riders_nearby, customer_select_rider),
-- so they need a validated way to flip them: this RPC.
--
-- Scope: the toggles only. kyc_status and vehicle_tier stay ops-managed
-- (trigger-guarded in 20251129100000). Turning a service off does not take the
-- rider offline — rider_presence.online is independent (rider_set_online).

create or replace function public.rider_set_service_toggles(
  p_pabili_enabled boolean,
  p_padeliver_enabled boolean
)
returns public.rider_profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
  v_row public.rider_profiles;
begin
  if v_rider_id is null then
    raise exception 'not authenticated';
  end if;

  if p_pabili_enabled is null or p_padeliver_enabled is null then
    raise exception 'both toggles required';
  end if;

  if not exists (
    select 1 from public.rider_profiles as rp where rp.profile_id = v_rider_id
  ) then
    raise exception 'rider profile required';
  end if;

  update public.rider_profiles
  set
    pabili_enabled = p_pabili_enabled,
    padeliver_enabled = p_padeliver_enabled,
    updated_at = now()
  where profile_id = v_rider_id;

  select * into v_row from public.rider_profiles where profile_id = v_rider_id;
  return v_row;
end;
$$;

revoke all on function public.rider_set_service_toggles(boolean, boolean) from public;
grant execute on function public.rider_set_service_toggles(boolean, boolean) to authenticated;
