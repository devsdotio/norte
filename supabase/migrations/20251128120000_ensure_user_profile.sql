-- F1.2 — backfill missing profiles + idempotent ensure for phone OTP signups

create or replace function public.ensure_user_profile()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_phone text;
  v_name text;
begin
  if v_uid is null then
    raise exception 'not authenticated'
      using errcode = '42501';
  end if;

  if exists (select 1 from public.profiles as p where p.id = v_uid) then
    return;
  end if;

  select u.phone, coalesce(u.raw_user_meta_data ->> 'display_name', '')
  into v_phone, v_name
  from auth.users as u
  where u.id = v_uid;

  if not found then
    raise exception 'auth user not found'
      using errcode = 'P0001';
  end if;

  insert into public.profiles (id, phone, display_name)
  values (v_uid, v_phone, v_name);
end;
$$;

revoke all on function public.ensure_user_profile() from public;
grant execute on function public.ensure_user_profile() to authenticated;

-- One-time backfill for accounts created before trigger or manual auth users
insert into public.profiles (id, phone, display_name)
select
  u.id,
  u.phone,
  coalesce(u.raw_user_meta_data ->> 'display_name', '')
from auth.users as u
where not exists (
  select 1 from public.profiles as p where p.id = u.id
);