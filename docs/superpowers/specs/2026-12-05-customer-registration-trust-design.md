# Customer registration and trust — design

**Date:** 2026-12-05 · **Feature:** F1.2 (customer profile), a slice of F2.4 (settlement choice), new customer-trust work · **Phase:** 1 (Bogo)
**Status:** Draft for approval

## Why

Customer sign-up today is phone → SMS code → saved place (ADR-023, place skippable). Customers never
give a name: `profiles.display_name` exists but stays `''` for every customer. A rider driving to a
drop-off, often carrying goods they paid for with their own cash, has a phone number and a landmark.

The developer's worry is **fake orders**. The real loss is **Pabili with `rider_fronts_cod`**: the
rider buys the goods, nobody is at the drop-off, and under `docs/PAYMENTS.md` (cancelled after the
rider started) that cash counts as spent and ops only opens a "to settle" case. Nothing stops the same
customer doing it again: customers can't be suspended, and riders see nothing about who is asking.
Padeliver and `customer_paid_seller` put no rider cash at risk; a fake there wastes a trip.

## Goals

1. Every customer has a name riders and ops can use.
2. Customers accept the privacy notice at sign-up (RA 10173; `docs/COMPLIANCE.md`).
3. A brand-new customer can only put a small amount of rider cash at risk.
4. Riders can see how established a customer is before confirming a pick.
5. Ops can suspend (and reinstate) a customer with a reason, record when a cancel was the
   customer's fault, and see which customer a "to settle" case or wrong-pin report belongs to.

## Non-goals

- Verifying customer identity (ID, selfie, birthdate). We don't verify customers, so we don't ask.
- Email, gender, birthday or any field without a Phase 1 use.
- Ratings of customers by riders (not in Phase 1 scope).
- Automatic suspension. A person decides (ops), as with riders.
- `customer_prefund_rider` (GCash prepay) in the app, and the rest of F2.4 (over-float warnings).

## Anti-goals (would be a failure even if it works)

- Honest customers waiting for ops before their first order.
- A new customer being unable to order at all. Over the starter cap they can still order by paying
  the store themselves (§3), and Padeliver is unaffected.
- Trust state decided on the client. Every limit is enforced in SQL (ADR-016).
- Riders shown a bad record for something the customer didn't do (rider drops, ops cancels).

## Approaches considered

| Approach | Trade-off | Decision |
|----------|-----------|----------|
| 1. Strict sign-up: name, selfie, ID, ops approval before the first order | Strongest filter; every customer waits on ops, heavy drop-off, and Norte holds customer IDs it must protect | Rejected |
| **2. Trust that builds up**: light sign-up, a starter cap on rider-fronted Pabili, riders see a customer's track record, ops can suspend | Limits the cost of a fake without taxing honest users; reuses the rider suspend pattern | **Chosen** (developer, 2026-12-05) |
| 3. New customers pay first (`customer_paid_seller` / GCash prepay) | No rider cash at risk; prepay isn't in the app, big first-order drop-off | Rejected; the starter cap gives most of the protection |

Two follow-up choices, decided by the developer on 2026-12-05:

| Question | Options | Decision |
|----------|---------|----------|
| Over the cap, where does a new customer go? "Pay the store yourself" isn't in the app (F2.4 ⬜; `request.tsx` always resolves `rider_fronts_cod`) | (a) build a "pay the store myself" choice now · (b) ship the cap alone | **(a)** |
| The cap limits the budget, not the receipt (`rider_submit_receipt` takes any total) | (a) rider sees the limit, confirms an over-limit receipt, the errand is marked · (b) server refuses over-limit receipts | **(a)** |

## Design

### 1. Sign-up (mobile, customer flavor)

Flow becomes **Phone → Code → Name → Place**.

- **Name step** (new screen `(auth)/name`): one field, label "Your name", helper "Riders see this
  when they deliver to you." 2–60 characters after trimming. Required: there is no skip.
- **Privacy consent** on the same screen: a checkbox "I agree to the Norte privacy notice" with a
  link to the notice; Continue is disabled until it is ticked.
