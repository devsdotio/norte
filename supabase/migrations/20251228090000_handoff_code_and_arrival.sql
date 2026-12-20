-- Pabili flow v3, PR 3 (spec 2026-12-19-pabili-flow-v3-design.md §4.5–§5; ADR-050, ADR-051).
--
-- ADR-051 "I'm here":
--   errands.arrived_dropoff_at / arrived_dropoff_point   set once by rider_arrive_dropoff, within 200 m of the
--       drop-off pin (PHASE1_BOGO.dropoffArrivalMeters). No new errand status: "at the door" is in_transit + arrived.
--   push kind 'rider_arrived' to the customer. The push never carries the code.
--
-- ADR-050 handoff code:
--   errand_handoff_codes   one random 4-digit code per errand, made on insert. Only the errand's customer can read
--       it; the rider never receives it. The rider types what the customer says into rider_check_handoff_code,
--       which counts wrong tries and locks the code after 5 (PHASE1_BOGO.handoffCodeMaxTries). A wrong try is
--       returned, not raised, so the count is kept.
--   Only on high-value orders (decided 2026-12-20): a rider-fronted Pabili whose receipt goods are at least
--       payment_settings.handoff_code_min_goods_centavos. Null (the default) = never; ops sets the amount in Settings
--       once riders have the app build that checks codes. Every other drop-off is "I'm here" + photo, like before.
--
-- Fallbacks (§4.6), 5 minutes after arrival (PHASE1_BOGO.handoffFallbackWaitMinutes) or at once when the code is
-- locked:
--   rider_settle_without_code   "Left with someone else": settles as usual (drop-off photo, full cash) and opens a
--       handoff review for ops with who received it.
--   rider_flag_handoff_problem  "Customer not here" (needs a chat message from the rider on this errand first) or
--       "Customer refused": the errand stays open; ops resolves it with the tools that exist (cancel with a case to
--       settle, customer_at_fault, suspension).
--   errand_handoff_reviews   those reports. Ops-only for the customer; the rider reads their own. Ops closes one with
--       admin_resolve_handoff_review.
--
-- Where the items were bought (§4.3):
--   rider_submit_receipt gains optional p_lng / p_lat, stored as errands.purchase_point when the point is valid and
--   in or near the zone. A bad or missing point never blocks a receipt. The 5-argument version is replaced by one
--   with two more defaulted arguments, so installed builds keep calling it unchanged.
--
-- rider_settle_errand keeps its signature. Its body moves into settle_errand_at_door (internal), shared with the
-- "left with someone else" fallback; the only new rule is the code check behind the switch.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. Columns and the ops amount
-- ---------------------------------------------------------------------------
alter table public.errands
  add column if not exists arrived_dropoff_at timestamptz,
  add column if not exists arrived_dropoff_point extensions.geography(Point, 4326),
  add column if not exists purchase_point extensions.geography(Point, 4326);

comment on column public.errands.arrived_dropoff_at is
  'ADR-051: when the rider tapped "I''m here" within 200 m of the drop-off pin. Set once by rider_arrive_dropoff.';
comment on column public.errands.arrived_dropoff_point is
  'ADR-051: where the rider was when they tapped "I''m here".';
comment on column public.errands.purchase_point is
  'Spec 2026-12-19 §4.3: where the rider was when they submitted the receipt (where the items were bought), for disputes.';

alter table public.payment_settings
  add column if not exists handoff_code_min_goods_centavos bigint
    check (handoff_code_min_goods_centavos is null or handoff_code_min_goods_centavos > 0);

comment on column public.payment_settings.handoff_code_min_goods_centavos is
  'ADR-050: a rider-fronted Pabili with receipt goods at or above this needs the customer''s handoff code (or a fallback) to settle. Null = never.';

