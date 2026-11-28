-- Allow role changes from SQL editor / service role; still block client self-promotion.

create or replace function public.profiles_prevent_self_role_change()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.role is distinct from old.role then
    if (select auth.role()) = 'service_role' then
      return new;
    end if;
    if (select auth.uid()) is null then
      return new;
    end if;
    raise exception 'profile role cannot be changed by client'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

-- Ops: promote admin / driver from dashboard SQL or service role (not from mobile anon client).
create or replace function public.set_profile_role(p_profile_id uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_role not in ('customer', 'driver', 'merchant', 'admin') then
    raise exception 'invalid profile role: %', p_role using errcode = '22023';
  end if;

  if coalesce(auth.role(), '') <> 'service_role'
     and current_user not in ('postgres', 'supabase_admin') then
    raise exception 'set_profile_role requires service role or postgres'
      using errcode = '42501';
  end if;

  update public.profiles as p
  set role = p_role
  where p.id = p_profile_id;

  if not found then
    raise exception 'profile not found' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.set_profile_role(uuid, text) from public;
grant execute on function public.set_profile_role(uuid, text) to service_role;