- Saved via a new RPC `customer_complete_profile(p_display_name text, p_privacy_version text)`
  (SECURITY DEFINER): sets `profiles.display_name` (when given) and writes
  `customer_privacy_accepted_at = now()` and `customer_privacy_version`. The server refuses a
  version other than the current one. Any signed-in role may call it (see §6).
- **Privacy version:** a constant `CUSTOMER_PRIVACY_VERSION` in `@norte/shared`, like
  `KYC_CONSENT_VERSION`, mirrored in the RPC. The link opens the privacy notice page; **writing the
  notice is a pilot-launch blocker** recorded in `docs/COMPLIANCE.md`.
- **Place step** stays as built (ADR-023), still skippable.
- **Existing customers** with an empty name or no consent are sent to the Name step on next launch
  (the entry redirect in `app/index.tsx` checks it).
- **Account tab:** shows the name with an Edit action using the same RPC (closes the "customer
  name/profile editing absent" gap in F1.2). Consent is not re-asked on edit.

### 2. Customer standing (server)

New columns on `profiles`:

- `customer_status text not null default 'active' check (in ('active','suspended'))`
- `customer_privacy_accepted_at timestamptz`, `customer_privacy_version text`

**Customer fault on "to settle" cases.** `errand_cancel_cases` gets a nullable
`customer_at_fault boolean` that ops sets when recording the outcome (with the existing outcome
choices; web-admin asks "Was this the customer's fault? (no-show, fake order)"). Only cases ops marks
`true` count against the customer. Rider drops and ops cancels count only if ops says so.

A SQL function `customer_track_record(p_customer_id uuid)` returns `delivered_count`,
`at_fault_cancel_count` (cases marked `customer_at_fault = true`), and `wrong_pin_reports`.
Counts come from `errands`, `errand_cancel_cases` and `job_pin_reports`; nothing is stored twice.

### 3. Starter cap and "I'll pay the store myself"

**Settings.** Ops-editable on `payment_settings` (the one place for customer-trust numbers):

- `new_customer_goods_cap_centavos` — default **₱300** (30000)
- `new_customer_until_delivered` — default **2**
- `wrong_pin_flag_reports` — default **2**, moved here from `PHASE1_BOGO.wrongPinFlagReports`
  (the shared constant stays as the default, as with `min_online_credit_centavos`)

`PHASE1_BOGO` gets `newCustomerGoodsCapPhp: 300` and `newCustomerUntilDelivered: 2` as defaults for
the shared domain helper and tests; the database values are live.

**Server rules in `create_errand_v2`** (the first trust checks there; the tier and float caps stay in
`customer_select_rider_v2` and the confirm step):

- A `suspended` customer can't create any errand: "Your account is on hold. Contact Norte support."
- A `rider_fronts_cod` Pabili with `p_estimated_goods_centavos` over the cap, from a customer with
  fewer delivered errands than the threshold, is refused: "New customers can order up to ₱300 of
  items with cash on delivery until 2 errands are delivered. Choose 'I'll pay the store myself' to
  order more."

**"I'll pay the store myself" (slice of F2.4).** The Pabili form gets a payment choice:

- **"Rider pays, I pay the rider"** (`rider_fronts_cod`, default as today)
- **"I'll pay the store myself"** (`customer_paid_seller`)

Choosing the second sends `customer_paid_seller` to `create_errand_v2` and reuses the built
seller-proof upload (`errand_seller_proofs`, F3.4, optional) and the existing settlement for that
mode (service fee still charged, decided 2026-12-05). The over-float warning and prefund remain F2.4
later. When the budget is over the cap for a new customer, the form shows the limit under the budget
("Up to ₱300 with cash on delivery for your first 2 errands") and pre-selects "I'll pay the store
myself"; the server check is the real gate.

**Receipts on a new customer's errand.** The errand records `goods_cap_centavos` (the cap in force at
creation, null when no cap applied). For such an errand:

