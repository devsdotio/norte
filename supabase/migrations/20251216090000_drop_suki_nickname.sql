-- F9.5 — drop the suki nickname (developer, 2026-12-14): suki riders show only their verified short name.
-- Removes set_suki_nickname, the nickname column and the nickname from my_sukis (its return type changes, so it is
-- dropped and recreated with the same body and grants as 20251215090000 otherwise).

set local lock_timeout = '5s';

drop function if exists public.set_suki_nickname(uuid, text);

drop function if exists public.my_sukis();

alter table public.customer_sukis drop column if exists nickname;

comment on table public.customer_sukis is
  'F9.5 / ADR-045: riders a customer saved as suki to book directly. Written only by set_suki().';

create function public.my_sukis()
returns table (
  rider_id uuid,
  short_name text,
  vehicle_tier smallint,
  errands_together integer,
  availability text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    s.rider_id,
    public.rider_short_name(s.rider_id),
    rp.vehicle_tier,
    public.suki_errands_together(s.customer_id, s.rider_id),
    coalesce(public.rider_availability_word(s.rider_id), 'offline'),
    s.created_at
  from public.customer_sukis as s
  inner join public.rider_profiles as rp on rp.profile_id = s.rider_id
  where s.customer_id = auth.uid()
  order by s.created_at
  limit 10;
$$;

revoke all on function public.my_sukis() from public, anon, authenticated, service_role;
grant execute on function public.my_sukis() to authenticated, service_role;
