-- F5.3 — the customer follows their own rider on the errand map
--
-- The customer's errand screen polls this every 15 s while it is open (the rider sends a fix at most every 15 s
-- while moving, `shouldPushFix` in @norte/shared). Polling, not Realtime: docs/SCALABILITY.md.
--
-- customer_rider_position(p_errand_id) returns the assigned rider's last position (lng, lat) and how old it is
-- (age_seconds), from rider_presence.last_location. One row only when all of these hold, otherwise no row:
--   - the caller is the errand's customer;
--   - a rider is assigned;
--   - the rider is on the way to the store / pickup or to the drop-off:
--       pabili:    confirmed (heading to the store), purchasing (at the store), in_transit
--       padeliver: picking_up (heading to the pickup), in_transit
--     (a confirmed Padeliver hasn't left yet: the rider taps "Head to pickup"; mirrored as
--     RIDER_TRACKING_STATUSES in packages/shared/src/domain/rider-tracking.ts);
--   - the fix is from the last 10 minutes;
--   - in the first step of the trip (Pabili confirmed, Padeliver picking_up) the fix was taken after the errand got
--     there (errands.status_changed_at), so where the rider was before the job (their home, say) never comes back.
--     The next fix comes as soon as they move (or with the ~60 s heartbeat, LOCATION_PUSH_RULES), and the pin appears.
-- No rider id, name or anything else comes back, and "not yours", "no such errand", "not on the way" and
-- "no recent fix" all look the same (no row), so the RPC can't be used to probe errands or riders.
-- Read only; no trust or money state changes (ADR-016).
-- Hot path (4 calls a minute per customer with an errand under way): an errands primary-key lookup and a
-- rider_presence primary-key lookup, no new index needed.
--
-- Grants: supabase/tests/permission_matrix.test.sql. Tests: supabase/tests/customer_rider_position.test.sql.

set local lock_timeout = '5s';

create or replace function public.customer_rider_position(p_errand_id uuid)
returns table (
  lng double precision,
  lat double precision,
  age_seconds integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  return query
  select
    extensions.ST_X(pr.last_location::extensions.geometry),
    extensions.ST_Y(pr.last_location::extensions.geometry),
    greatest(0, floor(extract(epoch from (now() - pr.last_location_at))))::integer
  from public.errands as e
  inner join public.rider_presence as pr on pr.rider_id = e.rider_id
  where e.id = p_errand_id
    and e.customer_id = v_uid
    and e.rider_id is not null
    and (
      (e.kind = 'pabili' and e.status in ('confirmed', 'purchasing', 'in_transit'))
      or (e.kind = 'padeliver' and e.status in ('picking_up', 'in_transit'))
    )
    and pr.last_location is not null
    and pr.last_location_at is not null
    and pr.last_location_at > now() - interval '10 minutes'
    and (e.status not in ('confirmed', 'picking_up') or pr.last_location_at >= e.status_changed_at);
end;
$$;

revoke all on function public.customer_rider_position(uuid) from public, anon;
grant execute on function public.customer_rider_position(uuid) to authenticated;
