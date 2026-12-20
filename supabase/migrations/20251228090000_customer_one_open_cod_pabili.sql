-- F1.2 / ADR-033 — a new customer has one open cash-on-delivery Pabili at a time.
--
--   customer_order_gate   as in 20251206100000_customer_starter_cap.sql, plus: while the customer is still new
--       (fewer than new_customer_until_delivered delivered errands), a `rider_fronts_cod` Pabili is refused when
--       they already have one open. The cap stays per errand (PHASE1_LOCKED); this stops a new account from
--       placing several at the cap at once, each fronted by a different rider. Pay-the-store and Padeliver are
--       not limited. The amount check runs first, so an over-cap order still gets the cap message.
--
--   Two orders sent at once: the gate takes a per-customer advisory lock (held to commit) before it looks for an
--   open order, so the second waits and then sees the first. The gate is now volatile (it takes the lock).
--   Its callers, create_errand_v2 and create_errand, are unchanged.

set local lock_timeout = '5s';

create or replace function public.customer_order_gate(
  p_customer_id uuid,
  p_kind text,
  p_settlement_mode text,
  p_goods_centavos bigint
)
returns bigint
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_cap bigint;
  v_until int;
  v_delivered int;
  v_cap_text text;
begin
  if exists (
    select 1 from public.profiles as p
    where p.id = p_customer_id and p.customer_status = 'suspended'
  ) then
    raise exception 'Your account is on hold. Contact Norte support.';
  end if;

  -- Nothing verifies a prefund yet (F6.2) and door settlement collects no goods
  -- on this mode, so a rider who bought the goods would never be repaid. Refused
  -- for every customer, new or not, until F6.2 lands.
  if p_settlement_mode = 'customer_prefund_rider' then
    raise exception 'This payment option isn''t available yet.';
  end if;

  if p_kind is distinct from 'pabili' or p_settlement_mode is distinct from 'rider_fronts_cod' then
    return null;
  end if;

  select s.new_customer_goods_cap_centavos, s.new_customer_until_delivered
  into v_cap, v_until
  from public.payment_settings as s
  where s.id;

  if v_cap is null or coalesce(v_until, 0) = 0 then
    return null;
  end if;

  -- Stops counting at v_until: a long history costs no more than a new one.
  select count(*)::int into v_delivered
  from (
    select 1 from public.errands as e
    where e.customer_id = p_customer_id and e.status = 'delivered'
    limit v_until
  ) as d;

  if v_delivered >= v_until then
    return null;
  end if;

  if coalesce(p_goods_centavos, 0) > v_cap then
    -- Whole pesos print without decimals ("₱300"), others with two ("₱300.50").
    v_cap_text := '₱' || case
      when v_cap % 100 = 0 then to_char(v_cap / 100, 'FM999,999,990')
      else to_char(v_cap / 100.0, 'FM999,999,990.00')
    end;
    raise exception 'New customers can order up to % of items with cash on delivery until % % delivered. Choose ''I''ll pay the store myself'' to order more.',
      v_cap_text,
      v_until,
      case when v_until = 1 then 'errand is' else 'errands are' end;
  end if;

  -- One open COD Pabili while new. The lock makes a second order sent at the same time wait for the first.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('customer_order:' || p_customer_id::text, 0));
  if exists (
    select 1 from public.errands as e
    where e.customer_id = p_customer_id
      and e.kind = 'pabili'
      and e.settlement_mode = 'rider_fronts_cod'
      and e.status in ('awaiting_rider', 'awaiting_confirm', 'confirmed', 'purchasing', 'picking_up', 'in_transit')
  ) then
    raise exception 'New customers can have one cash on delivery order at a time until % % delivered. Wait for your current order, or choose ''I''ll pay the store myself''.',
      v_until,
      case when v_until = 1 then 'errand is' else 'errands are' end;
  end if;

  return v_cap;
end;
$$;

revoke all on function public.customer_order_gate(uuid, text, text, bigint)
  from public, anon, authenticated, service_role;
