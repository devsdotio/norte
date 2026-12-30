# Payments, rider float & settlement modes

Canonical rules for **how money moves** on Norte. Code must use `SettlementMode` and float logic from `@norte/shared`.

## Product loop (reminder)

Customer creates an errand (fee quoted and locked) → **picks a rider** (or asks for the **fastest rider**, ADR-027, F2.8) → rider **confirms** (float is reserved; commission credit held, ADR-028) → rider fulfills (buy and/or pickup) → drop-off photo (planned, ADR-031) → customer pays per settlement mode below → commission is deducted from the rider's credit (planned; today it is only recorded).

## Three request kinds

| Kind | Brand name | Rider buys goods? | Typical settlement |
|------|------------|-------------------|--------------------|
| **Pabili** | Norte Pabili | Yes | Rider fronts cash *or* customer prefunds if over limit |
| **Padeliver** | Norte Padeliver | No (pickup only) | Delivery fee only at door |
| *(Phase 2)* | Sakay / Barkada | N/A | Transport fare (see `COMPLIANCE.md`) |

**Pabili** covers food, pharmacy, small grocery, palengke lists—anything the rider purchases on behalf of the customer.

## Three settlement modes

### 1. `rider_fronts_cod` (small Pabili)

**When:** Estimated goods cost ≤ rider’s **available float**, order is not flagged advance-payment, customer chooses (or system defaults to) standard Pabili.

**Flow:**

1. Rider carries physical cash (“cash on hand”).
2. Rider pays the store.
3. On delivery, customer pays **actual goods** (per receipt) + **delivery fee** (the quoted, distance-based fee locked on the errand — see "Delivery fee" below) + **service fee** (if the zone sets one, ADR-029), mostly in **cash**. Tips are not recorded (20251219090000): only the rider typed them and the customer never confirmed. Cash above the amount due is change, and the rider keeps what the customer tells them to keep. Norte's commission is not added to the customer's total; it comes out of the rider's prepaid credit (ADR-028, F6.3).
4. Rider uploads **receipt photo** before marking “purchased” (F2.5).

**Limits:** Rider cannot accept the job if `available_float < reserved_amount` (see Float).

### 2. `customer_prefund_rider` (large / custom Pabili)

**When any of:**

- Estimated goods **exceed** rider’s available float (after tier cap).
- Customer or rider marks **high-value** or **advance reservation** (custom cakes, deposits, etc.).
- Customer prefers cashless upfront.

**Flow options (implement both over time):**

- **A — Prefund rider:** Customer pays rider via **GCash/Maya/QRPh (PayMongo, ADR-066)** for the agreed goods amount *before* rider purchases (F6.2). **Not built:** the server refuses this option today, and ADR-013 still describes a manual GCash-proof flow — the plan is not decided.
- **B — Pay store directly** (built for Pabili, F2.4): Customer pays seller (GCash, bank, in-store); rider only coordinates pickup proof; settlement at door may be **delivery fee only** (similar to Padeliver for goods leg).

App must show required mode **before** rider confirms (F2.4).

### 3. `customer_paid_seller` (Padeliver)

**When:** Request type is **Padeliver**—customer already paid the seller online or will not require rider float for goods.

**Flow:**

1. Customer pins the pickup and drop-off, adds pickup details (order number, who to ask) and, optionally, a seller payment screenshot (from the gallery) and/or a note (`customer_attach_seller_proof`, editable until the rider heads to pickup).
2. Rider pickup → deliver (no purchase step).
3. Customer pays the **delivery fee** on arrival. No Pabili service fee.

No goods float is reserved on the rider, so a rider with ₱0 cash can take it; commission credit still applies (ADR-028).

## Rider cash on hand (float)

Separate from the **commission credit** (prepaid, ADR-028). Float is **working capital for Pabili**, not app balance.

| Concept | Meaning |
|---------|---------|
| `declared_cash_on_hand` | Amount rider says they have **right now** when online (updated at go-online or after ATM break). |
| `tier_cash_cap` | Max float allowed for verification tier (admin + zone config). |
| `effective_limit` | `min(declared_cash_on_hand, tier_cash_cap, optional_verification_boost)`. |
| `reserved_float` | Sum locked for accepted-but-incomplete Pabili jobs. |
| `available_float` | `effective_limit - reserved_float`. |

**Pilot defaults** (fixed in SQL `tier_cap_centavos`, `20251127150000_rider_presence_f6_1.sql`; not editable in admin):