- The rider's job card shows "New customer: spend up to ₱300" before shopping.
- Submitting a receipt over the cap asks the rider to confirm ("This is over the ₱300 limit for a
  new customer. If the customer doesn't pay, Norte can't cover the difference."). The client sends
  an explicit confirm flag; `rider_submit_receipt` refuses an over-cap total without it and stores
  `receipt_over_cap_confirmed_at` on the errand.
- Ops sees "over new-customer limit" on the errand and on any "to settle" case for it.

### 4. What riders see

On an incoming pick (and the job card once confirmed):

- The customer's name.
- A track-record line: **"New customer"** when `delivered_count = 0`, else **"N delivered"**. If
  `at_fault_cancel_count > 0`, add "· N no-shows" in the warning style.
- Riders already decline freely (confirm within 5 min, decline → customer re-picks).

Exposed through an RPC or view that returns name + counts only for errands the rider is picked for,
never a direct read of other customers' `profiles`. When Fastest rider (F2.8, `job_offers`) is built,
riders with a live offer for the errand get the same access.

### 5. Ops (web-admin)

- New **Customers** page (nav under Operations): name, phone, joined, delivered, no-shows, wrong-pin
  reports, status. Customers at or over `wrong_pin_flag_reports` are marked.
- **Suspend** with a reason (≥ 10 characters) and **Reinstate**, via `admin_set_customer_status`
  (SECURITY DEFINER, admin only), logged to a new `customer_status_events` table (who, when, from,
  to, reason), matching `rider_kyc_events`.
- Suspending does not cancel an errand already confirmed (the rider may hold goods); it blocks new
  ones.
- "To settle" cases get the customer-fault question when ops records the outcome; cases and
  wrong-pin rows on Errands link to the customer.
- Settings (Top-ups/Settings page with the other `payment_settings`) gets the three customer-trust
  numbers.

### 6. Accounts with the rider role

The name step, consent, starter cap and suspension apply to **every account that creates an
errand**, whatever its role. A rider account already has a name from KYC
(`rider_sync_display_name`), so the Name step shows only the consent part for it; the redirect checks
consent, not role, so there is no loop.

## Tests (ADR-012, `docs/TESTING.md`)

- Shared (Vitest): `newCustomerGoodsLimit(deliveredCount, settings)`, the track-record label, and
  the settlement choice mapping.
- SQL (`supabase/tests`): starter cap (under, at, over, threshold reached, `customer_paid_seller`
  and Padeliver unaffected); suspended customer refused; `customer_complete_profile` validation and
  wrong-version refusal; `admin_set_customer_status` admin-only + event logged; only
  `customer_at_fault` cases count; over-cap receipt refused without confirm and stamped with it;
  riders can't read a customer's track record unless picked for one of their errands.
- Mobile: name validation helper.

## Docs to update in the same PRs

`docs/DECISIONS.md` (new ADR: customer trust), `docs/PHASE1_LOCKED.md` (starter cap defaults),
`docs/PAYMENTS.md` (cap on rider-fronted Pabili, over-cap receipts, `customer_paid_seller` now
offered), `docs/DATABASE.md`, `docs/PHASE1_STATUS.md` + `docs/FEATURES.md` (F1.2, F2.4 partial, the
new customer-trust row), `docs/COMPLIANCE.md` (consent captured; privacy notice text is a launch
blocker).

## Calls made while writing this (not asked of the developer)

- Only cases ops marks as the customer's fault count as no-shows (§2).
- Rider sees the record when picked; offered riders too once F2.8 exists (§4).
- Rules apply to every account that orders, any role (§6).
- Privacy version is a shared constant checked by the server; the notice itself must be written
  before launch (§1).
- `wrong_pin_flag_reports` moves to `payment_settings` so ops edits all customer-trust numbers in one
  place (§3).

## Left to the builder

- Exact screen layout of the Name step, the payment choice and the Customers page (follow the mobile
  kit and the admin header).
- View vs RPC for the rider-facing data, within the access rule in §4.
- Migration split and the feature ID for the new customer-trust row on `FEATURES.md`.
