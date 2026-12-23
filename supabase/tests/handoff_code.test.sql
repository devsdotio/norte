-- Pabili flow v3, PR 3 (20251228090000): "I'm here" within 200 m (ADR-051), the 4-digit handoff code (ADR-050)
-- on high-value orders (payment_settings.handoff_code_min_goods_centavos), the two fallbacks after 5 minutes, ops reviews, and where the items
-- were bought. Run with: pnpm test:db. Rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

-- Stands in for the rider's Storage upload of the receipt photo (rider_submit_receipt checks it).
create function pg_temp.receipt_photo(p_errand uuid) returns text language plpgsql security definer as $rp$
begin
  insert into storage.objects (bucket_id, name, owner_id, metadata)
  select 'errand-receipts', p_errand || '/r.jpg', (select e.rider_id from public.errands as e where e.id = p_errand)::text,
         '{"mimetype":"image/jpeg"}'
  where not exists (select 1 from storage.objects as o where o.bucket_id = 'errand-receipts' and o.name = p_errand || '/r.jpg');
  return p_errand || '/r.jpg';
end $rp$;
grant execute on function pg_temp.receipt_photo(uuid) to public;

-- a1 admin · c1 customer · c2 other customer · d1 rider · d2 other rider
create function pg_temp.u(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000028' || p)::uuid
$$;
grant execute on function pg_temp.u(text) to public;
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at)
select pg_temp.u(x.k), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', x.phone, now()
from (values ('a1', '639990002801'), ('c1', '639990002802'), ('c2', '639990002803'),
             ('d1', '639990002804'), ('d2', '639990002805'), ('d3', '639990002806')) as x (k, phone);
update public.profiles set role = 'admin' where id = pg_temp.u('a1');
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
update public.rider_presence set online = false;
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status) values
  (pg_temp.u('d1'), 2, 'approved'), (pg_temp.u('d2'), 2, 'approved'), (pg_temp.u('d3'), 2, 'approved');
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason)
select pg_temp.u(k), 'adjustment', 100000, pg_temp.u(k), 'test fixture credit' from unnest(array['d1', 'd2', 'd3']) as k;
update public.rider_presence set
  online = true,
  zone_id = (select id from public.service_zones where slug = 'bogo-city'),
  declared_cash_centavos = 150000,
  last_location = extensions.ST_SetSRID(extensions.ST_MakePoint(124.0, 11.051), 4326)::extensions.geography,
  last_location_at = now()
where rider_id in (pg_temp.u('d1'), pg_temp.u('d2'), pg_temp.u('d3'));

