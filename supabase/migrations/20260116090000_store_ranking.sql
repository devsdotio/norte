-- F2.7 store ranking (follows 20260115090000_stores.sql).
--
-- 1. customer_recent_stores(): the customer's *usual* stores. Same name, arguments and columns, so app builds that
--    already call it keep working; it now ranks by how often this customer had a delivered errand from the store,
--    the latest first on a tie (it was latest first only). Still security invoker: RLS on errands keeps it to the
--    caller's own errands, RLS on stores to listed stores and their own pending ones.
-- 2. popular_stores(p_zone_slug): a zone's listed stores ranked by delivered errands in the last 30 days, across all customers, for Home.
--    Security definer (a customer can't read other people's errands), so it returns only store ids and a rank:
--    never counts, customers or errands. A store counts only once at least 2 different customers ordered from it,
--    so no store is "popular" because of one person.
--
-- Rules mirrored in packages/shared/src/domain/stores.ts (STORE_RULES; test store-ranking.test.ts).

-- Popularity scans delivered errands with a store in a 30-day window (by created_at, the errand's start: an errand
-- delivered today but created 31 days ago doesn't count). created_at leads so the window bounds the scan; store_id and
-- customer_id are included so it is index-only.
create index if not exists errands_store_delivered_idx
  on public.errands (created_at) include (store_id, customer_id)
  where store_id is not null and status = 'delivered';

-- ---------------------------------------------------------------------------
-- 1. Usual stores (per customer)
-- ---------------------------------------------------------------------------

create or replace function public.customer_recent_stores()
returns table (id uuid, name text, category text, location extensions.geography, note text, hours text, status text)
language sql
stable
security invoker
set search_path = ''
as $$
  select s.id, s.name, s.category, s.location, s.note, s.hours, s.status
  from public.stores as s
  join (
    select e.store_id, count(*) as orders, max(e.created_at) as last_at
    from public.errands as e
    where e.customer_id = (select auth.uid())
      and e.status = 'delivered'
      and e.store_id is not null
    group by e.store_id
  ) as r on r.store_id = s.id
  -- RLS on stores keeps it to listed ones and the caller's own pending ones (hidden and merged drop out).
  order by r.orders desc, r.last_at desc, s.name, s.id
  limit 5;
$$;

revoke all on function public.customer_recent_stores() from public, anon;
grant execute on function public.customer_recent_stores() to authenticated;

comment on function public.customer_recent_stores() is
  'F2.7: the caller''s usual stores (listed, or their own pending): most delivered errands first, then the latest. 5 at most.';

-- ---------------------------------------------------------------------------
-- 2. Popular in the zone (all customers, ids and rank only)
-- ---------------------------------------------------------------------------

create or replace function public.popular_stores(p_zone_slug text)
returns table (store_id uuid, rank integer)
language sql
stable
security definer
set search_path = ''
as $$
  -- Ties by name, then id, so the order is stable and says nothing more than "more orders".
  select p.store_id, (row_number() over (order by p.orders desc, s.name, s.id))::integer as rank
  from (
    select e.store_id, count(*) as orders, count(distinct e.customer_id) as customers
    from public.errands as e
    where e.store_id is not null
      and e.status = 'delivered'
      and e.created_at > now() - interval '30 days'
    group by e.store_id
  ) as p
  join public.stores as s on s.id = p.store_id
  join public.service_zones as z on z.id = s.zone_id
  where s.status = 'listed'
    and z.slug = p_zone_slug
    and p.customers >= 2
  order by rank
  limit 20;
$$;

revoke all on function public.popular_stores(text) from public, anon;
grant execute on function public.popular_stores(text) to authenticated;

comment on function public.popular_stores(text) is
  'F2.7: a zone''s listed stores ranked by delivered errands in the last 30 days from at least 2 customers (Home). Ids and rank only.';
