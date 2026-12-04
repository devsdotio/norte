-- F5.6 / ADR-032 — live errand status in the app.
--
-- Adds `errands` to Supabase Realtime. Realtime applies the table's RLS to
-- every subscriber, so a customer receives changes to their own errands and a
-- rider to errands assigned to them (`errands_select_participant`); nobody
-- else does. The apps treat each change as a signal and re-read the row
-- through the normal select, so the payload's shape is never relied on.
--
-- Payloads follow the select grants (whole-table select, no column grants) and
-- the default replica identity (old rows carry only `id`); the SQL test pins
-- both. Realtime does not apply RLS to DELETE events: errands are never
-- deleted, only moved to `cancelled` — keep it that way.
--
-- Scale (docs/SCALABILITY.md): customers hold a channel only while a screen
-- showing their errands is on screen; an online rider holds one channel for
-- picks while Norte is open. Alerts with the app closed go by push (ADR-032,
-- not here). Only `errands` is published.

do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'errands'
  ) then
    alter publication supabase_realtime add table public.errands;
  end if;
end;
$$;
