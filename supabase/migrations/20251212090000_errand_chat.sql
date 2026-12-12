-- F5.5 — in-errand chat (ADR-038).
--
--   errand_messages          one thread per errand, between its customer and its rider. Open from the rider's accept
--                            until delivered or cancelled, then read-only. Text and/or a camera photo
--                            (private bucket errand-chat, path {errand_uuid}/{file}).
--   errand_message_reports   the person who got a message reports it; ops reviews it in web-admin.
--   errand_threads           the Messages tab in one call: last message, unread count, open or closed.
--
-- Writes only through the RPCs below (ADR-016). A message also queues a push (kind 'message', either side); the text
-- of the message is never in the push. Published to Realtime: RLS lets only the two people receive a row.

-- Takes short locks on errands, push_outbox and storage.objects: give up rather than make the app wait.
set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

create table public.errand_messages (
  id bigint generated always as identity primary key,
  errand_id uuid not null references public.errands (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete restrict,
  -- The other person. Kept on the row so RLS, unread counts and the Realtime filter need no join.
  recipient_id uuid not null references public.profiles (id) on delete restrict,
  -- Made by the app for each message: sending it again (the reply was lost) returns the first row.
  client_id uuid not null,
  body text check (body is null or char_length(body) between 1 and 1000),
  photo_path text check (photo_path is null
    or photo_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  constraint errand_messages_has_content check (body is not null or photo_path is not null),
  constraint errand_messages_two_people check (sender_id <> recipient_id),
  constraint errand_messages_client_id_once unique (sender_id, client_id)
);

-- A thread, newest first (pages of 30).
create index errand_messages_thread_idx on public.errand_messages (errand_id, id desc);
-- Unread counts and marking a thread read.
create index errand_messages_unread_idx on public.errand_messages (recipient_id, errand_id) where read_at is null;
-- The per-sender rate limit.
create index errand_messages_sender_idx on public.errand_messages (sender_id, created_at desc);
-- Opening a photo: the storage policy below finds its message.
create index errand_messages_photo_idx on public.errand_messages (photo_path) where photo_path is not null;
-- The rider's thread list (errand_threads): the older rider indexes leave out finished errands.
create index errands_rider_created_idx on public.errands (rider_id, created_at desc) where rider_id is not null;

alter table public.errand_messages enable row level security;

create policy errand_messages_select_participant
  on public.errand_messages
  for select
  to authenticated
  using (sender_id = (select auth.uid()) or recipient_id = (select auth.uid()));

revoke all on table public.errand_messages from public, anon, authenticated;
grant select on table public.errand_messages to authenticated;
revoke insert, update, delete, truncate on table public.errand_messages from service_role;
grant select on table public.errand_messages to service_role;

create table public.errand_message_reports (
  id uuid primary key default gen_random_uuid(),
  message_id bigint not null references public.errand_messages (id) on delete cascade,
  errand_id uuid not null references public.errands (id) on delete cascade,
  reporter_id uuid not null references public.profiles (id) on delete restrict,
  reported_id uuid not null references public.profiles (id) on delete restrict,
  reason text not null check (reason in ('harassment', 'scam', 'inappropriate', 'other')),
  note text check (note is null or char_length(note) <= 300),
  status text not null default 'open' check (status in ('open', 'reviewed')),
  review_note text check (review_note is null or char_length(review_note) <= 500),
  reviewed_by uuid references public.profiles (id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  -- Only the recipient can report, so once per message.
  constraint errand_message_reports_once unique (message_id),
  constraint errand_message_reports_review_complete
    check ((status = 'open') = (reviewed_at is null) and (status = 'open') = (reviewed_by is null))
);

create index errand_message_reports_open_idx on public.errand_message_reports (created_at) where status = 'open';
create index errand_message_reports_errand_idx on public.errand_message_reports (errand_id);

alter table public.errand_message_reports enable row level security;

-- The reporter sees that they reported it, not what ops wrote. The reported person sees nothing.
create policy errand_message_reports_select_reporter
  on public.errand_message_reports
  for select
  to authenticated
  using (reporter_id = (select auth.uid()));

revoke all on table public.errand_message_reports from public, anon, authenticated;
grant select (id, message_id, errand_id, reporter_id, reason, status, created_at)
  on table public.errand_message_reports to authenticated;
revoke insert, update, delete, truncate on table public.errand_message_reports from service_role;
grant select on table public.errand_message_reports to service_role;

-- ---------------------------------------------------------------------------
-- 2. Photos: private bucket errand-chat
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('errand-chat', 'errand-chat', false, 10485760, array['image/jpeg', 'image/jpg', 'image/png', 'image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- The customer or rider of the errand, while its chat is open. No update or delete: a sent photo stays for ops.
create policy errand_chat_storage_insert_participant
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'errand-chat'
    and exists (
      select 1 from public.errands as e
      where e.id::text = (storage.foldername (name))[1]
        and (e.customer_id = (select auth.uid()) or e.rider_id = (select auth.uid()))
        and e.status in ('confirmed', 'purchasing', 'picking_up', 'in_transit', 'disputed')
    )
  );

-- Opened through the message it was sent in, or by the person who uploaded it.
create policy errand_chat_storage_select_participant
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'errand-chat'
    and (
      owner_id = (select auth.uid())::text
      or exists (
        select 1 from public.errand_messages as m
        where m.errand_id::text = (storage.foldername (name))[1]
          and m.photo_path = storage.objects.name
          and (m.sender_id = (select auth.uid()) or m.recipient_id = (select auth.uid()))
      )
    )
  );

-- ---------------------------------------------------------------------------
-- 3. Push: one more kind
-- ---------------------------------------------------------------------------

-- Must match packages/shared/src/domain/push.ts (checked by supabase/functions/send-push tests).
alter table public.push_outbox drop constraint push_outbox_kind_check;
alter table public.push_outbox add constraint push_outbox_kind_check check (kind in (
  'job_picked', 'job_cancelled', 'topup_approved', 'topup_rejected',
  'kyc_approved', 'kyc_resubmit', 'kyc_rejected',
  'rider_accepted', 'rider_unavailable', 'shopping', 'picking_up', 'on_the_way', 'delivered', 'errand_cancelled',
  'message'
));

-- ---------------------------------------------------------------------------
-- 4. RPCs
-- ---------------------------------------------------------------------------

-- When people can write (the storage policy above repeats the list: clients can't call this helper).
create or replace function public.errand_chat_is_open(p_status text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_status in ('confirmed', 'purchasing', 'picking_up', 'in_transit', 'disputed');
$$;

create or replace function public.send_errand_message(
  p_errand_id uuid,
  p_client_id uuid,
  p_body text default null,
  p_photo_path text default null
)
returns public.errand_messages
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_errand public.errands;
  v_message public.errand_messages;
  v_body text := nullif(btrim(coalesce(p_body, ''), E' \t\r\n'), '');
  v_recipient uuid;
  v_side text;
  v_mime text;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_client_id is null then
    raise exception 'client_id required' using errcode = '22023';
  end if;

  -- One send at a time per person, so a retry can't slip past the checks below.
  perform pg_advisory_xact_lock(hashtextextended('errand_message:' || v_uid::text, 0));

  select * into v_message from public.errand_messages as m
  where m.sender_id = v_uid and m.client_id = p_client_id;
  if found then
    if v_message.errand_id is distinct from p_errand_id then
      raise exception 'client_id already used' using errcode = '22023';
    end if;
    return v_message;
  end if;

  -- Locked so the errand can't be delivered or cancelled halfway through the send.
  select * into v_errand from public.errands as e
  where e.id = p_errand_id and (e.customer_id = v_uid or e.rider_id = v_uid)
  for share;
  if not found then
    raise exception 'errand not found';
  end if;

  if not public.errand_chat_is_open(v_errand.status) or v_errand.rider_id is null then
    if v_errand.status in ('delivered', 'cancelled') then
      raise exception 'This errand has ended, so the chat is closed.';
    end if;
    raise exception 'You can message each other once the rider accepts.';
  end if;

  if v_body is null and p_photo_path is null then
    raise exception 'Write a message or take a photo first.' using errcode = '22023';
  end if;
  if char_length(v_body) > 1000 then
    raise exception 'Keep the message under 1,000 characters.' using errcode = '22023';
  end if;

  if p_photo_path is not null then
    if split_part(p_photo_path, '/', 1) <> p_errand_id::text then
      raise exception 'photo path must live under the errand folder' using errcode = '22023';
    end if;
    -- Their own upload, stored as an image (the type Storage recorded, as for drop-off photos).
    select o.metadata ->> 'mimetype' into v_mime
    from storage.objects as o
    where o.bucket_id = 'errand-chat' and o.name = p_photo_path and o.owner_id = v_uid::text;
    if not found then
      raise exception 'The photo didn''t upload. Please take it again.';
    end if;
    if v_mime is not null and v_mime not in ('image/jpeg', 'image/jpg', 'image/png', 'image/webp') then
      raise exception 'That photo type isn''t supported. Please use a JPG or PNG.';
    end if;
  end if;

  if (select count(*) from public.errand_messages as m
      where m.sender_id = v_uid and m.created_at > clock_timestamp() - interval '1 minute') >= 20 then
    raise exception 'You''re sending messages too fast. Wait a minute, then try again.';
  end if;

  if v_errand.customer_id = v_uid then
    v_recipient := v_errand.rider_id;
    v_side := 'rider';
  else
    v_recipient := v_errand.customer_id;
    v_side := 'customer';
  end if;

  -- Several quick lines ring once: no second push within a minute while the thread is still unread.
  if not (
    exists (
      select 1 from public.errand_messages as m
      where m.recipient_id = v_recipient and m.errand_id = p_errand_id and m.read_at is null)
    and exists (
      select 1 from public.push_outbox as o
      where o.recipient_id = v_recipient and o.kind = 'message'
        and o.data ->> 'errandId' = p_errand_id::text
        and o.created_at > clock_timestamp() - interval '1 minute')
  ) then
    perform public.push_enqueue(v_recipient, 'message',
      jsonb_build_object('errandId', p_errand_id, 'errandKind', v_errand.kind, 'side', v_side));
  end if;

  insert into public.errand_messages (errand_id, sender_id, recipient_id, client_id, body, photo_path, created_at)
  values (p_errand_id, v_uid, v_recipient, p_client_id, v_body, p_photo_path, clock_timestamp())
  returning * into v_message;

  return v_message;
end;
$$;

-- Marks what this person has seen of a thread, up to the newest message on their screen. Returns how many.
create or replace function public.mark_errand_messages_read(p_errand_id uuid, p_up_to bigint)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  update public.errand_messages as m
     set read_at = clock_timestamp()
   where m.errand_id = p_errand_id
     and m.recipient_id = auth.uid()
     and m.read_at is null
     and m.id <= p_up_to;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- The Messages tab for one side: errands whose chat is open (even before the first message), then past ones that have
-- messages. One account can be a customer and a rider, so the side is asked for. Looks at the latest 100 errands.
create or replace function public.errand_threads(p_side text)
returns table (
  errand_id uuid,
  errand_kind text,
  errand_status text,
  description text,
  is_open boolean,
  other_name text,
  last_body text,
  last_has_photo boolean,
  last_is_mine boolean,
  last_at timestamptz,
  unread integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_side is null or p_side not in ('customer', 'rider') then
    raise exception 'side must be customer or rider' using errcode = '22023';
  end if;

  return query
  with recent as (
    select e.id, e.kind, e.status, e.description, e.customer_id, e.updated_at,
      public.errand_chat_is_open(e.status) as chat_open
    from (
      -- Two branches, so each side uses its own index.
      (select c.* from public.errands as c
        where p_side = 'customer' and c.customer_id = v_uid and c.rider_id is not null
          and c.status in ('confirmed', 'purchasing', 'picking_up', 'in_transit', 'disputed', 'delivered', 'cancelled')
        order by c.created_at desc limit 100)
      union all
      (select d.* from public.errands as d
        where p_side = 'rider' and d.rider_id = v_uid
          and d.status in ('confirmed', 'purchasing', 'picking_up', 'in_transit', 'disputed', 'delivered', 'cancelled')
        order by d.created_at desc limit 100)
    ) as e
  )
  select r.id, r.kind, r.status, r.description, r.chat_open,
    -- The rider already sees the customer's name on the job (rider_errand_customer). Customers don't get the rider's.
    case when p_side = 'rider' then nullif(btrim(p.display_name), '') end,
    last.body, last.photo_path is not null, last.sender_id = v_uid, last.created_at,
    (select count(*)::integer from public.errand_messages as u
      where u.recipient_id = v_uid and u.errand_id = r.id and u.read_at is null)
  from recent as r
  join public.profiles as p on p.id = r.customer_id
  left join lateral (
    select m.body, m.photo_path, m.sender_id, m.created_at
    from public.errand_messages as m
    where m.errand_id = r.id
    order by m.id desc
    limit 1
  ) as last on true
  where r.chat_open or last.created_at is not null
  order by r.chat_open desc, coalesce(last.created_at, r.updated_at) desc
  limit 50;
end;
$$;

-- The person who got a message tells ops about it. Works after the chat has closed too.
create or replace function public.report_errand_message(p_message_id bigint, p_reason text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_message public.errand_messages;
  v_note text := nullif(btrim(coalesce(p_note, ''), E' \t\r\n'), '');
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  select * into v_message from public.errand_messages as m
  where m.id = p_message_id and m.recipient_id = v_uid;
  if not found then
    raise exception 'message not found';
  end if;
  if p_reason is null or p_reason not in ('harassment', 'scam', 'inappropriate', 'other') then
    raise exception 'Choose what is wrong with the message.' using errcode = '22023';
  end if;
  if char_length(v_note) > 300 then
    raise exception 'Keep the note under 300 characters.' using errcode = '22023';
  end if;

  insert into public.errand_message_reports (message_id, errand_id, reporter_id, reported_id, reason, note)
  values (v_message.id, v_message.errand_id, v_uid, v_message.sender_id, p_reason, v_note)
  on conflict (message_id) do nothing;
  if not found then
    raise exception 'You already reported this message. Norte will look into it.';
  end if;
end;
$$;

-- Ops reads a thread (disputes, reports): the latest 500 messages, oldest first.
create or replace function public.admin_errand_messages(p_admin_id uuid, p_errand_id uuid)
returns table (
  id bigint,
  sender_side text,
  body text,
  photo_path text,
  created_at timestamptz,
  read_at timestamptz,
  report_status text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform public.assert_admin_actor(p_admin_id);
  -- Their own errand is for someone else to look at: it would show them that they were reported.
  if exists (select 1 from public.errands as e where e.id = p_errand_id and p_admin_id in (e.customer_id, e.rider_id)) then
    raise exception 'You cannot review an errand you are part of.' using errcode = '42501';
  end if;
  return query
  select t.id, t.sender_side, t.body, t.photo_path, t.created_at, t.read_at, t.report_status
  from (
    select m.id, case when m.sender_id = e.customer_id then 'customer' else 'rider' end as sender_side,
      m.body, m.photo_path, m.created_at, m.read_at, r.status as report_status
    from public.errand_messages as m
    join public.errands as e on e.id = m.errand_id
    left join public.errand_message_reports as r on r.message_id = m.id
    where m.errand_id = p_errand_id
    order by m.id desc
    limit 500
  ) as t
  order by t.id;
end;
$$;

create or replace function public.admin_review_message_report(
  p_admin_id uuid,
  p_report_id uuid,
  p_note text default null
)
returns public.errand_message_reports
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_report public.errand_message_reports;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  perform public.assert_admin_actor(p_admin_id);
  if char_length(v_note) > 500 then
    raise exception 'Keep the note under 500 characters.' using errcode = '22023';
  end if;

  select * into v_report from public.errand_message_reports as r where r.id = p_report_id for update;
  if not found then
    raise exception 'report not found';
  end if;
  if p_admin_id in (v_report.reporter_id, v_report.reported_id) then
    raise exception 'You cannot review an errand you are part of.' using errcode = '42501';
  end if;
  if v_report.status <> 'open' then
    raise exception 'This report is already reviewed. Refresh the page to see the latest.';
  end if;

  update public.errand_message_reports as r
     set status = 'reviewed', review_note = v_note, reviewed_by = p_admin_id, reviewed_at = now()
   where r.id = p_report_id
  returning * into v_report;
  return v_report;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Realtime
-- ---------------------------------------------------------------------------

-- RLS decides who receives a row: only its sender and recipient. The app treats it as a signal and re-reads.
do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'errand_messages'
  ) then
    alter publication supabase_realtime add table public.errand_messages;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Grants (supabase/tests/permission_matrix.test.sql)
-- ---------------------------------------------------------------------------

revoke all on function public.errand_chat_is_open(text) from public, anon, authenticated, service_role;

revoke all on function public.send_errand_message(uuid, uuid, text, text) from public, anon, authenticated, service_role;
revoke all on function public.mark_errand_messages_read(uuid, bigint) from public, anon, authenticated, service_role;
revoke all on function public.errand_threads(text) from public, anon, authenticated, service_role;
revoke all on function public.report_errand_message(bigint, text, text) from public, anon, authenticated, service_role;
grant execute on function public.send_errand_message(uuid, uuid, text, text) to authenticated, service_role;
grant execute on function public.mark_errand_messages_read(uuid, bigint) to authenticated, service_role;
grant execute on function public.errand_threads(text) to authenticated, service_role;
grant execute on function public.report_errand_message(bigint, text, text) to authenticated, service_role;

revoke all on function public.admin_errand_messages(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.admin_review_message_report(uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_errand_messages(uuid, uuid) to service_role;
grant execute on function public.admin_review_message_report(uuid, uuid, text) to service_role;
