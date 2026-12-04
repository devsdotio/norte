# Pilot checklist (Bogo)

The pass/fail checks that must all pass before real riders and customers use Norte. Each row says
what "pass" means, how it is checked, and which feature delivers it. Feature status lives in
`PHASE1_STATUS.md`; this file only answers **"can we run the pilot yet?"**

**State:** ✅ passes today · ⚠️ partly · ❌ not yet. Last checked **2026-12-04** (code + hosted DB).

**How checked:** **SQL** = pgTAP on hosted (`pnpm test:db:hosted`) · **E2E** = `scripts/e2e/*` ·
**Phone** = by hand in the app (`live:rider` / `live:customer`) · **Admin** = by hand in web-admin.

## Rider

| # | Check — passes when… | State | How checked | Feature |
|---|---|---|---|---|
| R1 | A new rider signs up with their own phone number and a real SMS code | ❌ test codes only; no SMS provider wired | Phone | F1.1 |
| R2 | Registers: picks tier, profile, in-app document photos, unit photo, consent, submits; one account per person enforced | ✅ | E2E `rider-flow.mjs`, SQL `kyc_review`, `rider_trust_lock` | F1.3, F1.4, F1.7, F1.8 |
| R3 | Admin reviews each document with remarks; approves, **sends back** or rejects; the rider sees why | ⚠️ no "Send back" for a pending application; a rider who submitted before a new required photo is stuck | Admin + Phone | F1.10 |
| R4 | Tops up commission credit (GCash screenshot); admin approves; balance shows in the app | ❌ | SQL + Admin + Phone | F6.3, F7.6 |
| R5 | Goes online only when approved **and** credit ≥ ₱200; location shared while online; declares cash on hand | ⚠️ online + location + cash work; no credit check | SQL + Phone | F5.1, F6.1, F6.3 |
| R6 | Is alerted at once (push) when picked or offered a job — both "Pick my rider" and "Fastest rider" | ❌ jobs show only after a manual refresh | Phone | F5.6, F2.8 |
| R7 | Accepts or declines within the window; can't hold two active jobs; accept checks float **and** credit | ⚠️ window, one-job and float work; no credit check | SQL `errand_lifecycle` | F2.3, F6.3 |
| R8 | Pabili: buys, uploads receipt photo + actual total; customer sees the door amount | ✅ | SQL + Phone | F2.5 |
| R9 | Takes a drop-off photo, collects cash, settles; commission is deducted from credit | ⚠️ settlement records commission; no photo, nothing deducted | SQL + Phone | F2.6, F3.4, F6.3 |

## Customer

| # | Check — passes when… | State | How checked | Feature |
|---|---|---|---|---|
| C1 | Signs up with their own phone number and a real SMS code; saves a place | ⚠️ works with test codes only | Phone | F1.1, F1.2 |
| C2 | Sets drop-off (and store) by map pin or saved place | ⚠️ built for Pabili (PR 18), checked in a browser; not yet tried on a phone | Phone | F3.1 |
| C3 | Sees the delivery fee (and service fee) quoted by the server and locked before ordering; can't order without a quote | ⚠️ quote + lock + zone/max-distance/no-store guards work; no service fee, no 150 m rule; old no-quote path still open | SQL `delivery_quotes`, `fares` | F3.3, F2.9 |
| C4 | Chooses **Pick my rider** (list with each rider's fee) or **Fastest rider** | ⚠️ pick list only | SQL + Phone | F2.2, F2.8 |
| C5 | Follows the errand live (status updates without refreshing) and finds it later in Activity | ❌ manual refresh; Activity empty | Phone | F5.6 |
| C6 | Cancels before pickup | ❌ RPC exists, no button | SQL + Phone | F5.6 |
| C7 | Sees the receipt and the door total (goods + delivery fee + service fee + tip) | ⚠️ no service fee yet | Phone | F2.5, F2.6, F2.9 |
| C8 | Books a Padeliver: pickup + drop-off pins, item details, quoted fee | ❌ database ready, no screen | Phone | F3.1, F3.3 |

## Ops

| # | Check — passes when… | State | How checked | Feature |
|---|---|---|---|---|
| O1 | Sets the zone fare and sees a preview; new quotes use it, old errands keep theirs | ✅ | Admin + SQL `fares` | F7.5 |
| O2 | Approves top-ups and adjusts credit with a reason; every change is logged | ❌ | Admin + SQL | F7.6 |
| O3 | Sees wrong-pin reports and proof photos for a disputed errand | ❌ | Admin | F3.4 |

## Order of work

Each item is its own PR to `staging` (`docs/plans/pilot-hardening.md`):
F1.10 send back → F1.1 SMS → F5.6 push + live status → F6.3/F6.4/F7.6 credit → F2.8 fastest rider →
F3.3 guards + F2.9 service fee → F3.4 proof of delivery → F3.1 Padeliver form.