-- ---------------------------------------------------------------------------
-- 2. Handoff codes
-- ---------------------------------------------------------------------------
create table if not exists public.errand_handoff_codes (
  errand_id uuid primary key references public.errands (id) on delete cascade,
  code text not null check (code ~ '^[0-9]{4}$'),
  wrong_tries smallint not null default 0 check (wrong_tries between 0 and 5),
  locked_at timestamptz,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

comment on table public.errand_handoff_codes is
  'ADR-050: the 4-digit code the customer gives the rider at the door. Readable only by the errand''s customer; written only by the insert trigger and rider_check_handoff_code.';

alter table public.errand_handoff_codes enable row level security;

drop policy if exists errand_handoff_codes_select_customer on public.errand_handoff_codes;
create policy errand_handoff_codes_select_customer on public.errand_handoff_codes
  for select to authenticated
  using (exists (
    select 1 from public.errands as e
    where e.id = errand_handoff_codes.errand_id and e.customer_id = (select auth.uid())
  ));

revoke all on table public.errand_handoff_codes from public, anon, authenticated;
grant select on table public.errand_handoff_codes to authenticated;
-- web-admin never needs the code; ops sees whether it was checked through the errand's review rows.
revoke all on table public.errand_handoff_codes from service_role;

-- A 4-digit code from gen_random_uuid() (a strong random source, unlike random()). The first 8 hex digits of a v4
-- UUID are random: 32 bits mod 10000 has a bias under 0.0003%.
create or replace function public.new_handoff_code()
returns text
language sql
volatile
set search_path = ''
as $$
  select lpad(((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint) % 10000)::text, 4, '0');
$$;

revoke all on function public.new_handoff_code() from public, anon, authenticated, service_role;

create or replace function public.errands_make_handoff_code()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.errand_handoff_codes (errand_id, code)
  values (new.id, public.new_handoff_code())
  on conflict (errand_id) do nothing;
  return null;
end;
$$;

revoke all on function public.errands_make_handoff_code() from public, anon, authenticated, service_role;

drop trigger if exists errands_handoff_code on public.errands;
create trigger errands_handoff_code
  after insert on public.errands
  for each row execute function public.errands_make_handoff_code();

-- Errands already open get a code too, so the switch can apply to them.
insert into public.errand_handoff_codes (errand_id, code)
select e.id, public.new_handoff_code()
from public.errands as e
where e.status not in ('delivered', 'cancelled')
on conflict (errand_id) do nothing;

-- ---------------------------------------------------------------------------
-- 3. Handoff reviews (ops)
-- ---------------------------------------------------------------------------
create table if not exists public.errand_handoff_reviews (
  id uuid primary key default gen_random_uuid(),
  errand_id uuid not null references public.errands (id) on delete cascade,
  rider_id uuid not null references public.rider_profiles (profile_id) on delete cascade,
  customer_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('left_with_someone', 'customer_absent', 'customer_refused')),
  received_by text check (received_by is null or (char_length(received_by) between 1 and 80 and received_by = btrim(received_by))),
  note text check (note is null or (char_length(note) between 1 and 300 and note = btrim(note))),
  -- Whether the code was locked by wrong tries when the rider used the fallback.
  code_locked boolean not null default false,
  status text not null default 'open' check (status in ('open', 'resolved')),
  resolution_note text check (resolution_note is null or char_length(resolution_note) <= 500),
  resolved_by uuid references public.profiles (id),
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  constraint errand_handoff_reviews_received_by_needed check (kind <> 'left_with_someone' or received_by is not null),
  constraint errand_handoff_reviews_note_needed check (kind <> 'customer_refused' or note is not null)
);

comment on table public.errand_handoff_reviews is
  'Spec §4.6: a rider finished or stopped at the door without the handoff code. Ops reviews it. Written only by rider_settle_without_code / rider_flag_handoff_problem; closed by admin_resolve_handoff_review.';

-- Ops' list: open reviews, newest first. A rider's own, for the app.
create index if not exists errand_handoff_reviews_open_idx on public.errand_handoff_reviews (created_at desc) where status = 'open';
create index if not exists errand_handoff_reviews_errand_idx on public.errand_handoff_reviews (errand_id);
create index if not exists errand_handoff_reviews_rider_idx on public.errand_handoff_reviews (rider_id, created_at desc);

alter table public.errand_handoff_reviews enable row level security;

drop policy if exists errand_handoff_reviews_select_rider on public.errand_handoff_reviews;
create policy errand_handoff_reviews_select_rider on public.errand_handoff_reviews
  for select to authenticated
  using (rider_id = (select auth.uid()));

revoke all on table public.errand_handoff_reviews from public, anon, authenticated;
grant select (id, errand_id, rider_id, kind, received_by, note, code_locked, status, created_at)
  on table public.errand_handoff_reviews to authenticated;
