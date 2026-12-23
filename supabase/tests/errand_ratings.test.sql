-- F7.3 — ratings after a delivered errand (20251214090000, ADR-040): who can rate, when, once, blind reads,
-- the rating window and the rider averages. Run with: pnpm test:db
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

-- Ops cancels for the rider (20251222090000: riders can't cancel a job). A dedicated admin, party to no errand.
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at)
values ('00000000-0000-4000-8000-00000000ad01', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  '639990009901', now());
update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-00000000ad01';
create function pg_temp.ops_cancel(p_errand uuid) returns public.errands language sql security definer as
  $o$select * from public.admin_cancel_errand('00000000-0000-4000-8000-00000000ad01', p_errand, 'Ops cancelled the job in this test')$o$;
grant execute on function pg_temp.ops_cancel(uuid) to public;
-- Stands in for the rider's Storage upload of the receipt photo (rider_submit_receipt checks it, 20251219090000).
create function pg_temp.receipt_photo(p_errand uuid) returns text language plpgsql security definer as $rp$
begin
  insert into storage.objects (bucket_id, name, owner_id, metadata)
  select 'errand-receipts', p_errand || '/r.jpg', (select e.rider_id from public.errands as e where e.id = p_errand)::text,
         '{"mimetype":"image/jpeg"}'
  where not exists (select 1 from storage.objects as o where o.bucket_id = 'errand-receipts' and o.name = p_errand || '/r.jpg');
  return p_errand || '/r.jpg';
end $rp$;
grant execute on function pg_temp.receipt_photo(uuid) to public;

-- create_errand is service_role only (ADR-031); this wrapper runs it as service_role for the acting customer.
create function pg_temp.create_errand(p_desc text) returns public.errands language sql security definer as $w$
  select public.create_errand('bogo-city', 'pabili', 'rider_fronts_cod', 10000, 'Plaza', p_desc, null, null, null, false);
$w$;
alter function pg_temp.create_errand(text) owner to service_role;
grant execute on function pg_temp.create_errand(text) to public;

-- c1: the customer · c2: another customer · d1: the rider · d2: another rider · a1: admin
create function pg_temp.u(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000019' || p)::uuid
$$;
grant execute on function pg_temp.u(text) to public;
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at)
select pg_temp.u(x.k), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', x.phone, now()
from (values ('c1', '639990001901'), ('c2', '639990001902'), ('d1', '639990001903'), ('d2', '639990001904'),
             ('a1', '639990001905')) as x (k, phone);
update public.profiles set role = 'admin' where id = pg_temp.u('a1');
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values
  (pg_temp.u('d1'), 2, 'approved'), (pg_temp.u('d2'), 2, 'approved');
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason) values
  (pg_temp.u('d1'), 'adjustment', 100000, pg_temp.u('d1'), 'test fixture credit'),
  (pg_temp.u('d2'), 'adjustment', 100000, pg_temp.u('d2'), 'test fixture credit');
-- Bogo charges a known flat ₱55: ops may have changed the live fare on a hosted project (rolled back).
-- F7.5: a change needs a reason, the current version and the zone name; a fare equal to the one
-- in force is refused, and on a fresh database this setup fare already is it, so that refusal is skipped.
do $fare$ begin
  perform public.admin_set_zone_fare(pg_temp.u('a1'), z.id,
    '{"pricing_model":"flat","base_fee_centavos":5500,"no_store_fee_centavos":5500}', 'test fare setup',
    (select c.id from public.zone_fare_config as c where c.zone_id = z.id order by c.created_at desc, c.id desc limit 1),
    z.name)
  from public.service_zones as z where z.slug = 'bogo-city';
exception when sqlstate 'P0001' then
  if sqlerrm <> 'This is the same as the current fare.' then raise; end if;
end $fare$;

