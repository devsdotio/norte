-- F9.1 / ADR-039 — a voucher's life on an errand: previewed on the quote, reserved when the errand is created,
-- spent at delivery (the rider collects the fee minus the discount; Norte adds the discount as `promo` credit), and
-- released on cancel. Triggers instead of copies of quote_delivery / create_errand_v2, so every create, settle and
-- cancel path is covered without touching them.
--
--   delivery_quotes_voucher_preview   BEFORE INSERT on customer quotes: best usable voucher for the quoted fee
--   errands_voucher_reserve           AFTER INSERT on errands: reserves exactly the quoted voucher, or refuses
--   errands_voucher_lifecycle         AFTER UPDATE OF status: delivered → counted check + spend + promo credit;
--                                     cancelled → release
--   errand_voucher_discount           the reserved voucher's discount on the errand's current fee (settle + trigger)
--   settle_errand_at_door             as in 20251228090000, plus: amount due subtracts the discount; settlement
--                                     records it; commission stays 12% of the full fee
--   rider_errand_discount             the errand's rider reads the discount (job offer / door screen)

set local lock_timeout = '5s';

alter table public.delivery_quotes
  add column if not exists voucher_id uuid references public.customer_vouchers (id) on delete set null,
  add column if not exists discount_centavos bigint not null default 0 check (discount_centavos >= 0);
alter table public.errand_settlements
  add column if not exists discount_centavos bigint not null default 0 check (discount_centavos >= 0);

-- ---------------------------------------------------------------------------
-- 1. Discount on an errand (one formula for settle and spend)
-- ---------------------------------------------------------------------------
create or replace function public.errand_voucher_discount(p_errand_id uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select public.voucher_discount(e.delivery_fee_centavos, v.face_centavos, v.percent_off)
    from public.customer_vouchers as v
    join public.errands as e on e.id = v.errand_id
    where v.errand_id = p_errand_id and v.status = 'reserved'
  ), 0);
$$;

create or replace function public.rider_errand_discount(p_errand_id uuid)
returns bigint
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.errands as e where e.id = p_errand_id and e.rider_id = auth.uid()) then
    return 0;
  end if;
  return coalesce((
    select coalesce(v.applied_centavos, public.errand_voucher_discount(p_errand_id))
    from public.customer_vouchers as v
    where v.errand_id = p_errand_id and v.status in ('reserved', 'spent')
  ), 0);
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Quote preview
-- ---------------------------------------------------------------------------
create or replace function public.delivery_quotes_voucher_preview()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.rider_id is not null then
    return new;
  end if;
  select v.id, public.voucher_discount(new.fee_centavos, v.face_centavos, v.percent_off)
  into new.voucher_id, new.discount_centavos
  from public.customer_vouchers as v
  where v.customer_id = new.customer_id and v.status = 'issued' and v.expires_at > now()
  order by public.voucher_discount(new.fee_centavos, v.face_centavos, v.percent_off) desc, v.expires_at, v.id
  limit 1;
  if coalesce(new.discount_centavos, 0) = 0 then
    new.voucher_id := null;
    new.discount_centavos := 0;
  end if;
  return new;
end;
$$;

drop trigger if exists delivery_quotes_voucher_preview on public.delivery_quotes;
create trigger delivery_quotes_voucher_preview
  before insert on public.delivery_quotes
  for each row execute function public.delivery_quotes_voucher_preview();

-- ---------------------------------------------------------------------------
-- 3. Reserve on create
-- ---------------------------------------------------------------------------
create or replace function public.errands_voucher_reserve()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_voucher uuid;
begin
  select q.voucher_id into v_voucher from public.delivery_quotes as q where q.id = new.quote_id;
  if v_voucher is null then
    return null;
  end if;
  -- The guard is the lock: a voucher already reserved, spent, expired or voided matches no row.
  update public.customer_vouchers
  set status = 'reserved', errand_id = new.id, reserved_at = now()
  where id = v_voucher and customer_id = new.customer_id and status = 'issued' and expires_at > now();
  if not found then
    raise exception 'Your promo changed, please check the fee again' using errcode = 'P0001';
  end if;
  return null;
end;
$$;

drop trigger if exists errands_voucher_reserve on public.errands;
create trigger errands_voucher_reserve
  after insert on public.errands
  for each row when (new.quote_id is not null)
  execute function public.errands_voucher_reserve();