revoke insert, update, delete, truncate on table public.errand_handoff_reviews from service_role;
grant select on table public.errand_handoff_reviews to service_role;

-- ---------------------------------------------------------------------------
-- 4. Push kind 'rider_arrived' (must match packages/shared/src/domain/push.ts)
-- ---------------------------------------------------------------------------
alter table public.push_outbox drop constraint push_outbox_kind_check;
alter table public.push_outbox add constraint push_outbox_kind_check check (kind in (
  'job_picked', 'job_cancelled', 'topup_approved', 'topup_rejected',
  'kyc_approved', 'kyc_resubmit', 'kyc_rejected', 'budget_answer',
  'rider_accepted', 'rider_unavailable', 'shopping', 'picking_up', 'on_the_way', 'delivered', 'errand_cancelled',
  'budget_request',
  'message',
  'rider_arrived'
));

-- ---------------------------------------------------------------------------
-- 5. rider_arrive_dropoff (ADR-051)
-- ---------------------------------------------------------------------------
create or replace function public.rider_arrive_dropoff(
  p_errand_id uuid,
  p_lng double precision,
  p_lat double precision
)
returns public.errands
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
  v_row public.errands;
  v_point extensions.geography;
  v_meters double precision;
begin
  if v_rider_id is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  select * into v_row
  from public.errands
  where id = p_errand_id and rider_id = v_rider_id
  for update;

  if not found then
    raise exception 'errand not found';
  end if;

  if v_row.status <> 'in_transit' then
    raise exception 'errand not in transit';
  end if;

  -- Tapped twice (or retried after a lost reply): the first arrival stands.
  if v_row.arrived_dropoff_at is not null then
    return v_row;
  end if;

  v_point := public.rider_checked_point(v_row.zone_id, p_lng, p_lat);

  -- PHASE1_BOGO.dropoffArrivalMeters. The app reads the number from this message ("too_far:<meters>"). An errand
  -- from before drop-off pins (20251204100000) has nothing to measure against: its arrival is recorded unchecked.
  -- So is one whose rider has an open report that the drop-off pin is wrong (ADR-031): they are at the real door,
  -- away from the pin, and ops reviews that report. Not on an order that needs the code (ADR-050): there a report
  -- filed from anywhere would open the no-code fallback away from the door. The point is still kept.
  v_meters := extensions.ST_Distance(v_point, v_row.dropoff_location);
  if v_meters is not null and v_meters > 200
    and (
      public.errand_needs_handoff_code(p_errand_id)
      or not exists (
        select 1 from public.job_pin_reports as r
        where r.job_kind = 'errand' and r.job_id = p_errand_id and r.pin = 'dropoff' and r.rider_id = v_rider_id
          and r.status = 'open'
      )
    ) then
    raise exception 'too_far:%', round(v_meters)::bigint using errcode = 'P0001';
  end if;

  update public.errands
  set arrived_dropoff_at = now(),
      arrived_dropoff_point = v_point,
      updated_at = now()
  where id = p_errand_id
  returning * into v_row;

  perform public.push_enqueue(v_row.customer_id, 'rider_arrived',
    jsonb_build_object('errandId', v_row.id, 'errandKind', v_row.kind));

  return v_row;
end;
$$;

comment on function public.rider_arrive_dropoff(uuid, double precision, double precision) is
  'ADR-051: the errand''s rider is at the door: within 200 m of the drop-off pin, while in transit. Once; tells the customer (no code in the push).';

