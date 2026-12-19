-- F7.4 — a real way to reach Norte (pilot-safety plan PR 4, 2026-12-19).
--
-- The app tells people to "contact Norte" (a job past pickup, a suspended rider, a customer on hold, top-ups) with no
-- way to do it. Ops now sets a support phone and/or Facebook link in admin Settings, and the app shows them as buttons.
--
-- support_contact() is the first function anon may call: "my code didn't arrive" happens before sign-in. It returns
-- these two values only; anon still can't read payment_settings itself.

set local lock_timeout = '5s';

alter table public.payment_settings
  add column if not exists support_phone text
    constraint payment_settings_support_phone_format check (support_phone is null or support_phone ~ '^09[0-9]{9}$'),
  add column if not exists support_facebook_url text
    constraint payment_settings_support_facebook_url_format check (
      support_facebook_url is null
      or (
        char_length(support_facebook_url) <= 200
        and support_facebook_url ~ '^https://(www\.facebook\.com|facebook\.com|m\.me)/[!-~]+$'
      )
    );

comment on column public.payment_settings.support_phone is
  'F7.4: Norte support phone (09XXXXXXXXX), shown as a Call button in the app; null = no button.';
comment on column public.payment_settings.support_facebook_url is
  'F7.4: Norte''s Facebook page or Messenger link (https://www.facebook.com/…, https://facebook.com/… or https://m.me/…); null = no button.';

-- Ops sets both values each time; a blank value clears it.
create or replace function public.admin_set_support_contact(
  p_admin_id uuid,
  p_phone text,
  p_facebook_url text
)
returns public.payment_settings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '[\s-]', '', 'g'), '');
  v_url text := nullif(btrim(coalesce(p_facebook_url, '')), '');
  v_row public.payment_settings;
begin
  perform public.assert_admin_actor(p_admin_id);

  if v_phone is not null and v_phone !~ '^09[0-9]{9}$' then
    raise exception 'Enter the support phone as 11 digits starting with 09.' using errcode = '22023';
  end if;
  if v_url is not null and (
    char_length(v_url) > 200
    or v_url !~ '^https://(www\.facebook\.com|facebook\.com|m\.me)/[!-~]+$'
  ) then
    raise exception 'Enter a Facebook link starting with https://www.facebook.com/, https://facebook.com/ or https://m.me/.'
      using errcode = '22023';
  end if;

  update public.payment_settings
  set support_phone = v_phone,
      support_facebook_url = v_url,
      updated_by = p_admin_id,
      updated_at = now()
  where id
  returning * into v_row;

  return v_row;
end;
$$;

comment on function public.admin_set_support_contact(uuid, text, text) is
  'F7.4: ops sets the support phone and Facebook link (blank clears). service_role only; the admin app passes the signed-in admin.';

revoke all on function public.admin_set_support_contact(uuid, text, text) from public, anon, authenticated;
grant execute on function public.admin_set_support_contact(uuid, text, text) to service_role;

-- The two support values, for anyone (signed in or not). Anon can run this: never return another payment_settings
-- column from it (support_contact.test.sql pins the result shape and the permission matrix pins the grants).
create or replace function public.support_contact()
returns table (phone text, facebook_url text)
language sql
stable
security definer
set search_path = ''
as $$
  select s.support_phone, s.support_facebook_url from public.payment_settings as s where s.id;
$$;

comment on function public.support_contact() is
  'F7.4: Norte''s support phone and Facebook link, readable before sign-in (anon). Returns these two values only.';

revoke all on function public.support_contact() from public;
grant execute on function public.support_contact() to anon, authenticated, service_role;
