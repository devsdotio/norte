-- Fix: profiles_update_own WITH CHECK subqueried profiles → infinite recursion (42P17).
-- Role immutability for clients moves to a BEFORE UPDATE trigger; RLS stays simple.

create or replace function public.profiles_prevent_self_role_change()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.role is distinct from old.role then
    raise exception 'profile role cannot be changed by client'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_prevent_self_role_change on public.profiles;

create trigger profiles_prevent_self_role_change
  before update on public.profiles
  for each row
  execute function public.profiles_prevent_self_role_change();

drop policy if exists profiles_update_own on public.profiles;

create policy profiles_update_own
  on public.profiles
  for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);