revoke all on function public.rider_arrive_dropoff(uuid, double precision, double precision) from public, anon;
grant execute on function public.rider_arrive_dropoff(uuid, double precision, double precision) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. rider_check_handoff_code (ADR-050)
-- ---------------------------------------------------------------------------
-- Returns {ok, tries_left, locked}. A wrong code is an answer, not an error, so its count is kept.
create or replace function public.rider_check_handoff_code(p_errand_id uuid, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
  v_row public.errands;
  v_code public.errand_handoff_codes;
  v_input text := btrim(coalesce(p_code, ''));
begin
  if v_rider_id is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  if v_input !~ '^[0-9]{4}$' then
    raise exception 'Enter the 4-digit code.' using errcode = '22023';
  end if;

  select * into v_row
  from public.errands
  where id = p_errand_id and rider_id = v_rider_id;

  if not found then
    raise exception 'errand not found';
  end if;

  if v_row.status <> 'in_transit' then
    raise exception 'errand not in transit';
  end if;

  -- Only at the door: no guessing from across town.
  if v_row.arrived_dropoff_at is null then
    raise exception 'Tap "I''m here" at the drop-off first.' using errcode = 'P0001';
  end if;

  select * into v_code
  from public.errand_handoff_codes
  where errand_id = p_errand_id
  for update;

  if not found then
    raise exception 'This errand has no handoff code. Use "Can''t get the code?".';
  end if;

  if v_code.verified_at is not null then
    return jsonb_build_object('ok', true, 'tries_left', 5 - v_code.wrong_tries, 'locked', false);
  end if;

  if v_code.locked_at is not null then
    return jsonb_build_object('ok', false, 'tries_left', 0, 'locked', true);
  end if;

  if v_input = v_code.code then
    update public.errand_handoff_codes set verified_at = now() where errand_id = p_errand_id;
    return jsonb_build_object('ok', true, 'tries_left', 5 - v_code.wrong_tries, 'locked', false);
  end if;

  -- PHASE1_BOGO.handoffCodeMaxTries.
  update public.errand_handoff_codes
  set wrong_tries = wrong_tries + 1,
      locked_at = case when wrong_tries + 1 >= 5 then now() else null end
  where errand_id = p_errand_id
  returning * into v_code;

  return jsonb_build_object('ok', false, 'tries_left', 5 - v_code.wrong_tries, 'locked', v_code.locked_at is not null);
end;
$$;

comment on function public.rider_check_handoff_code(uuid, text) is
  'ADR-050: the errand''s rider, at the door, checks the code the customer gave. 5 wrong tries lock it (then only the fallback).';

revoke all on function public.rider_check_handoff_code(uuid, text) from public, anon;
grant execute on function public.rider_check_handoff_code(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Door settlement: rider_settle_errand's body (20251219090000) as an internal function, plus the code rule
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

  -- ADR-029: the Pabili service fee is collected at the door, 100% to the rider.
  v_due := v_goods + v_row.delivery_fee_centavos + v_row.service_fee_centavos + v_tip;
  -- Pilot commission: 12% of delivery fee only (PHASE1_LOCKED.md).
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
    change_centavos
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
    p_cash_collected_centavos - v_due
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

create or replace function public.rider_settle_errand(
  p_errand_id uuid,
  p_cash_collected_centavos bigint,
  p_tip_centavos bigint default 0
)
returns public.errands
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- p_tip_centavos stays so older apps still settle; it is ignored (20251219090000).
  return public.settle_errand_at_door(p_errand_id, auth.uid(), p_cash_collected_centavos, false);
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Fallbacks (§4.6)
-- ---------------------------------------------------------------------------
-- The fallback wait: 5 minutes after arrival (PHASE1_BOGO.handoffFallbackWaitMinutes), or at once when the code is
-- locked. Raises what the rider can act on; returns whether the code was locked. Internal.
create or replace function public.handoff_fallback_check(p_row public.errands)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_locked boolean;
begin
  if p_row.status <> 'in_transit' then
    raise exception 'errand not in transit';
  end if;
  if p_row.arrived_dropoff_at is null then
    raise exception 'Tap "I''m here" at the drop-off first.' using errcode = 'P0001';
  end if;

  select c.locked_at is not null into v_locked
  from public.errand_handoff_codes as c where c.errand_id = p_row.id;
  v_locked := coalesce(v_locked, false);

  -- A locked code still waits the 5 minutes: five quick wrong tries must not be a shortcut past the wait.
  if p_row.arrived_dropoff_at > now() - interval '5 minutes' then
    raise exception 'fallback_not_yet:%', extract(epoch from (p_row.arrived_dropoff_at + interval '5 minutes' - now()))::bigint
      using errcode = 'P0001';
  end if;
  return v_locked;
end;
$$;

revoke all on function public.handoff_fallback_check(public.errands) from public, anon, authenticated, service_role;

-- "Left with someone else": settles as usual and opens a review.
create or replace function public.rider_settle_without_code(
  p_errand_id uuid,
  p_cash_collected_centavos bigint,
  p_received_by text,
  p_note text default null
)
returns public.errands
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
  v_row public.errands;
  v_received_by text := nullif(btrim(coalesce(p_received_by, '')), '');
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_locked boolean;
begin
  if v_rider_id is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if v_received_by is null then
    raise exception 'Say who received the items.' using errcode = '22023';
  end if;
  if char_length(v_received_by) > 80 then
    raise exception 'Keep who received it under 80 characters.' using errcode = '22023';
  end if;
  if v_note is not null and char_length(v_note) > 300 then
    raise exception 'Keep the note under 300 characters.' using errcode = '22023';
  end if;

  select * into v_row
  from public.errands
  where id = p_errand_id and rider_id = v_rider_id
  for update;
  if not found then
    raise exception 'errand not found';
  end if;

  v_locked := public.handoff_fallback_check(v_row);

  v_row := public.settle_errand_at_door(p_errand_id, v_rider_id, p_cash_collected_centavos, true);

  insert into public.errand_handoff_reviews (errand_id, rider_id, customer_id, kind, received_by, note, code_locked)
  values (p_errand_id, v_rider_id, v_row.customer_id, 'left_with_someone', v_received_by, v_note, v_locked);

  return v_row;
end;
$$;

comment on function public.rider_settle_without_code(uuid, bigint, text, text) is
  'Spec §4.6: the items were left with someone else at the drop-off. 5 minutes after arrival (or a locked code): settles as usual and opens a handoff review for ops.';

revoke all on function public.rider_settle_without_code(uuid, bigint, text, text) from public, anon;
grant execute on function public.rider_settle_without_code(uuid, bigint, text, text) to authenticated;

-- "Customer not here" / "Customer refused": the errand stays open and ops decides.
create or replace function public.rider_flag_handoff_problem(
  p_errand_id uuid,
  p_kind text,
  p_note text default null
)
returns public.errand_handoff_reviews
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
  v_row public.errands;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_locked boolean;
  v_review public.errand_handoff_reviews;
begin
  if v_rider_id is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('customer_absent', 'customer_refused') then
    raise exception 'Choose what happened.' using errcode = '22023';
  end if;
  if p_kind = 'customer_refused' and v_note is null then
    raise exception 'Say what the customer said.' using errcode = '22023';
  end if;
  if v_note is not null and char_length(v_note) > 300 then
    raise exception 'Keep the note under 300 characters.' using errcode = '22023';
  end if;

  select * into v_row
  from public.errands
  where id = p_errand_id and rider_id = v_rider_id
  for update;
  if not found then
    raise exception 'errand not found';
  end if;

  v_locked := public.handoff_fallback_check(v_row);

  -- The photo at the door is the record that the rider was there with the items.
  if not exists (
    select 1 from public.job_proofs as jp
    where jp.job_kind = 'errand' and jp.job_id = p_errand_id and jp.kind = 'dropoff' and jp.rider_id = v_rider_id
  ) then
    raise exception 'Take a photo of the items at the drop-off first.' using errcode = 'P0001';
  end if;

  -- "Not here": the rider tried to reach the customer through Norte first (a message on this errand).
  if p_kind = 'customer_absent' and not exists (
    select 1 from public.errand_messages as m where m.errand_id = p_errand_id and m.sender_id = v_rider_id
  ) then
    raise exception 'Message the customer in Norte first, then try again.' using errcode = 'P0001';
  end if;

  -- One open report of each kind per errand: a retry returns the first.
  select * into v_review
  from public.errand_handoff_reviews as r
  where r.errand_id = p_errand_id and r.kind = p_kind and r.status = 'open';
  if found then
    return v_review;
  end if;

  insert into public.errand_handoff_reviews (errand_id, rider_id, customer_id, kind, note, code_locked)
  values (p_errand_id, v_rider_id, v_row.customer_id, p_kind, v_note, v_locked)
  returning * into v_review;

  return v_review;
end;
$$;

comment on function public.rider_flag_handoff_problem(uuid, text, text) is
  'Spec §4.6: the customer is not at the drop-off or refused the order. 5 minutes after arrival (or a locked code): opens a handoff review; the errand stays open for ops.';

revoke all on function public.rider_flag_handoff_problem(uuid, text, text) from public, anon;
grant execute on function public.rider_flag_handoff_problem(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 9. Ops: close a review, set the amount from which orders need the code
-- ---------------------------------------------------------------------------
create or replace function public.admin_resolve_handoff_review(
  p_admin_id uuid,
  p_review_id uuid,
  p_note text default null
)
returns public.errand_handoff_reviews
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_review public.errand_handoff_reviews;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  perform public.assert_admin_actor(p_admin_id);

  if v_note is not null and char_length(v_note) > 500 then
    raise exception 'Keep the note under 500 characters.' using errcode = '22023';
  end if;

  select * into v_review from public.errand_handoff_reviews where id = p_review_id for update;
  if not found then
    raise exception 'review not found';
  end if;

  if p_admin_id in (v_review.rider_id, v_review.customer_id) then
    raise exception 'You cannot review an errand you are part of.' using errcode = '42501';
  end if;

  if v_review.status <> 'open' then
    raise exception 'This review is already closed. Refresh the page to see the latest.';
  end if;

  update public.errand_handoff_reviews
  set status = 'resolved', resolution_note = v_note, resolved_by = p_admin_id, resolved_at = now()
  where id = p_review_id
  returning * into v_review;

  return v_review;
end;
$$;

comment on function public.admin_resolve_handoff_review(uuid, uuid, text) is
  'Spec §4.6: ops closes a handoff review after acting with the existing tools. service_role only; the admin app passes the signed-in admin.';

revoke all on function public.admin_resolve_handoff_review(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.admin_resolve_handoff_review(uuid, uuid, text) to service_role;

create or replace function public.admin_set_handoff_code_min(p_admin_id uuid, p_min_goods_centavos bigint)
returns public.payment_settings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.payment_settings;
begin
  perform public.assert_admin_actor(p_admin_id);
  if p_min_goods_centavos is not null and p_min_goods_centavos <= 0 then
    raise exception 'Enter an amount above zero, or leave it blank for never.' using errcode = '22023';
  end if;

  update public.payment_settings
  set handoff_code_min_goods_centavos = p_min_goods_centavos,
      updated_by = p_admin_id,
      updated_at = now()
  where id
  returning * into v_row;

  return v_row;
end;
$$;

comment on function public.admin_set_handoff_code_min(uuid, bigint) is
  'ADR-050: ops sets the receipt goods amount from which a handoff code is needed (null = never). service_role only.';

revoke all on function public.admin_set_handoff_code_min(uuid, bigint) from public, anon, authenticated;
grant execute on function public.admin_set_handoff_code_min(uuid, bigint) to service_role;

-- Whether this errand needs the handoff code: a rider-fronted Pabili whose receipt goods reach the ops amount. Internal.
create or replace function public.errand_needs_handoff_code(p_errand_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select r.goods_total_centavos >= s.handoff_code_min_goods_centavos
    from public.errands as e
    join public.errand_receipts as r on r.errand_id = e.id
    cross join public.payment_settings as s
    where e.id = p_errand_id and s.id
      and e.kind = 'pabili' and e.settlement_mode = 'rider_fronts_cod'
      and s.handoff_code_min_goods_centavos is not null
  ), false);
$$;

revoke all on function public.errand_needs_handoff_code(uuid) from public, anon, authenticated, service_role;

-- The apps: whether to show the code step on this errand (rider) or the code (customer). Its two people only.
create or replace function public.handoff_code_needed(p_errand_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.errands as e
    where e.id = p_errand_id and (select auth.uid()) in (e.customer_id, e.rider_id)
  ) and public.errand_needs_handoff_code(p_errand_id);
$$;

revoke all on function public.handoff_code_needed(uuid) from public, anon;
grant execute on function public.handoff_code_needed(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 10. rider_submit_receipt with where the items were bought
-- ---------------------------------------------------------------------------
-- From 20251219090000 with p_lng / p_lat. The old 5-argument version is dropped: next to this one, a 5-argument call
-- would match both. Installed builds call it with 4 or 5 arguments, which this version still takes.
drop function if exists public.rider_submit_receipt(uuid, text, text, bigint, boolean);

create or replace function public.rider_submit_receipt(
  p_errand_id uuid,
  p_storage_path text,
  p_mime_type text,
  p_goods_total_centavos bigint,
  p_confirm_over_cap boolean default false,
  p_lng double precision default null,
  p_lat double precision default null
)
returns public.errands
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
  v_row public.errands;
  v_from text;
  v_over_cap boolean;
  v_object_mime text;
  v_point extensions.geography;
begin
  if v_rider_id is null then
    raise exception 'not authenticated';
  end if;

  select * into v_row
  from public.errands
  where id = p_errand_id and rider_id = v_rider_id
  for update;

  if not found then
    raise exception 'errand not found';
  end if;

  if v_row.kind != 'pabili' then
    raise exception 'receipts are only required for pabili';
  end if;

  if v_row.status != 'purchasing' then
    raise exception 'errand not in purchasing';
  end if;

  if p_goods_total_centavos is null or p_goods_total_centavos <= 0 then
    raise exception 'goods total required';
  end if;

  if p_storage_path is null
    or split_part(p_storage_path, '/', 1) != p_errand_id::text then
    raise exception 'receipt path must live under the errand folder';
  end if;

  if p_mime_type not in ('image/jpeg', 'image/jpg', 'image/png', 'image/webp') then
    raise exception 'unsupported receipt image type';
  end if;

  -- The rider's own upload must be in Storage, as rider_submit_dropoff_proof checks. The type stored is the one
  -- Storage recorded when present.
  select coalesce(o.metadata ->> 'mimetype', p_mime_type) into v_object_mime
  from storage.objects as o
  where o.bucket_id = 'errand-receipts' and o.name = p_storage_path and o.owner_id = v_rider_id::text;

  if not found then
    raise exception 'The receipt photo didn''t upload. Please take it again.';
  end if;

  if v_object_mime not in ('image/jpeg', 'image/jpg', 'image/png', 'image/webp') then
    raise exception 'unsupported receipt image type';
  end if;

  -- F1.2: more than the cap this errand was created under needs the rider's confirmation.
  v_over_cap := v_row.goods_cap_centavos is not null
    and p_goods_total_centavos > v_row.goods_cap_centavos;

  if v_over_cap and not coalesce(p_confirm_over_cap, false) then
    raise exception 'over_new_customer_cap' using errcode = 'P0001';
  end if;

  -- F6.5: above 110% of the budget, the customer (or ops) must have approved the total first.
  if v_row.settlement_mode != 'customer_paid_seller'
    and p_goods_total_centavos > public.errand_goods_limit_centavos(p_errand_id) then
    raise exception 'over_budget_needs_approval' using errcode = 'P0001';
  end if;

  -- Where the items were bought, when the phone sent a usable point. A bad point never blocks the receipt.
  if p_lng is not null and p_lat is not null then
    begin
      v_point := public.rider_checked_point(v_row.zone_id, p_lng, p_lat);
    exception when others then
      v_point := null;
    end;
  end if;

  insert into public.errand_receipts (
    errand_id,
    rider_id,
    storage_path,
    mime_type,
    goods_total_centavos
  )
  values (
    p_errand_id,
    v_rider_id,
    p_storage_path,
    v_object_mime,
    p_goods_total_centavos
  );

  v_from := v_row.status;

  update public.errands
  set
    status = 'in_transit',
    -- ADR-029: the service fee follows what was actually bought, never below the
    -- quoted fee, on the errand's own fare version (a low budget can't avoid it).
    service_fee_centavos = greatest(
      v_row.service_fee_centavos,
      coalesce((
        select public.service_fee_for_goods(f.service_fee_bands, p_goods_total_centavos)
        from public.zone_fare_config as f where f.id = v_row.fare_config_id
      ), 0)
    ),
    -- F1.2: when the rider confirmed a receipt over the new customer's cap.
    receipt_over_cap_confirmed_at = case
      when v_over_cap then now()
      else v_row.receipt_over_cap_confirmed_at
    end,
    purchase_point = coalesce(v_point, v_row.purchase_point),
    updated_at = now()
  where id = p_errand_id
  returning * into v_row;

  perform public.log_errand_status_event(p_errand_id, v_from, 'in_transit', v_rider_id);
  return v_row;
end;
$$;

revoke all on function public.rider_submit_receipt(uuid, text, text, bigint, boolean, double precision, double precision)
  from public, anon;
grant execute on function public.rider_submit_receipt(uuid, text, text, bigint, boolean, double precision, double precision)
  to authenticated;
