-- F7.3 — ratings after a delivered errand (ADR-040, spec 2026-12-07-rewards-ratings-design.md §4).
--
--   errand_ratings           one row per side per errand: 1–5 stars, up to 4 tags from a fixed list, an optional
--                            note (ops only). Blind: nobody can read a rating of themselves, only an average.
--   rate_errand              the only write path (ADR-016): the caller was on that delivered errand, rates the
--                            other side once, within 7 days of the settlement.
--   errand_rating_states     for the caller's own errands: can it still be rated, and the stars already given.
--   rider_rating_summaries   average + count per rider, only from 5 ratings (the rider picker, in one call).
--
-- Numbers and tag codes match packages/shared/src/domain/ratings.ts (RATINGS, ratingTagCodes; ratings.test.ts
-- reads this file to check). Ops reads every row with the service role (web-admin, low-ratings list later).

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. Table
-- ---------------------------------------------------------------------------

create table public.errand_ratings (
  id bigint generated always as identity primary key,
  errand_id uuid not null references public.errands (id) on delete cascade,
  rater_id uuid not null references public.profiles (id) on delete restrict,
  ratee_id uuid not null references public.profiles (id) on delete restrict,
  rater_role text not null check (rater_role in ('customer', 'rider')),
  stars smallint not null check (stars between 1 and 5),
  tags text[] not null default '{}' check (cardinality(tags) <= 4),
  comment text check (comment is null or char_length(comment) between 1 and 280),
  created_at timestamptz not null default now(),
  constraint errand_ratings_one_per_side unique (errand_id, rater_role),
  constraint errand_ratings_not_self check (rater_id <> ratee_id)
);

comment on table public.errand_ratings is
  'F7.3 / ADR-040: blind 1–5 ratings after a delivered errand. Written only by rate_errand(); comments are ops-only.';

-- Averages per person and the "already rated?" check.
create index errand_ratings_ratee_idx on public.errand_ratings (ratee_id, rater_role, created_at desc);
create index errand_ratings_rater_idx on public.errand_ratings (rater_id, errand_id);
-- The ops list of low ratings (≤ 2 stars), newest first.
create index errand_ratings_low_idx on public.errand_ratings (created_at desc) where stars <= 2;

alter table public.errand_ratings enable row level security;

-- The rater sees what they gave (so the app shows "You rated ★4"); never a rating of themselves.
create policy errand_ratings_select_own_given on public.errand_ratings
  for select to authenticated
  using (rater_id = (select auth.uid()));

revoke all on table public.errand_ratings from public, anon, authenticated;
grant select (id, errand_id, rater_role, stars, tags, created_at) on table public.errand_ratings to authenticated;
revoke insert, update, delete, truncate on table public.errand_ratings from service_role;
grant select on table public.errand_ratings to service_role;

-- ---------------------------------------------------------------------------
-- 2. Rules shared by the functions below
-- ---------------------------------------------------------------------------

