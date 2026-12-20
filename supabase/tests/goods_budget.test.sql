-- F6.5 — the customer approves going over budget (20251218090000): a receipt above 110% of the budget needs an
-- approved request first; requests, answers by the customer or ops, pushes, limits and who may do what. Also checks
-- the three RPCs by actor (permission_actors.test.sql lists the RPCs it covers). Run with: pnpm test:db
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();
-- These tests place several orders per customer: treat every customer as past the new-customer rules
-- (20251231090000 allows a new customer one open COD Pabili; customer_starter_cap covers that).
create temp table new_customer_rule as select new_customer_until_delivered as v from public.payment_settings where id;
update public.payment_settings set new_customer_until_delivered = 0 where id;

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
create function pg_temp.create_errand(p_kind text, p_mode text, p_goods bigint, p_desc text) returns public.errands
language sql security definer as $w$
  select public.create_errand('bogo-city', p_kind, p_mode, p_goods, 'Plaza', p_desc, null,
    case when p_kind = 'padeliver' then 'Shop on Rizal St.' end, null, false);
$w$;
alter function pg_temp.create_errand(text, text, bigint, text) owner to service_role;
grant execute on function pg_temp.create_errand(text, text, bigint, text) to public;

-- c1, c2: customers · d1–d5: riders · a1: ops
create function pg_temp.u(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000021' || p)::uuid
$$;
grant execute on function pg_temp.u(text) to public;
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at)
select pg_temp.u(x.k), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', x.phone, now()
from (values ('c1', '639990002101'), ('c2', '639990002102'), ('a1', '639990002103'), ('d1', '639990002111'),
             ('d2', '639990002112'), ('d3', '639990002113'), ('d4', '639990002114'), ('d5', '639990002115'))
  as x (k, phone);
update public.profiles set role = 'admin' where id = pg_temp.u('a1');
insert into public.rider_profiles (profile_id, vehicle_tier, kyc_status)
select pg_temp.u(k), 2, 'approved' from unnest(array['d1', 'd2', 'd3', 'd4', 'd5']) as k;
insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, actor_id, reason)
select pg_temp.u(k), 'adjustment', 100000, pg_temp.u(k), 'test fixture credit'
from unnest(array['d1', 'd2', 'd3', 'd4', 'd5']) as k;
update public.rider_presence set online = false;