create function pg_temp.as_(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.as_(text) to public;
create function pg_temp.eid(p_desc text) returns uuid language sql security definer as
  'select id from public.errands where description = p_desc';
grant execute on function pg_temp.eid(text) to public;
-- ADR-031: settling needs a drop-off photo; this stands in for the upload + RPC.
create function pg_temp.dropoff_photo(p_errand uuid) returns void language sql security definer as
  $$insert into public.job_proofs (job_kind, job_id, kind, rider_id, storage_path, mime_type)
    select 'errand', e.id, 'dropoff', e.rider_id, e.id || '/d.jpg', 'image/jpeg' from public.errands as e where e.id = p_errand$$;
grant execute on function pg_temp.dropoff_photo(uuid) to public;
create function pg_temp.rating_count(p_errand uuid) returns int language sql security definer as
  'select count(*)::int from public.errand_ratings where errand_id = p_errand';
grant execute on function pg_temp.rating_count(uuid) to public;

-- c1's Pabili taken by d1 up to shopping.
create function pg_temp.shopping(p_desc text) returns void language plpgsql as $$
begin
  perform pg_temp.as_('c1');
  perform pg_temp.create_errand(p_desc);
  perform public.customer_select_rider(pg_temp.eid(p_desc), pg_temp.u('d1'));
  perform pg_temp.as_('d1');
  perform public.rider_accept_errand(pg_temp.eid(p_desc));
  perform public.rider_advance_errand(pg_temp.eid(p_desc), 'purchasing');
end $$;
grant execute on function pg_temp.shopping(text) to public;
create function pg_temp.deliver(p_desc text) returns void language plpgsql as $$
begin
  perform pg_temp.shopping(p_desc);
  perform public.rider_submit_receipt(pg_temp.eid(p_desc), pg_temp.receipt_photo(pg_temp.eid(p_desc)), 'image/jpeg', 8000);
  perform pg_temp.dropoff_photo(pg_temp.eid(p_desc));
  perform public.rider_settle_errand(pg_temp.eid(p_desc), 200000);
end $$;
grant execute on function pg_temp.deliver(text) to public;

-- 0. Grants -------------------------------------------------------------------------------------
select ok(has_function_privilege('authenticated', 'public.rate_errand(uuid, integer, text[], text)', 'execute')
          and not has_function_privilege('anon', 'public.rate_errand(uuid, integer, text[], text)', 'execute'),
  'signed-in apps rate; anonymous callers cannot');
select ok(not has_function_privilege('authenticated', 'public.errand_delivered_at(uuid)', 'execute')
          and not has_function_privilege('authenticated', 'public.errand_rating_tag_allowed(text, integer, text)', 'execute'),
  'the helpers are internal');
select ok(not has_table_privilege('authenticated', 'public.errand_ratings', 'insert')
          and not has_table_privilege('authenticated', 'public.errand_ratings', 'update')
          and not has_table_privilege('authenticated', 'public.errand_ratings', 'delete'),
  'no client writes to errand_ratings (ADR-016)');
select ok(not has_column_privilege('authenticated', 'public.errand_ratings', 'comment', 'select'),
  'comments are ops-only');

set local role authenticated;
select pg_temp.as_('d1');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select public.rider_update_declared_cash(150000);

-- 1. Not before delivery ----------------------------------------------------------------------------
select pg_temp.shopping('rate early');
select pg_temp.as_('c1');
select throws_like($$select public.rate_errand(pg_temp.eid('rate early'), 5)$$,
  '%only delivered errands%', 'an errand under way cannot be rated');
select is((select can_rate from public.errand_rating_states(array[pg_temp.eid('rate early')])), false,
  'the state says not yet');
select pg_temp.as_('d1');
select pg_temp.ops_cancel(pg_temp.eid('rate early'));
select public.rider_update_declared_cash(150000);
select pg_temp.as_('c1');
select throws_like($$select public.rate_errand(pg_temp.eid('rate early'), 1)$$,
  '%only delivered errands%', 'a cancelled errand cannot be rated');

-- 2. Delivered: the customer rates the rider ------------------------------------------------------
select pg_temp.deliver('rate main');
select pg_temp.as_('c1');
select is((select can_rate from public.errand_rating_states(array[pg_temp.eid('rate main')])), true,
  'a delivered errand can be rated');
select ok((select rate_by > now() + interval '6 days' from public.errand_rating_states(array[pg_temp.eid('rate main')])),
  'for 7 days');
select throws_like($$select public.rate_errand(pg_temp.eid('rate main'), 0)$$, '%stars must be 1 to 5%', 'zero stars refused');
select throws_like($$select public.rate_errand(pg_temp.eid('rate main'), 6)$$, '%stars must be 1 to 5%', 'six stars refused');
select throws_like($$select public.rate_errand(pg_temp.eid('rate main'), 5, array['clear_pin'])$$,
  '%unknown tag%', 'a rider-side tag is refused from the customer');
select throws_like($$select public.rate_errand(pg_temp.eid('rate main'), 5, array['late'])$$,
  '%unknown tag%', 'a problem tag is refused with 5 stars');
select throws_like($$select public.rate_errand(pg_temp.eid('rate main'), 5, '{}', repeat('x', 281))$$,
  '%comment too long%', 'a note over 280 characters is refused');
select pg_temp.as_('c2');
select throws_like($$select public.rate_errand(pg_temp.eid('rate main'), 1)$$,
  '%errand not found%', 'someone else cannot rate it');
select is((select count(*)::int from public.errand_rating_states(array[pg_temp.eid('rate main')])), 0,
  'nor read its state');
select pg_temp.as_('d2');
select throws_like($$select public.rate_errand(pg_temp.eid('rate main'), 1)$$,
  '%errand not found%', 'another rider cannot rate it');

select pg_temp.as_('c1');
select is((select ratee_id from public.rate_errand(pg_temp.eid('rate main'), 4,
            array['on_time', 'friendly', 'on_time'], '  Mabait si kuya  ')),
  pg_temp.u('d1'), 'the customer rates the errand''s rider');
select is((select tags from public.errand_ratings where errand_id = pg_temp.eid('rate main')),
  array['friendly', 'on_time']::text[], 'tags are de-duplicated');
select throws_like($$select public.rate_errand(pg_temp.eid('rate main'), 5)$$, '%already rated%', 'only once');
select is((select row(can_rate, my_stars)::text from public.errand_rating_states(array[pg_temp.eid('rate main')])),
  '(f,4)', 'the state shows the stars given and no second rating');

-- 3. The rider rates the customer, blind both ways --------------------------------------------------
select pg_temp.as_('d1');
select is((select count(*)::int from public.errand_ratings), 0, 'the rider cannot read the customer''s rating of them');
select is((select rater_role from public.rate_errand(pg_temp.eid('rate main'), 5, array['exact_cash'])), 'rider',
  'the rider rates the customer');
select is((select count(*)::int from public.errand_ratings), 1, 'the rider reads only the rating they gave');
select pg_temp.as_('c1');
select is((select count(*)::int from public.errand_ratings), 1, 'the customer reads only the rating they gave');
reset role;
select is(pg_temp.rating_count(pg_temp.eid('rate main')), 2, 'one rating per side');
select is((select comment from public.errand_ratings where rater_role = 'customer' and errand_id = pg_temp.eid('rate main')),
  'Mabait si kuya', 'the note is trimmed and kept for ops');

-- 4. The 7-day window -------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_('d1');
select public.rider_update_declared_cash(150000);
select pg_temp.deliver('rate late');
reset role;
update public.errand_settlements set created_at = now() - interval '8 days' where errand_id = pg_temp.eid('rate late');
set local role authenticated;
select pg_temp.as_('c1');
select throws_like($$select public.rate_errand(pg_temp.eid('rate late'), 3)$$, '%window closed%',
  'no rating after 7 days');
select is((select can_rate from public.errand_rating_states(array[pg_temp.eid('rate late')])), false,
  'the state says the window closed');

-- 5. Averages show from 5 ratings -----------------------------------------------------------------
select is((select count(*)::int from public.rider_rating_summaries(array[pg_temp.u('d1')])), 0,
  'one rating: no average shown');
reset role;
-- Fixture: four more customer ratings of d1 on other errands (written directly; the RPC is tested above).
-- Averages count ratings a day old: age every rating so far.
insert into public.errand_ratings (errand_id, rater_id, ratee_id, rater_role, stars)
select pg_temp.eid('rate late'), pg_temp.u('c1'), pg_temp.u('d1'), 'customer', 5;
set local role authenticated;
select pg_temp.as_('c1');
select pg_temp.create_errand('fixture a');
select pg_temp.create_errand('fixture b');
select pg_temp.create_errand('fixture c');
reset role;
insert into public.errand_ratings (errand_id, rater_id, ratee_id, rater_role, stars)
select pg_temp.eid(d), pg_temp.u('c1'), pg_temp.u('d1'), 'customer', s
from (values ('fixture a', 5), ('fixture b', 4), ('fixture c', 5)) as x (d, s);
set local role authenticated;
select pg_temp.as_('c2');
select is((select count(*)::int from public.rider_rating_summaries(array[pg_temp.u('d1')])), 0,
  'ratings from the last day are not counted yet (a fresh rating can''t be read off the average)');
reset role;
update public.errand_ratings set created_at = now() - interval '2 days';
set local role authenticated;
select pg_temp.as_('c2');
select is((select row(rating_count, average)::text from public.rider_rating_summaries(array[pg_temp.u('d1'), pg_temp.u('d2')])),
  '(5,4.6)', 'five day-old ratings: the average shows, to 0.1 (4,5,5,4,5)');
select is((select count(*)::int from public.rider_rating_summaries(array[pg_temp.u('d1'), pg_temp.u('d2')])), 1,
  'a rider with no ratings is left out');
select pg_temp.as_('d1');
select is((select count(*)::int from public.rider_rating_summaries(array[pg_temp.u('c1')])), 0,
  'riders'' ratings of customers are not in the rider averages');

select * from finish();
rollback;