-- Tag codes each side may send, by mood: praise for 4–5 stars, problems for 1–3
-- (ratings.ts RIDER_TAGS_GOOD/BAD for customers, CUSTOMER_TAGS_GOOD/BAD for riders).
create or replace function public.errand_rating_tag_allowed(p_role text, p_stars integer, p_tag text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when p_role = 'customer' and p_stars >= 4 then p_tag = any (array['on_time', 'friendly', 'careful', 'good_updates'])
    when p_role = 'customer' then p_tag = any (array['late', 'wrong_items', 'hard_to_reach', 'rude'])
    when p_role = 'rider' and p_stars >= 4 then p_tag = any (array['ready_on_time', 'clear_pin', 'friendly', 'exact_cash'])
    when p_role = 'rider' then p_tag = any (array['kept_waiting', 'wrong_pin', 'hard_to_reach', 'rude'])
    else false
  end;
$$;

-- When an errand was delivered: the settlement (rider_settle_errand writes it with the status change).
create or replace function public.errand_delivered_at(p_errand_id uuid)
returns timestamptz
language sql
stable
security invoker
set search_path = ''
as $$
  select s.created_at from public.errand_settlements as s where s.errand_id = p_errand_id;
$$;

-- ---------------------------------------------------------------------------
-- 3. rate_errand — the only write path
-- ---------------------------------------------------------------------------

create or replace function public.rate_errand(
  p_errand_id uuid,
  p_stars integer,
  p_tags text[] default '{}',
  p_comment text default null
)
returns public.errand_ratings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_errand public.errands;
  v_role text;
  v_ratee uuid;
  v_delivered timestamptz;
  v_tags text[];
  v_tag text;
  v_comment text := nullif(btrim(coalesce(p_comment, ''), E' \t\r\n'), '');
  v_row public.errand_ratings;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_stars is null or p_stars < 1 or p_stars > 5 then
    raise exception 'stars must be 1 to 5' using errcode = '22023';
  end if;
  if v_comment is not null and char_length(v_comment) > 280 then
    raise exception 'comment too long' using errcode = '22023';
  end if;

  select * into v_errand from public.errands as e
  where e.id = p_errand_id and (e.customer_id = v_uid or e.rider_id = v_uid);
  -- No row lock: 'delivered' is final, and the unique constraint settles two tries at once.
  if not found then
    raise exception 'errand not found' using errcode = 'P0002';
  end if;

  if v_errand.status <> 'delivered' then
    raise exception 'only delivered errands can be rated' using errcode = '22023';
  end if;

  if v_errand.customer_id = v_uid then
    v_role := 'customer';
    v_ratee := v_errand.rider_id;
  else
    v_role := 'rider';
    v_ratee := v_errand.customer_id;
  end if;
  if v_ratee is null or v_ratee = v_uid then
    raise exception 'nobody to rate on this errand' using errcode = '22023';
  end if;

  v_delivered := public.errand_delivered_at(p_errand_id);
  if v_delivered is null or now() - v_delivered > interval '7 days' then
    raise exception 'rating window closed' using errcode = '22023';
  end if;

  -- Distinct, known codes only, at most 4.
  select coalesce(array_agg(distinct t), '{}') into v_tags
  from unnest(coalesce(p_tags, '{}')) as t
  where t is not null;
  foreach v_tag in array v_tags loop
    if not public.errand_rating_tag_allowed(v_role, p_stars, v_tag) then
      raise exception 'unknown tag %', v_tag using errcode = '22023';
    end if;
  end loop;
  if cardinality(v_tags) > 4 then
    raise exception 'at most 4 tags' using errcode = '22023';
  end if;

  insert into public.errand_ratings (errand_id, rater_id, ratee_id, rater_role, stars, tags, comment)
  values (p_errand_id, v_uid, v_ratee, v_role, p_stars, v_tags, v_comment)
  on conflict on constraint errand_ratings_one_per_side do nothing
  returning * into v_row;

  if v_row.id is null then
    raise exception 'already rated' using errcode = '23505';
  end if;
  return v_row;
end;
$$;

comment on function public.rate_errand(uuid, integer, text[], text) is
  'F7.3: the caller (customer or rider of a delivered errand) rates the other side once, within 7 days of delivery.';

-- ---------------------------------------------------------------------------
-- 4. Reads
-- ---------------------------------------------------------------------------

-- For the caller's own errands (others are left out): whether each can still be rated, by when, and the stars
-- already given. One call for the tracker (one id) or the Activity list (many).
create or replace function public.errand_rating_states(p_errand_ids uuid[])
returns table (errand_id uuid, can_rate boolean, rate_by timestamptz, my_stars smallint)
language sql
stable
security definer
set search_path = ''
as $$
  select
    e.id,
    (e.status = 'delivered'
      and s.created_at is not null
      and now() - s.created_at <= interval '7 days'
      and r.id is null
      and (case when e.customer_id = auth.uid() then e.rider_id else e.customer_id end) is not null),
    case when s.created_at is null then null else s.created_at + interval '7 days' end,
    r.stars
  from public.errands as e
  left join public.errand_settlements as s on s.errand_id = e.id
  left join public.errand_ratings as r
    on r.errand_id = e.id and r.rater_id = auth.uid()
  where e.id = any (coalesce(p_errand_ids, '{}'))
    and auth.uid() is not null
    and (e.customer_id = auth.uid() or e.rider_id = auth.uid())
  limit 100;
$$;

-- Riders' averages from customers, only from 5 ratings (blind until then, ADR-040). Ratings count only once they
-- are a day old and the average is rounded to 0.1, so the change after one delivery can't reveal that rating.
create or replace function public.rider_rating_summaries(p_rider_ids uuid[])
returns table (rider_id uuid, average numeric, rating_count integer)
language sql
stable
security definer
set search_path = ''
as $$
  select r.ratee_id, round(avg(r.stars)::numeric, 1), count(*)::integer
  from public.errand_ratings as r
  where auth.uid() is not null
    and r.rater_role = 'customer'
    and r.created_at <= now() - interval '1 day'
    and r.ratee_id = any ((coalesce(p_rider_ids, '{}'))[1:50])
  group by r.ratee_id
  having count(*) >= 5;
$$;

-- ---------------------------------------------------------------------------
-- 5. Grants (supabase/tests/permission_matrix.test.sql)
-- ---------------------------------------------------------------------------

revoke all on function public.errand_rating_tag_allowed(text, integer, text) from public, anon, authenticated, service_role;
revoke all on function public.errand_delivered_at(uuid) from public, anon, authenticated, service_role;

revoke all on function public.rate_errand(uuid, integer, text[], text) from public, anon, authenticated, service_role;
revoke all on function public.errand_rating_states(uuid[]) from public, anon, authenticated, service_role;
revoke all on function public.rider_rating_summaries(uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.rate_errand(uuid, integer, text[], text) to authenticated, service_role;
grant execute on function public.errand_rating_states(uuid[]) to authenticated, service_role;
grant execute on function public.rider_rating_summaries(uuid[]) to authenticated, service_role;
