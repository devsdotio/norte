-- F6.1 / F5.3 — refresh location while online (customer picker uses last_location)

create or replace function public.rider_update_location(
  p_lng double precision,
  p_lat double precision
)
returns public.rider_presence
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
  v_row public.rider_presence;
begin
  if v_rider_id is null then
    raise exception 'not authenticated';
  end if;

  if p_lng is null or p_lat is null then
    raise exception 'lng and lat required';
  end if;

  update public.rider_presence
  set
    last_location = extensions.ST_SetSRID(extensions.ST_MakePoint(p_lng, p_lat), 4326)::extensions.geography,
    last_location_at = now(),
    updated_at = now()
  where rider_id = v_rider_id
    and online = true;

  if not found then
    raise exception 'go online before updating location';
  end if;

  select * into v_row from public.rider_presence where rider_id = v_rider_id;
  return v_row;
end;
$$;

grant execute on function public.rider_update_location(double precision, double precision) to authenticated;