-- ---------------------------------------------------------------------------
-- 4. Spend on delivery, release on cancel
-- ---------------------------------------------------------------------------
create or replace function public.errands_voucher_lifecycle()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_voucher public.customer_vouchers;
  v_rules public.reward_rules;
  v_applied bigint;
  v_goods bigint;
  v_counted boolean;
begin
  if new.status = 'delivered' and old.status <> 'delivered' then
    select * into v_voucher from public.customer_vouchers as v
    where v.errand_id = new.id and v.status = 'reserved' for update;
    if v_voucher.id is not null then
      v_applied := public.voucher_discount(new.delivery_fee_centavos, v_voucher.face_centavos, v_voucher.percent_off);
      update public.customer_vouchers
      set status = 'spent', applied_centavos = v_applied, spent_at = now()
      where id = v_voucher.id;
      update public.reward_budget_months
      set committed_centavos = greatest(0, committed_centavos - v_voucher.face_centavos),
          spent_centavos = spent_centavos + v_applied, updated_at = now()
      where month = v_voucher.budget_month;
      -- Norte pays the discount (ADR-039); nobody pays themselves.
      if v_applied > 0 and new.rider_id is not null and new.rider_id <> new.customer_id then
        insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, job_kind, job_id, reason)
        values (new.rider_id, 'promo', v_applied, 'errand', new.id, 'Customer voucher paid by Norte');
      end if;
    end if;

    -- Counted errand (ADR-039 §6): set once; only counted errands earn vouchers.
    if new.reward_counted is null then
      -- Two deliveries for one customer settling at once would each miss the other's count (every 10th issued twice,
      -- pair limit passed): serialise the count per customer until commit (RLS review 2026-12-21).
      perform pg_advisory_xact_lock(hashtextextended('reward_count:' || new.customer_id::text, 0));
      v_rules := public.zone_reward_rules(new.zone_id);
      select coalesce((select r.goods_total_centavos from public.errand_receipts as r where r.errand_id = new.id),
                      new.estimated_goods_centavos)
      into v_goods;
      v_counted := v_rules.id is not null
        and new.rider_id is not null and new.rider_id <> new.customer_id
        and exists (select 1 from public.job_proofs as jp
                    where jp.job_kind = 'errand' and jp.job_id = new.id and jp.kind = 'dropoff')
        and (new.kind = 'padeliver' or v_goods >= v_rules.min_goods_centavos)
        and not exists (select 1 from public.profiles as p where p.id = new.customer_id and p.customer_status = 'suspended')
        and not exists (select 1 from public.rider_profiles as rp where rp.profile_id = new.rider_id and rp.kyc_status = 'suspended')
        and (select count(*) from public.errands as e
             where e.customer_id = new.customer_id and e.rider_id = new.rider_id and e.reward_counted
               and e.id <> new.id
               and (e.status_changed_at at time zone 'Asia/Manila')::date = (now() at time zone 'Asia/Manila')::date)
            < v_rules.pair_daily_limit;
      update public.errands set reward_counted = coalesce(v_counted, false) where id = new.id;
      if v_counted then
        perform public.voucher_on_counted_delivery(new.id);
      end if;
    end if;

  elsif new.status = 'cancelled' and old.status not in ('delivered', 'cancelled') then
    update public.customer_vouchers
    set status = 'issued', errand_id = null, reserved_at = null, released_at = now()
    where errand_id = new.id and status = 'reserved';
  end if;
  return null;
end;
$$;

drop trigger if exists errands_voucher_lifecycle on public.errands;
create trigger errands_voucher_lifecycle
  after update of status on public.errands
  for each row when (new.status is distinct from old.status)
  execute function public.errands_voucher_lifecycle();

-- ---------------------------------------------------------------------------
-- 5. Door settlement: 20251228090000's body; the customer pays the fee minus the discount
-- ---------------------------------------------------------------------------
create or replace function public.settle_errand_at_door(
  p_errand_id uuid,
  p_rider_id uuid,
  p_cash_collected_centavos bigint,
  p_without_code boolean
)
returns public.errands
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.errands;
  v_receipt_id uuid;
  v_goods bigint := 0;
  -- Tips are not recorded (20251219090000): change is cash collected minus the amount due.
  v_tip bigint := 0;
  v_due bigint;
  v_commission bigint;
  v_discount bigint;
  v_from text;
  v_hold bigint;