| Tier | Default max cap (PHP) |
|------|------------------------|
| 1 Micro | 500 |
| 2 Moto | 1,500 |
| 3 Local utility | 2,500 |
| 4 4-wheel | 5,000 |

### Recommendations (strongly suggested)

1. **Reserve on confirm:** When rider accepts, reserve `estimated_goods × buffer` (e.g. **110%**) until job completes or cancels; release on cancel/complete.
2. **Receipt mandatory** for `rider_fronts_cod` before status “purchased”.
3. **Over receipt vs estimate:** If actual > estimate beyond buffer, rider must **chat + customer approve** prefund top-up or meet at delivery with extra cash—never silently absorb.
4. **Do not mix float with commission credit**—commission is deducted from the prepaid credit ledger (F6.3, ADR-028), not from declared cash float.
5. **Show riders eligible for job:** the picker and Fastest-rider offers only include riders where `available_float` covers the 110% reserve of `estimated_goods` (rule 1; *or* the job is already `customer_prefund_rider`) **and** available credit ≥ the job's commission (ADR-028).
6. **MVP:** Cash at door for mode 1; PayMongo test mode for mode 2; Padeliver = delivery fee only.

## Delivery fee (ADR-026)

1. **Quote:** before confirming, the app asks the server for a quote (`quote_delivery`). The server measures the distance (straight line × the zone's road factor today, ADR-025) between the points the zone's **distance basis** names and prices it with the zone's current **fare config** (`fare_for_distance`). The quote lives 10 minutes and can be used once, by that customer, for those points.
2. **Lock:** `create_errand` (or, with the rider basis, picking the rider) copies the quoted fee, distance, points and fare version onto the errand. It never changes afterwards, even if ops edits the fares.
3. **Collect:** the rider collects the locked fee at the door with the goods (mode 1) or alone (modes 2B, 3); `rider_settle_errand` reads it from the errand.
4. **Commission:** 12% of the locked fee, unchanged.
5. **Service fee (Pabili, ADR-029, built):** the same quote adds a fee by item-budget band, set per zone by ops (default ₱0). It is locked with the delivery fee, collected at the door and goes **100% to the rider**; no commission on it. It is charged on every Pabili, including one the customer already paid the seller for (`customer_paid_seller`): the rider still shops and carries it (decided 2026-12-05).

**Guards (ADR-031, built):** pins must be inside the zone and within the zone's max distance, "any nearby store" pays the zone's `no_store_fee`, quotes last 10 minutes and are single use, store/pickup ↔ drop-off under 150 m prices as a 0 m trip, and apps can't order without a quote (`create_errand` revoked). A rider can report a wrong pin (fee stays locked, ops reviews); the rider takes a drop-off photo before settling. **Planned (ADR-036):** the straight-line estimate stays while pins move ("about ₱X"); one Google Routes lookup at Continue re-prices the same quote by road distance (`distance_source = 'google'`) and the customer confirms that fee before picking a rider. Over a limit or on any error the estimate is kept. Road distance over the zone maximum is refused. The rider → store leg stays an estimate.

**Known limits today:** the rider app navigates to `pickup_location` (not the free-text hint), and ops can see both on the errand. Padeliver has no cargo size yet (F3.2).

**Cancelled after the rider started** (ops cancel, `admin_cancel_errand`, F7.4; riders can't cancel since `20251222090000`: before shopping or heading to a pickup they give the job back, after that they ask ops): on `rider_fronts_cod` the rider may already have paid for the goods. Since `20251204150000` that money counts as **spent**: the receipt total (or the goods budget, if no receipt was sent yet) comes off the rider's declared cash, so their available float is unchanged and they aren't matched to jobs they can't cover; they re-declare when their cash changes. A **"to settle" case** (`errand_cancel_cases`) opens and shows at the top of admin Errands; ops contacts the rider and records the outcome: rider paid back (amount), rider kept the goods, goods returned to the store, or nothing was bought. No money moves in the database: Norte has no wallet yet (rider credit, ADR-028, could later carry a pay-back). Not covered: `customer_prefund_rider` (not offered in the app). A Padeliver cancelled after "Head to pickup" opens a **parcel** case instead (ADR-049, `20251225090000`): custody only, no amounts, declared cash untouched; ops records where the parcel ended up (returned to the seller, delivered to the customer, never picked up).

**New-customer starter cap (ADR-033, built, on hosted 2026-12-05):** a customer with fewer than **2** delivered errands can't create a `rider_fronts_cod` Pabili with more than **₱300** of items (ops-editable in `payment_settings`). They can still order more by choosing **"I'll pay the store myself"** (`customer_paid_seller`, mode B above): the rider fronts nothing, and the customer pays only the delivery fee and any service fee at the door. The app says so under the budget and asks which store (not "Rider picks the store") before the review (2026-12-29; app only, the server does not check it). The shared helper `doorGoodsCentavos` is the rule for goods due at the door (only `pabili` + `rider_fronts_cod`). The cap is recorded on the errand; a receipt over it needs the rider's explicit confirm, and Norte does not cover the difference if the customer doesn't pay. The cap is per errand, not a total across open errands (open question). A suspended customer can't create errands; one already confirmed still settles. `customer_prefund_rider` is refused by the server (`customer_order_gate`, "This payment option isn't available yet.") for every customer until prefund verification exists (F6.2). Ops marks a cancelled case as the customer's fault (no-show) when resolving it. A Pabili with `customer_paid_seller` can't attach a seller proof yet (the proof RPC is Padeliver-only).

The customer never sends a fee. Pricing models, bases and the pilot default (flat ₱55) are in `PHASE1_LOCKED.md`.

## Rider commission credit (ADR-028)

Riders collect cash at the door, so Norte takes its commission from **prepaid credit** the rider bought earlier.

| Step | What happens | Ledger row |
|------|--------------|------------|
| Top up | Rider sends GCash to Norte's account and enters the amount + **GCash reference number** (no screenshot: rider photos are camera-only, and ops checks the number in Norte's GCash history). An admin types the amount seen there (it must equal the rider's) and approves, or rejects with a reason. **Or** the rider pays online through PayMongo (GCash, Maya or QR Ph; below), credited automatically. | `topup` |
| Accept a job | The job's commission (12% of the locked delivery fee) is held from available credit. Refused if available credit is lower. | `hold` |
| Delivered | The hold becomes the commission charge. | `release` + `commission` |
| Cancelled | The hold is released. | `release` |
| Ops correction | Admin adjusts with a reason; logged. | `adjustment` |

- **Available credit = the sum of the ledger rows** (a hold is a negative row until its release). Never negative; there is no editable balance column.
- Limits live in `payment_settings` (ops-editable): ₱200 to go online, top-ups ₱100–₱5,000, at most 3 manual top-ups waiting per rider (and one unpaid online payment at a time); a GCash reference can be claimed once.
- Errands a rider accepted before credit shipped (2026-12-04) have no hold and are not charged.
- **Go online** needs available credit ≥ **₱200** (`PHASE1_BOGO.commissionWalletMinBalancePhp`).
- Rows carry `job_kind` + `job_id`, so later modules (rides) charge commission the same way.
- Credit is not withdrawable in Phase 1; refunds of unused credit are an ops decision.
- **Planned (ADR-039):** new ledger entries `promo` (Norte pays the rider a customer's discount), `bonus` (weekly goal, rider referral) and `commission_waived` (milestone free jobs: the hold is ₱0 and the waived amount is recorded). Promo and bonus credit is counted apart from top-ups so it can be **cashed out later** once payouts exist; until then it is available credit like any other (it counts toward the ₱200 online minimum).

### Online top-ups through PayMongo (ADR-066, rules from ADR-053; built, off until PayMongo is set up)

1. The rider picks an amount and pays on PayMongo's checkout page with **GCash, Maya or QR Ph** (`paymongo-topup`). Tapping Pay again with the same amount reopens an unpaid checkout; another amount cancels it first.
2. PayMongo notifies `paymongo-webhook` (`checkout_session.payment.paid`, signature checked), which **fetches the checkout session from PayMongo** and settles it: amount, PHP and reference must match. One `topup` ledger row per top-up, however often it is settled.
3. A paid payment that doesn't match gets status `review` ("Being checked by Norte"): no credit until ops adds what was paid or closes it with a note. A payment refunded at PayMongo before Norte credited it also goes to `review` (flag `refunded`) and can only be closed, never credited. A checkout PayMongo doesn't know (404: another account or mode) is closed as expired with an `unknown_at_provider` finding; one PayMongo calls paid whose payment can't be read is never credited and gets a `paid_not_credited` finding.
4. **Fee:** Norte's cost. Credit = the requested amount; PayMongo's fee (amount − net amount) is recorded with the payment.
5. **Sweep** (every 10 minutes): every checkout not yet closed at PayMongo is re-checked, so a missed notification is still credited. A PayMongo checkout never expires on its own: once Norte's expiry passes, or the rider cancels, the sweep expires it at PayMongo. A payment made before that is credited.
6. **Daily reconciliation** (03:00 Manila, the previous day): every top-up credited that day is fetched again, with findings for ops (credited but not paid, amount mismatch, refunded, still in review). Reversals are not automatic: ops corrects with `admin_adjust_rider_credit`.

Ops switches online and manual top-ups on or off in admin Settings. Setup: `README.md` → Online top-ups through PayMongo. Old Xendit top-ups (test mode, ADR-053) stay as history.

## Rewards and discounts (ADR-039; customer vouchers F9.1 built, on hosted 2026-12-21)

- **One customer reward per errand**, chosen by the server; it comes off the **delivery fee only** (never below ₱0, never the goods or service fee).
- **Lifecycle:** previewed on the quote → **reserved** by `create_errand_v2` (refused with "check the fee again" if it's gone) → **spent** on delivery → **released** on cancel.
- **Door total with a discount:** goods (mode 1 only) + (delivery fee − discount) + service fee. The rider collects less cash and Norte adds the discount to their credit (`promo`) at delivery. **Commission stays 12% of the full locked fee.** Before accepting, the rider sees "You earn ₱55: ₱35 cash + ₱20 credit".
- **Budget:** ops sets a monthly reward budget. Issuing a reward commits its face value to the month; expiry releases it. Over budget: no new rewards and promo codes stop; already-issued rewards still work.
- **Who pays (confirmed 2026-12-21):** Norte pays every discount in full, holiday vouchers included; riders never share it. Holiday campaign codes can give a percent off the delivery fee, at most 50%, with a peso cap; every other voucher at most 40% of the fee.
- **As built (F9.1):** `settle_errand_at_door` subtracts `errand_voucher_discount()` from the amount due and records it in `errand_settlements.discount_centavos`; the `errands_voucher_lifecycle` trigger writes the rider's `promo` ledger row (once per errand) and moves the face value from the month's `committed` to `spent`.
- **Counted errands** (drop-off photo, goods ≥ ₱50 for Pabili, ≤ 2 a day per customer–rider pair, nobody suspended, not your own errand) are the only ones that earn rewards or advance milestones; a discount already reserved is honoured either way.

## Platform revenue

- **12%** commission on **delivery fee only** at pilot (`PHASE1_BOGO.commissionRateOnDelivery`), taken from the rider's prepaid credit on delivery (above; `rider_credit_ledger` entry `commission`).
- The Pabili service fee is the rider's (and any change the customer tells them to keep).

### Monthly finance (F7.9, ADR-063)

The admin's Finance page is a management view, not official books. Months are Asia/Manila calendar months.

| Number | Source |
|---|---|
| Income | Commission actually charged: `rider_credit_ledger` entry `commission`, sign flipped |
| Vouchers | `rider_credit_ledger` entry `promo`, by the date Norte paid the rider |
| Payment provider fees | `rider_credit_topups.fee_centavos` on paid online rows (PayMongo, and Xendit history), by `paid_at`; paid rows with no fee are counted and shown |
| Other expenses | `business_expenses` that are not voided, by `spent_on` |
| Net | Income − vouchers − payment provider fees − other expenses (`financeTotals` in `@norte/shared`) |
| Rider credit held | Every ledger entry except `hold`/`release`, up to the month's end. Riders' money, not income |
| Rider credit corrections | `adjustment` entries; shown, not part of net |
| New customers | Active customers whose first settlement is in the month; the other active ones are repeat |

- The Overview's commission comes from `errand_settlements`, which also counts errands from before rider credit (2025-12-04) that were never charged, so older months can be lower here.
- An online payment that was never settled in Norte (no `paid_at`) is not counted; the sweep settles every paid checkout before PayMongo closes it.

## Ledger (server)

All modes record in Postgres:

- `settlement_mode`, estimated vs actual goods, delivery fee, commission, prefund payment IDs (PayMongo).
- Idempotent webhooks for prefund (ADR-004).

## Disputes

Admin portal (F7.4): missing receipt, float abuse, prefund mismatch, customer refusal to pay at door, wrong-pin reports. Evidence: receipt photo, drop-off photo (ADR-031), the locked quote and fare version.

See `COMPLIANCE.md` for cash-handling and privacy notes on receipt images.