create function pg_temp.as_(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.as_(text) to public;
create function pg_temp.eid(p_desc text) returns uuid language sql security definer as
  'select id from public.errands where description = p_desc';
grant execute on function pg_temp.eid(text) to public;
-- The real code, read as the database owner (no app role can read it but the customer).
create function pg_temp.code(p_desc text) returns text language sql security definer as
  'select code from public.errand_handoff_codes where errand_id = pg_temp.eid(p_desc)';
grant execute on function pg_temp.code(text) to public;
-- A code that is not the errand's.
create function pg_temp.wrong(p_desc text) returns text language sql security definer as
  $$select lpad(((pg_temp.code(p_desc)::int + 1) % 10000)::text, 4, '0')$$;
grant execute on function pg_temp.wrong(text) to public;
create function pg_temp.dropoff_photo(p_errand uuid) returns void language sql security definer as
  $$insert into public.job_proofs (job_kind, job_id, kind, rider_id, storage_path, mime_type)
    select 'errand', e.id, 'dropoff', e.rider_id, e.id || '/d.jpg', 'image/jpeg' from public.errands as e where e.id = p_errand$$;
grant execute on function pg_temp.dropoff_photo(uuid) to public;
-- Arrived p_minutes ago (the clock can't move inside a test).
create function pg_temp.arrived_ago(p_desc text, p_minutes int) returns void language sql security definer as
  $$update public.errands set arrived_dropoff_at = now() - make_interval(mins => p_minutes) where id = pg_temp.eid(p_desc)$$;
grant execute on function pg_temp.arrived_ago(text, int) to public;
-- The ops amount from which a code is needed (null = never).
create function pg_temp.code_from(p_min bigint) returns void language sql security definer as
  'update public.payment_settings set handoff_code_min_goods_centavos = p_min where id';
grant execute on function pg_temp.code_from(bigint) to public;
create function pg_temp.reviews(p_desc text) returns setof public.errand_handoff_reviews language sql security definer as
  'select * from public.errand_handoff_reviews where errand_id = pg_temp.eid(p_desc)';
grant execute on function pg_temp.reviews(text) to public;

-- c1 orders (drop-off pin 124.0, 11.059, store pin 124.0, 11.05) and picks p_rider, who accepts and starts
-- shopping. A rider holds one active errand at a time, so each rider finishes one before the next.
create function pg_temp.shopping(p_desc text, p_rider text) returns void language plpgsql as $$
declare v_q uuid;
begin
  perform pg_temp.as_('c1');
  select id into v_q from public.quote_delivery('bogo-city', 'pabili', 124.0, 11.059, 124.0, 11.05, 30000);
  perform public.create_errand_v2(v_q, 'rider_fronts_cod', 30000, 'Plaza', p_desc);
  perform public.customer_select_rider(pg_temp.eid(p_desc), pg_temp.u(p_rider));
  perform pg_temp.as_(p_rider);
  perform public.rider_accept_errand(pg_temp.eid(p_desc));
  perform public.rider_advance_errand(pg_temp.eid(p_desc), 'purchasing');
end $$;
grant execute on function pg_temp.shopping(text, text) to public;
-- ... then submits the receipt (no location, as installed builds do) and heads to the door.
create function pg_temp.on_the_way(p_desc text, p_rider text default 'd1') returns void language plpgsql as $$
begin
  perform pg_temp.shopping(p_desc, p_rider);
  perform public.rider_submit_receipt(pg_temp.eid(p_desc), pg_temp.receipt_photo(pg_temp.eid(p_desc)), 'image/jpeg', 30000);
end $$;
grant execute on function pg_temp.on_the_way(text, text) to public;

-- 1. Privileges ---------------------------------------------------------------------------------------
select ok(has_function_privilege('authenticated', 'public.rider_arrive_dropoff(uuid, double precision, double precision)', 'execute')
          and has_function_privilege('authenticated', 'public.rider_check_handoff_code(uuid, text)', 'execute')
          and has_function_privilege('authenticated', 'public.rider_settle_without_code(uuid, bigint, text, text)', 'execute')
          and has_function_privilege('authenticated', 'public.rider_flag_handoff_problem(uuid, text, text)', 'execute')
          and has_function_privilege('authenticated', 'public.handoff_code_needed(uuid)', 'execute'),
  'riders can arrive, check a code and use the fallbacks');
select ok(not has_function_privilege('anon', 'public.rider_arrive_dropoff(uuid, double precision, double precision)', 'execute')
          and not has_function_privilege('anon', 'public.rider_check_handoff_code(uuid, text)', 'execute')
          and not has_function_privilege('anon', 'public.handoff_code_needed(uuid)', 'execute'),
  'signed-out users cannot');
select ok(not has_function_privilege('authenticated', 'public.settle_errand_at_door(uuid, uuid, bigint, boolean)', 'execute')
          and not has_function_privilege('service_role', 'public.settle_errand_at_door(uuid, uuid, bigint, boolean)', 'execute')
          and not has_function_privilege('authenticated', 'public.handoff_fallback_check(public.errands)', 'execute')
          and not has_function_privilege('authenticated', 'public.new_handoff_code()', 'execute')
          and not has_function_privilege('authenticated', 'public.errand_needs_handoff_code(uuid)', 'execute'),
  'the internal helpers are not callable');
select ok(not has_function_privilege('authenticated', 'public.admin_resolve_handoff_review(uuid, uuid, text)', 'execute')
          and has_function_privilege('service_role', 'public.admin_resolve_handoff_review(uuid, uuid, text)', 'execute')
          and not has_function_privilege('authenticated', 'public.admin_set_handoff_code_min(uuid, bigint)', 'execute')
          and has_function_privilege('service_role', 'public.admin_set_handoff_code_min(uuid, bigint)', 'execute'),
  'only the service role resolves reviews and sets the amount');
select ok(not has_table_privilege('authenticated', 'public.errand_handoff_codes', 'insert')
          and not has_table_privilege('authenticated', 'public.errand_handoff_codes', 'update')
          and not has_table_privilege('service_role', 'public.errand_handoff_codes', 'select')
          and not has_table_privilege('authenticated', 'public.errand_handoff_reviews', 'insert')
          and not has_table_privilege('service_role', 'public.errand_handoff_reviews', 'insert')
          and not has_column_privilege('authenticated', 'public.errand_handoff_reviews', 'resolution_note', 'select'),
  'no direct writes; web-admin never reads codes; riders do not read ops'' notes');
select ok((select handoff_code_min_goods_centavos is null from public.payment_settings where id), 'no order needs a code at first');

-- 2. A code for every errand, readable only by its customer -------------------------------------------
set local role authenticated;
select pg_temp.on_the_way('hc old build');
select pg_temp.dropoff_photo(pg_temp.eid('hc old build'));
select is((select status from public.rider_settle_errand(pg_temp.eid('hc old build'), 100000)), 'delivered',
  'no amount set: an installed build settles without a code, as before');
select pg_temp.on_the_way('hc main');
select pg_temp.as_('c1');
select ok((select code ~ '^[0-9]{4}$' from public.errand_handoff_codes where errand_id = pg_temp.eid('hc main')),
  'the customer reads a 4-digit code');
select is((select count(*) from public.errand_handoff_codes where errand_id = pg_temp.eid('hc main')), 1::bigint,
  'one code per errand');
select pg_temp.as_('d1');
select is((select count(*) from public.errand_handoff_codes where errand_id = pg_temp.eid('hc main')), 0::bigint,
  'the rider cannot read it');
select pg_temp.as_('c2');
select is((select count(*) from public.errand_handoff_codes where errand_id = pg_temp.eid('hc main')), 0::bigint,
  'another customer cannot read it');
select pg_temp.as_('c1');
select throws_ok(format($f$update public.errand_handoff_codes set code = '0000' where errand_id = %L$f$, pg_temp.eid('hc main')),
  '42501', null, 'the customer cannot change it');

-- 3. Where the items were bought ----------------------------------------------------------------------
select ok((select purchase_point is null from public.errands where id = pg_temp.eid('hc main')),
  'a receipt without a location (installed builds) still goes through');

-- 4. "I'm here" ---------------------------------------------------------------------------------------
select pg_temp.as_('d1');
select throws_like(format('select public.rider_check_handoff_code(%L, %L)', pg_temp.eid('hc main'), pg_temp.code('hc main')),
  '%I''m here%', 'no code check before arriving');
select throws_like(format('select public.rider_arrive_dropoff(%L, 124.0, 11.064)', pg_temp.eid('hc main')),
  'too_far:5%', 'more than 200 m from the pin: refused, with the distance');
select ok((select arrived_dropoff_at is null from public.errands where id = pg_temp.eid('hc main')), 'nothing recorded');
select throws_like(format('select public.rider_arrive_dropoff(%L, 200, 11.06)', pg_temp.eid('hc main')),
  '%isn''t valid%', 'an impossible point is refused');
select pg_temp.as_('d2');
select throws_like(format('select public.rider_arrive_dropoff(%L, 124.0, 11.0595)', pg_temp.eid('hc main')),
  '%errand not found%', 'another rider cannot arrive on it');
select pg_temp.as_('d1');
select ok((select arrived_dropoff_at is not null and arrived_dropoff_point is not null and status = 'in_transit'
           from public.rider_arrive_dropoff(pg_temp.eid('hc main'), 124.0, 11.0595)),
  'within 200 m: arrival and point recorded, still in transit');
select is((select arrived_dropoff_at from public.rider_arrive_dropoff(pg_temp.eid('hc main'), 124.0, 11.0592)),
  (select arrived_dropoff_at from public.errands where id = pg_temp.eid('hc main')),
  'a second tap changes nothing');
reset role;
select is((select count(*) from public.push_outbox
           where recipient_id = pg_temp.u('c1') and kind = 'rider_arrived' and data ->> 'errandId' = pg_temp.eid('hc main')::text),
  1::bigint, 'the customer is told once');
select ok((select not (data::text ~ pg_temp.code('hc main')) from public.push_outbox
           where recipient_id = pg_temp.u('c1') and kind = 'rider_arrived' and data ->> 'errandId' = pg_temp.eid('hc main')::text),
  'the push does not carry the code');
set local role authenticated;

-- 5. Checking the code --------------------------------------------------------------------------------
select pg_temp.as_('d1');
select throws_like(format('select public.rider_check_handoff_code(%L, %L)', pg_temp.eid('hc main'), '12a4'),
  '%4-digit%', 'only 4 digits');
select is((select public.rider_check_handoff_code(pg_temp.eid('hc main'), pg_temp.wrong('hc main'))),
  '{"ok": false, "locked": false, "tries_left": 4}'::jsonb, 'a wrong code: 4 tries left');
select pg_temp.as_('d2');
select throws_like(format('select public.rider_check_handoff_code(%L, %L)', pg_temp.eid('hc main'), pg_temp.code('hc main')),
  '%errand not found%', 'another rider cannot check it');
select pg_temp.as_('d1');
select is((select public.rider_check_handoff_code(pg_temp.eid('hc main'), pg_temp.code('hc main')) ->> 'ok'), 'true',
  'the right code is accepted');
select is((select public.rider_check_handoff_code(pg_temp.eid('hc main'), pg_temp.wrong('hc main')) ->> 'ok'), 'true',
  'once checked, it stays checked');

-- 6. High-value orders only ---------------------------------------------------------------------------
select pg_temp.code_from(30001);
select is((select public.handoff_code_needed(pg_temp.eid('hc main'))), false, 'items below the amount: no code needed');
select pg_temp.code_from(30000);
select is((select public.handoff_code_needed(pg_temp.eid('hc main'))), true, 'at the amount: the rider app asks for the code');
select pg_temp.as_('c1');
select is((select public.handoff_code_needed(pg_temp.eid('hc main'))), true, 'and the customer app shows it');
select pg_temp.as_('d2');
select is((select public.handoff_code_needed(pg_temp.eid('hc main'))), false, 'another rider learns nothing');
select pg_temp.as_('d1');
select pg_temp.dropoff_photo(pg_temp.eid('hc main'));
select is((select status from public.rider_settle_errand(pg_temp.eid('hc main'), 100000)), 'delivered',
  'with the checked code, the rider settles');
select is((select goods_centavos + delivery_fee_centavos from public.errand_settlements where errand_id = pg_temp.eid('hc main')),
  35500::bigint, 'the settlement is the usual one');

select pg_temp.on_the_way('hc no code');
select pg_temp.dropoff_photo(pg_temp.eid('hc no code'));
select throws_like(format('select public.rider_settle_errand(%L, 100000)', pg_temp.eid('hc no code')),
  'handoff_code_required', 'a high-value order does not settle without a checked code');

-- 7. Five wrong tries lock the code (rider d2) ----------------------------------------------------------
select pg_temp.on_the_way('hc locked', 'd2');
select public.rider_arrive_dropoff(pg_temp.eid('hc locked'), 124.0, 11.0595);
select public.rider_check_handoff_code(pg_temp.eid('hc locked'), pg_temp.wrong('hc locked')) from generate_series(1, 4);
select is((select public.rider_check_handoff_code(pg_temp.eid('hc locked'), pg_temp.wrong('hc locked'))),
  '{"ok": false, "locked": true, "tries_left": 0}'::jsonb, 'the fifth wrong try locks it');
select is((select public.rider_check_handoff_code(pg_temp.eid('hc locked'), pg_temp.code('hc locked')) ->> 'ok'), 'false',
  'then even the right code is refused');

-- 8. Fallback: left with someone else -------------------------------------------------------------------
select pg_temp.as_('d1');
select throws_like(format('select public.rider_settle_without_code(%L, 100000, %L)', pg_temp.eid('hc no code'), 'Guard'),
  '%I''m here%', 'the fallback needs an arrival');
select public.rider_arrive_dropoff(pg_temp.eid('hc no code'), 124.0, 11.0595);
select throws_like(format('select public.rider_settle_without_code(%L, 100000, %L)', pg_temp.eid('hc no code'), 'Guard'),
  'fallback_not_yet:%', 'not before 5 minutes at the door');
select pg_temp.arrived_ago('hc no code', 6);
select throws_like(format('select public.rider_settle_without_code(%L, 100000, %L)', pg_temp.eid('hc no code'), '  '),
  '%who received%', 'who received it is required');
select throws_like(format('select public.rider_settle_without_code(%L, 100, %L)', pg_temp.eid('hc no code'), 'Guard'),
  '%below the amount due%', 'the full amount is still collected');
select is((select status from public.rider_settle_without_code(pg_temp.eid('hc no code'), 100000, '  Guard Ramon  ', 'At the gate')),
  'delivered', 'after 5 minutes it settles');
select ok((select kind = 'left_with_someone' and received_by = 'Guard Ramon' and status = 'open' and not code_locked
           from pg_temp.reviews('hc no code')),
  'and opens a review for ops');
select is((select count(*) from public.errand_handoff_reviews where errand_id = pg_temp.eid('hc no code')), 1::bigint,
  'the rider reads their own review');
select pg_temp.as_('c1');
select is((select count(*) from public.errand_handoff_reviews where errand_id = pg_temp.eid('hc no code')), 0::bigint,
  'the customer does not');
select pg_temp.as_('d2');
select pg_temp.dropoff_photo(pg_temp.eid('hc locked'));
select throws_like(format('select public.rider_settle_without_code(%L, 100000, %L)', pg_temp.eid('hc locked'), 'Sister'),
  'fallback_not_yet:%', 'a locked code still waits the 5 minutes (no shortcut by wrong tries)');
select pg_temp.arrived_ago('hc locked', 6);
select ok((select status = 'delivered' from public.rider_settle_without_code(pg_temp.eid('hc locked'), 100000, 'Sister'))
          and (select code_locked from pg_temp.reviews('hc locked')),
  'after the wait it completes, and the review says the code was locked');

-- 9. Fallback: customer not here / refused (d1 again; this errand stays open) ---------------------------
select pg_temp.on_the_way('hc absent');
select public.rider_arrive_dropoff(pg_temp.eid('hc absent'), 124.0, 11.0595);
select pg_temp.arrived_ago('hc absent', 6);
select throws_like(format('select public.rider_flag_handoff_problem(%L, %L)', pg_temp.eid('hc absent'), 'other'),
  '%what happened%', 'the kind must be one of the two');
select throws_like(format('select public.rider_flag_handoff_problem(%L, %L)', pg_temp.eid('hc absent'), 'customer_absent'),
  '%photo%', 'a photo at the door first');
select pg_temp.dropoff_photo(pg_temp.eid('hc absent'));
select throws_like(format('select public.rider_flag_handoff_problem(%L, %L)', pg_temp.eid('hc absent'), 'customer_absent'),
  '%Message the customer%', '"not here" needs a message to the customer first');
select public.send_errand_message(pg_temp.eid('hc absent'), gen_random_uuid(), 'I''m at your gate', null);
select is((select kind from public.rider_flag_handoff_problem(pg_temp.eid('hc absent'), 'customer_absent')),
  'customer_absent', 'then it is flagged');
select is((select id from public.rider_flag_handoff_problem(pg_temp.eid('hc absent'), 'customer_absent')),
  (select id from pg_temp.reviews('hc absent')), 'a retry returns the same report');
select is((select status from public.errands where id = pg_temp.eid('hc absent')), 'in_transit',
  'the errand stays open for ops');
select throws_like(format('select public.rider_flag_handoff_problem(%L, %L)', pg_temp.eid('hc absent'), 'customer_refused'),
  '%what the customer said%', '"refused" needs a note');
select is((select kind from public.rider_flag_handoff_problem(pg_temp.eid('hc absent'), 'customer_refused', 'Said it was too expensive')),
  'customer_refused', '"refused" is flagged with the note');

-- 9b. A wrong drop-off pin: once reported, the rider can arrive away from it (d2) --------------------------
select pg_temp.on_the_way('hc bad pin', 'd2');
select throws_like(format('select public.rider_arrive_dropoff(%L, 124.0, 11.07)', pg_temp.eid('hc bad pin')),
  'too_far:%', 'far from the pin: refused');
select public.rider_report_wrong_pin(pg_temp.eid('hc bad pin'), 'dropoff', 'House is down the road');
-- On an order that needs the code, a report filed from anywhere must not open the no-code fallback away from the door.
select throws_like(format('select public.rider_arrive_dropoff(%L, 124.0, 11.07)', pg_temp.eid('hc bad pin')),
  'too_far:%', 'a high-value order: the pin report does not lift the 200 m check');
select pg_temp.code_from(null);
select ok((select arrived_dropoff_at is not null from public.rider_arrive_dropoff(pg_temp.eid('hc bad pin'), 124.0, 11.07)),
  'after "Pin was wrong", the arrival is recorded where the rider is');
select pg_temp.dropoff_photo(pg_temp.eid('hc bad pin'));
select pg_temp.arrived_ago('hc bad pin', 6);
select public.rider_settle_without_code(pg_temp.eid('hc bad pin'), 100000, 'Customer''s sister');

-- 10. Where the items were bought, from a new build (riders d3 and d2) -----------------------------------
select pg_temp.shopping('hc located', 'd3');
select ok((select purchase_point is not null and status = 'in_transit'
           from public.rider_submit_receipt(pg_temp.eid('hc located'), pg_temp.receipt_photo(pg_temp.eid('hc located')),
             'image/jpeg', 30000, false, 124.0, 11.0501)),
  'a receipt with the phone''s location stores where the items were bought');
select pg_temp.shopping('hc bad point', 'd2');
select ok((select status = 'in_transit' and purchase_point is null
           from public.rider_submit_receipt(pg_temp.eid('hc bad point'), pg_temp.receipt_photo(pg_temp.eid('hc bad point')),
             'image/jpeg', 30000, false, 'NaN'::float8, 11.05)),
  'a bad location never blocks the receipt');
reset role;

-- 11. Ops -------------------------------------------------------------------------------------------------
select throws_like(format('select public.admin_resolve_handoff_review(%L, %L)', pg_temp.u('c1'),
    (select id from pg_temp.reviews('hc no code'))),
  '%admin%', 'a non-admin cannot resolve');
select is((select status from public.admin_resolve_handoff_review(pg_temp.u('a1'),
    (select id from pg_temp.reviews('hc no code')), 'Called the customer, received')),
  'resolved', 'ops resolves a review');
select throws_like(format('select public.admin_resolve_handoff_review(%L, %L)', pg_temp.u('a1'),
    (select id from pg_temp.reviews('hc no code'))),
  '%already closed%', 'once');
select throws_like(format('select public.admin_set_handoff_code_min(%L, 0)', pg_temp.u('a1')),
  '%above zero%', 'the amount is above zero');
select is((select handoff_code_min_goods_centavos from public.admin_set_handoff_code_min(pg_temp.u('a1'), 100000)), 100000::bigint,
  'ops sets the amount');
select ok((select handoff_code_min_goods_centavos is null from public.admin_set_handoff_code_min(pg_temp.u('a1'), null)),
  'or clears it (never)');

select * from finish();
rollback;
