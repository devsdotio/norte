# Payments, rider float & settlement modes

Canonical rules for **how money moves** on Norte. Code must use `SettlementMode` and float logic from `@norte/shared`.

## Product loop (reminder)

Customer creates an errand → **picks a rider** → rider **confirms** → rider fulfills (buy and/or pickup) → customer pays per settlement mode below.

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
3. On delivery, customer pays **actual goods** (per receipt) + **delivery fee** (the quoted, distance-based fee locked on the errand — see "Delivery fee" below) + platform commission shown separately if needed, mostly in **cash**.
4. Rider uploads **receipt photo** before marking “purchased” (F2.5).

**Limits:** Rider cannot accept the job if `available_float < reserved_amount` (see Float).

### 2. `customer_prefund_rider` (large / custom Pabili)

**When any of:**

- Estimated goods **exceed** rider’s available float (after tier cap).
- Customer or rider marks **high-value** or **advance reservation** (custom cakes, deposits, etc.).
- Customer prefers cashless upfront.

**Flow options (implement both over time):**

- **A — Prefund rider:** Customer pays rider via **GCash/Maya/QRPh (Xendit)** for the agreed goods amount *before* rider purchases (F6.2).
- **B — Pay store directly:** Customer pays seller (GCash, bank, in-store); rider only coordinates pickup proof; settlement at door may be **delivery fee only** (similar to Padeliver for goods leg).

App must show required mode **before** rider confirms (F2.4).

### 3. `customer_paid_seller` (Padeliver)

**When:** Request type is **Padeliver**—customer already paid the seller online or will not require rider float for goods.

**Flow:**

1. Customer provides pickup location, order/claim details, optional seller receipt screenshot.
2. Rider pickup → deliver.
3. Customer pays **delivery fee** (and optional tip) on arrival—cash or cashless per config.

No goods float is reserved on the rider.

## Rider cash on hand (float)

Separate from the **commission wallet** (platform deductions). Float is **working capital for Pabili**, not app balance.

| Concept | Meaning |
|---------|---------|
| `declared_cash_on_hand` | Amount rider says they have **right now** when online (updated at go-online or after ATM break). |
| `tier_cash_cap` | Max float allowed for verification tier (admin + zone config). |
| `effective_limit` | `min(declared_cash_on_hand, tier_cash_cap, optional_verification_boost)`. |
| `reserved_float` | Sum locked for accepted-but-incomplete Pabili jobs. |
| `available_float` | `effective_limit - reserved_float`. |

**Pilot defaults** (tunable in admin, encoded as defaults in `@norte/shared`):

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
4. **Do not mix float with commission wallet**—commission is deducted from digital ledger / top-up wallet (F6.3), not from declared cash float.
5. **Show riders eligible for job:** Customer picker only lists riders where `available_float >= estimated_goods` *or* job is already `customer_prefund_rider`.
6. **MVP:** Cash at door for mode 1; Xendit sandbox for mode 2; Padeliver = delivery fee only.

## Delivery fee (ADR-026)

1. **Quote:** before confirming, the app asks the server for a quote (`quote_delivery`). The server measures the distance (straight line × the zone's road factor today, ADR-025) between the points the zone's **distance basis** names and prices it with the zone's current **fare config** (`fare_for_distance`). The quote lives 10 minutes and can be used once, by that customer, for those points.
2. **Lock:** `create_errand` (or, with the rider basis, picking the rider) copies the quoted fee, distance, points and fare version onto the errand. It never changes afterwards, even if ops edits the fares.
3. **Collect:** the rider collects the locked fee at the door with the goods (mode 1) or alone (modes 2B, 3); `rider_settle_errand` reads it from the errand.
4. **Commission:** 12% of the locked fee, unchanged.

**Known limits (ADR-026):** the customer places the pins, so a Padeliver pickup pinned at the drop-off, or a Pabili without a store pin, prices low; the rider app navigates to `pickup_location` (not the free-text hint), and ops can see both on the errand. The old `create_errand` (no quote) still charges the zone fee for the shortest distance so current app builds keep working; the app no longer calls it since the map UI (step 4 of `docs/plans/maps-distance-fees.md`); revoking it from apps is a follow-up migration (tests and the e2e script still use it).

The customer never sends a fee. Pricing models, bases and the pilot default (flat ₱55) are in `PHASE1_LOCKED.md`.

## Platform revenue

- **12%** commission on **delivery fee only** at pilot (`PHASE1_BOGO.commissionRateOnDelivery`).
- Driver **commission wallet** (prepaid ₱200–₱500) auto-deducts platform share on completed trips (F6.3)—orthogonal to pasabuy float.

## Ledger (server)

All modes record in Postgres:

- `settlement_mode`, estimated vs actual goods, delivery fee, commission, prefund payment IDs (Xendit).
- Idempotent webhooks for prefund (ADR-004).

## Disputes

Admin portal (F7.4): missing receipt, float abuse, prefund mismatch, customer refusal to pay at door.

See `COMPLIANCE.md` for cash-handling and privacy notes on receipt images.