begin
  if p_rider_id is null then
    raise exception 'not authenticated';
  end if;

  select * into v_row
  from public.errands
  where id = p_errand_id and rider_id = p_rider_id
  for update;

  if not found then
    raise exception 'errand not found';
  end if;

  if v_row.status != 'in_transit' then
    raise exception 'errand not in transit';
  end if;

  if p_cash_collected_centavos is null or p_cash_collected_centavos < 0 then
    raise exception 'cash collected required';
  end if;

  -- ADR-031: a drop-off photo before the door payment (both kinds).
  if not exists (
    select 1 from public.job_proofs as jp
    where jp.job_kind = 'errand' and jp.job_id = p_errand_id and jp.kind = 'dropoff'
      and jp.rider_id = p_rider_id
  ) then
    raise exception 'Take the drop-off photo before you collect payment.';
  end if;

  -- ADR-050: a high-value order needs the customer's code checked (the fallback passes p_without_code after its own
  -- wait rule). A missing code row (errand older than codes) only goes through the fallback too.
  if not p_without_code
    and public.errand_needs_handoff_code(p_errand_id)
    and not exists (
      select 1 from public.errand_handoff_codes as c
      where c.errand_id = p_errand_id and c.verified_at is not null
    ) then
    raise exception 'handoff_code_required' using errcode = 'P0001';
  end if;

  if v_row.kind = 'pabili' and v_row.settlement_mode = 'rider_fronts_cod' then
    select r.id, r.goods_total_centavos
    into v_receipt_id, v_goods
    from public.errand_receipts as r
    where r.errand_id = p_errand_id;

    if v_receipt_id is null then
      raise exception 'receipt required before settlement';
    end if;
  end if;

  -- F9.1: the voucher comes off the delivery fee; the lifecycle trigger pays it to the rider as promo credit.
  v_discount := public.errand_voucher_discount(p_errand_id);
  -- ADR-029: the Pabili service fee is collected at the door, 100% to the rider.
  v_due := v_goods + v_row.delivery_fee_centavos - v_discount + v_row.service_fee_centavos + v_tip;
  -- Pilot commission: 12% of the full delivery fee, discount or not (ADR-039).
  v_commission := public.commission_for_delivery_fee(v_row.delivery_fee_centavos);

  if p_cash_collected_centavos < v_due then
    raise exception 'cash collected is below the amount due';
  end if;

  insert into public.errand_settlements (
    errand_id,
    rider_id,
    customer_id,
    receipt_id,
    goods_centavos,
    delivery_fee_centavos,
    service_fee_centavos,
    tip_centavos,
    commission_centavos,
    cash_collected_centavos,
    change_centavos,
    discount_centavos
  )
  values (
    p_errand_id,
    p_rider_id,
    v_row.customer_id,
    v_receipt_id,
    v_goods,
    v_row.delivery_fee_centavos,
    v_row.service_fee_centavos,
    v_tip,
    v_commission,
    p_cash_collected_centavos,
    p_cash_collected_centavos - v_due,
    v_discount
  );

  v_from := v_row.status;

  update public.errands
  set
    status = 'delivered',
    updated_at = now()
  where id = p_errand_id
  returning * into v_row;

  perform public.release_errand_float(p_errand_id);

  -- ADR-028 (after the float, same lock order as accept / cancel): the hold becomes the charge (release + commission). An errand
  -- accepted before credit existed has no hold and is not charged.
  v_hold := public.credit_release_job_hold('errand', p_errand_id, p_rider_id);
  if v_hold > 0 and v_commission > 0 then
    insert into public.rider_credit_ledger (rider_id, entry, amount_centavos, job_kind, job_id, actor_id)
    values (p_rider_id, 'commission', -v_commission, 'errand', p_errand_id, p_rider_id);
  end if;
  select * into v_row from public.errands where id = p_errand_id;

  perform public.log_errand_status_event(p_errand_id, v_from, 'delivered', p_rider_id);
  return v_row;
end;
$$;

comment on function public.settle_errand_at_door(uuid, uuid, bigint, boolean) is
  'Internal: door settlement for rider_settle_errand and rider_settle_without_code. Not callable by clients.';

revoke all on function public.settle_errand_at_door(uuid, uuid, bigint, boolean) from public, anon, authenticated, service_role;
revoke all on function public.errand_voucher_discount(uuid) from public, anon, authenticated, service_role;
revoke all on function public.delivery_quotes_voucher_preview() from public, anon, authenticated, service_role;
revoke all on function public.errands_voucher_reserve() from public, anon, authenticated, service_role;
revoke all on function public.errands_voucher_lifecycle() from public, anon, authenticated, service_role;
revoke all on function public.rider_errand_discount(uuid) from public, anon;
grant execute on function public.rider_errand_discount(uuid) to authenticated;