create function pg_temp.as_(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.as_(text) to public;
create function pg_temp.eid(p_desc text) returns uuid language sql security definer as
  'select id from public.errands where description = p_desc';
grant execute on function pg_temp.eid(text) to public;
-- The newest request on an errand, or the n-th (oldest first). created_at is clock_timestamp(), so it orders.
create function pg_temp.req(p_desc text, n int default null) returns uuid language sql security definer as
  $$select id from public.errand_budget_requests where errand_id = pg_temp.eid(p_desc)
    order by case when n is null then created_at end desc, created_at
    offset coalesce(n, 1) - 1 limit 1$$;
grant execute on function pg_temp.req(text, int) to public;
create function pg_temp.req_status(p_id uuid) returns text language sql security definer as
  'select status from public.errand_budget_requests where id = p_id';
grant execute on function pg_temp.req_status(uuid) to public;
create function pg_temp.limit_of(p_desc text) returns bigint language sql security definer as
  'select public.errand_goods_limit_centavos(pg_temp.eid(p_desc))';
grant execute on function pg_temp.limit_of(text) to public;
create function pg_temp.receipt(p_desc text, p_total bigint, p_confirm boolean default false) returns text
language sql as $$
  select status from public.rider_submit_receipt(pg_temp.eid(p_desc), pg_temp.receipt_photo(pg_temp.eid(p_desc)), 'image/jpeg',
    p_total, p_confirm)
$$;
grant execute on function pg_temp.receipt(text, bigint, boolean) to public;
create function pg_temp.pushes(p text, p_kind text) returns int language sql security definer as
  'select count(*)::int from public.push_outbox where recipient_id = pg_temp.u(p) and kind = p_kind';
grant execute on function pg_temp.pushes(text, text) to public;

-- An errand picked, accepted and (for a Pabili) in purchasing with the given rider.
create function pg_temp.shopping(p_customer text, p_rider text, p_kind text, p_mode text, p_goods bigint, p_desc text)
returns void language plpgsql as $$
begin
  perform pg_temp.as_(p_customer);
  perform pg_temp.create_errand(p_kind, p_mode, p_goods, p_desc);
  perform public.customer_select_rider(pg_temp.eid(p_desc), pg_temp.u(p_rider));
  perform pg_temp.as_(p_rider);
  perform public.rider_accept_errand(pg_temp.eid(p_desc));
  perform public.rider_advance_errand(pg_temp.eid(p_desc), case when p_kind = 'pabili' then 'purchasing' else 'picking_up' end);
end $$;
grant execute on function pg_temp.shopping(text, text, text, text, bigint, text) to public;

set local role authenticated;
select pg_temp.as_('d2');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select pg_temp.as_('d3');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select pg_temp.as_('d4');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select pg_temp.as_('d5');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select pg_temp.as_('d1');
select public.rider_set_online(true, (select id from public.service_zones where slug = 'bogo-city'), 124.0, 11.05);
select public.rider_update_declared_cash(150000);
select pg_temp.as_('d2');
select public.rider_update_declared_cash(150000);
select pg_temp.as_('d3');
select public.rider_update_declared_cash(150000);
select pg_temp.as_('d4');
select public.rider_update_declared_cash(150000);
select pg_temp.as_('d5');
select public.rider_update_declared_cash(150000);

-- 1. Without a request, 110% of the budget is the limit ---------------------------------------------------
select pg_temp.shopping('c1', 'd1', 'pabili', 'rider_fronts_cod', 10000, 'gb cod');
select is(pg_temp.limit_of('gb cod'), 11000::bigint, 'the limit is 110% of the ₱100 budget');
select throws_like($$select pg_temp.receipt('gb cod', 11001)$$, '%over_budget_needs_approval%',
  'a receipt one centavo over 110% needs the customer''s OK');
reset role;
select is((select count(*)::int from public.errand_receipts where errand_id = pg_temp.eid('gb cod')), 0,
  'and nothing was stored');
delete from public.push_outbox;
update public.errands set updated_at = now() - interval '1 hour' where id = pg_temp.eid('gb cod');

-- 2. Who may ask, and for what ----------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_('d1');
select throws_like($$select public.rider_request_budget(pg_temp.eid('gb cod'), 11000)$$, '%within the budget%',
  'a total within the limit needs no request');
select throws_like($$select public.rider_request_budget(pg_temp.eid('gb cod'), 15000, repeat('x', 201))$$,
  '%200 characters%', 'a note over 200 characters is refused');
select pg_temp.as_('d2');
select throws_ok($$select public.rider_request_budget(pg_temp.eid('gb cod'), 15000)$$, 'P0002', null,
  'another rider cannot ask');
select pg_temp.as_('c1');
select throws_ok($$select public.rider_request_budget(pg_temp.eid('gb cod'), 15000)$$, 'P0002', null,
  'nor can the customer');
reset role;
set local role anon;
select throws_ok($$select public.rider_request_budget(pg_temp.eid('gb cod'), 15000)$$, '42501', null,
  'nor anon');
reset role;

set local role authenticated;
select pg_temp.as_('d1');
select is((select status from public.rider_request_budget(pg_temp.eid('gb cod'), 15000, '  Only the big pack left  ')),
  'pending', 'the rider asks for ₱150');
reset role;
select is((select note from public.errand_budget_requests where id = pg_temp.req('gb cod')), 'Only the big pack left',
  'the note is kept, trimmed');
select is((select requested_goods_centavos || '/' || budget_goods_centavos from public.errand_budget_requests
           where id = pg_temp.req('gb cod')), '15000/10000', 'with the new total and the budget');
select is((select service_fee_centavos from public.errand_budget_requests where id = pg_temp.req('gb cod')),
  -- As rider_submit_receipt charges it: the errand's own fare version, never below the quoted fee.
  (select greatest(e.service_fee_centavos, coalesce((
     select public.service_fee_for_goods(f.service_fee_bands, 15000)
     from public.zone_fare_config as f where f.id = e.fare_config_id), 0))
   from public.errands as e where e.id = pg_temp.eid('gb cod')),
  'and the service fee the customer would pay for it');
select is(pg_temp.pushes('c1', 'budget_request'), 1, 'the customer gets a push');
select ok((select (data ->> 'errandId')::uuid = pg_temp.eid('gb cod') and not data ? 'amountCentavos'
           from public.push_outbox where kind = 'budget_request'), 'which names the errand and no amount');
select is((select updated_at from public.errands where id = pg_temp.eid('gb cod')), now(),
  'the errand is touched, so both open screens refresh');

-- 3. A new request replaces the pending one ------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_('d1');
select public.rider_request_budget(pg_temp.eid('gb cod'), 16000);
select is(pg_temp.req_status(pg_temp.req('gb cod', 1)), 'replaced', 'the first request is replaced');
select is(pg_temp.req_status(pg_temp.req('gb cod', 2)), 'pending', 'the new one waits');
select pg_temp.as_('c1');
select throws_like(format('select public.customer_answer_budget(%L, true)', pg_temp.req('gb cod', 1)),
  '%already answered%', 'the replaced request can''t be answered');
select pg_temp.as_('c2');
select throws_ok(format('select public.customer_answer_budget(%L, true)', pg_temp.req('gb cod', 2)), 'P0002', null,
  'another customer cannot answer');
select pg_temp.as_('d1');
select throws_ok(format('select public.customer_answer_budget(%L, true)', pg_temp.req('gb cod', 2)), 'P0002', null,
  'nor can the rider');

-- 4. The customer approves: the new total becomes the limit -----------------------------------------------
reset role;
delete from public.push_outbox;
set local role authenticated;
select pg_temp.as_('c1');
select is((select status from public.customer_answer_budget(pg_temp.req('gb cod', 2), true)), 'approved',
  'the customer approves ₱160');
reset role;
select ok((select decided_by = pg_temp.u('c1') and decided_at is not null from public.errand_budget_requests
           where id = pg_temp.req('gb cod', 2)), 'who and when are kept');
select is(pg_temp.pushes('d1', 'budget_answer'), 1, 'the rider gets a push');
select is((select data ->> 'approved' from public.push_outbox where kind = 'budget_answer'), 'true',
  'saying it was approved');
select is(pg_temp.limit_of('gb cod'), 16000::bigint, 'the limit is now ₱160');

set local role authenticated;
select pg_temp.as_('d1');
select public.rider_request_budget(pg_temp.eid('gb cod'), 20000);
select throws_like($$select pg_temp.receipt('gb cod', 16001)$$, '%over_budget_needs_approval%',
  'one centavo over the approved total is refused');
select is(pg_temp.receipt('gb cod', 16000), 'in_transit', 'the approved total goes through');
reset role;
select is((select service_fee_centavos from public.errands where id = pg_temp.eid('gb cod')),
  (select service_fee_centavos from public.errand_budget_requests where id = pg_temp.req('gb cod', 2)),
  'the door charges the service fee the customer saw');
set local role authenticated;
select pg_temp.as_('c1');
select throws_like(format('select public.customer_answer_budget(%L, true)', pg_temp.req('gb cod', 3)),
  '%no longer shopping%', 'a request left open when the receipt went in can''t be answered');
select pg_temp.as_('d1');
select throws_like($$select public.rider_request_budget(pg_temp.eid('gb cod'), 25000)$$, '%only while shopping%',
  'nor can the rider ask once on the way');

-- 5. The customer declines: the limit stays, the rider may ask again --------------------------------------------
select pg_temp.shopping('c1', 'd2', 'pabili', 'rider_fronts_cod', 10000, 'gb decline');
select public.rider_request_budget(pg_temp.eid('gb decline'), 13000);
select pg_temp.as_('c1');
select is((select status from public.customer_answer_budget(pg_temp.req('gb decline'), false)), 'declined',
  'the customer keeps their budget');
select is(pg_temp.limit_of('gb decline'), 11000::bigint, 'the limit stays at 110%');
select pg_temp.as_('d2');
select is((select status from public.rider_request_budget(pg_temp.eid('gb decline'), 13000)), 'pending',
  'the rider may ask again');
select throws_like($$select public.rider_request_budget(pg_temp.eid('gb decline'), 150001)$$, '%more cash than%',
  'not for more cash than the rider said they carry (₱1,500)');
select public.rider_request_budget(pg_temp.eid('gb decline'), 14000);
select public.rider_request_budget(pg_temp.eid('gb decline'), 15000);
select public.rider_request_budget(pg_temp.eid('gb decline'), 16000);
select throws_like($$select public.rider_request_budget(pg_temp.eid('gb decline'), 17000)$$, '%5 times%',
  'a sixth request on one errand is refused');

-- 6. Ops answers ----------------------------------------------------------------------------------------------
reset role;
select throws_like(format('select public.admin_answer_budget(%L, %L, true, %L)', pg_temp.u('a1'), pg_temp.req('gb decline'), 'ok'),
  '%10 characters%', 'ops must give a reason');
select throws_ok(format('select public.admin_answer_budget(%L, %L, true, %L)', pg_temp.u('c1'), pg_temp.req('gb decline'),
  'customer said yes on the phone'), '42501', null, 'only an admin');
set local role service_role;
select is((select status from public.admin_answer_budget(pg_temp.u('a1'), pg_temp.req('gb decline'), true,
  'Customer said yes on the phone')), 'approved', 'ops approves for a customer who called');
reset role;
select is((select decision_note from public.errand_budget_requests where id = pg_temp.req('gb decline')),
  'Customer said yes on the phone', 'with their reason');
select is(pg_temp.limit_of('gb decline'), 16000::bigint, 'the limit follows');
-- Cancelled while shopping with no receipt: ops assumes the approved total was spent, not the old budget.
select (public.admin_cancel_errand(pg_temp.u('a1'), pg_temp.eid('gb decline'), 'Store closed while the rider waited')).status;
select is((select assumed_spent_centavos from public.errand_cancel_cases where errand_id = pg_temp.eid('gb decline')),
  16000::bigint, 'a cancel case assumes the approved ₱160 was spent');
select is((select declared_cash_centavos from public.rider_presence where rider_id = pg_temp.u('d2')), 150000 - 16000::bigint,
  'and the rider''s declared cash drops by it');

-- 7. Only Pabili the rider pays for -----------------------------------------------------------------------------
set local role authenticated;
select pg_temp.shopping('c2', 'd3', 'padeliver', 'customer_paid_seller', 0, 'gb parcel');
select throws_like($$select public.rider_request_budget(pg_temp.eid('gb parcel'), 15000)$$, '%Only a Pabili%',
  'no budget requests on a Padeliver');
select pg_temp.shopping('c2', 'd4', 'pabili', 'customer_paid_seller', 10000, 'gb paid');
select throws_like($$select public.rider_request_budget(pg_temp.eid('gb paid'), 15000)$$, '%Only a Pabili%',
  'nor when the customer paid the store');
select is(pg_temp.receipt('gb paid', 50000, true), 'in_transit', 'and any receipt total goes through there');

-- 8. A new customer's cap is checked first ---------------------------------------------------------------------
-- Back to the real new-customer rules (turned off at the top); c2 has no other open COD Pabili here.
reset role;
update public.payment_settings set new_customer_until_delivered = (select v from new_customer_rule) where id;
set local role authenticated;
select pg_temp.shopping('c2', 'd5', 'pabili', 'rider_fronts_cod', 25000, 'gb new');
reset role;
select ok((select goods_cap_centavos is not null and goods_cap_centavos < 31000 from public.errands
           where id = pg_temp.eid('gb new')), 'the new customer has a cap under ₱310');
set local role authenticated;
select pg_temp.as_('d5');
select throws_like($$select pg_temp.receipt('gb new', 31000)$$, '%over_new_customer_cap%',
  'over the new customer''s cap: that is asked first');
select throws_like($$select pg_temp.receipt('gb new', 31000, true)$$, '%over_budget_needs_approval%',
  'confirming the cap still needs the customer''s OK for the budget');

-- 9. Nobody writes the table directly -------------------------------------------------------------------------
reset role;
select ok(not has_table_privilege('authenticated', 'public.errand_budget_requests', 'insert,update,delete'),
  'clients cannot write budget requests');
select ok(not has_table_privilege('anon', 'public.errand_budget_requests', 'select'), 'anon cannot read them');
set local role authenticated;
select pg_temp.as_('c2');
select is((select count(*)::int from public.errand_budget_requests), 0, 'another customer sees none of them');
select pg_temp.as_('d1');
select is((select count(*)::int from public.errand_budget_requests), 3, 'the rider sees their own');

select * from finish();
rollback;
