<!-- Approved 2026-12-04 by Rendyll. Step 1 (docs) is this PR; each later step ships as its own PR to staging, in order. -->

# Pilot hardening: Angkas-style guards, keeping Norte's own edge

## Why
Rendyll tested the app end to end and wants the docs to match the goals, a pass/fail checklist for the
rider and customer flows (`docs/PILOT_CHECKLIST.md`), and the proven parts of apps like Angkas
Padala/Pabili — prepaid rider credit so commission is guaranteed, and a delivery fee that is hard to
game — without becoming a copy, and without blocking later modules (rides, etc.).

## What we found (2026-12-04)
The Pabili flow works in SQL and the app. A real pilot is blocked by: test-only OTP; riders aren't
told about new jobs (no push or realtime, so the 5-minute window runs out); foreground-only GPS drops
riders from matching after ~5 min; customer tracking is a refresh button and an empty Activity tab;
commission is recorded but never collected or enforced; no proof of delivery; Padeliver has no screen;
the fee can be gamed through pins and "any store"; the old no-quote `create_errand` is still callable;
admin can't send a pending application back (a test rider who submitted before the unit photo existed
is stuck).

## Decisions (Rendyll, 2026-12-04)
| # | Decision | ADR |
|---|---|---|
| 1 | Customer chooses **Pick my rider** (as built) or **Fastest rider** (offer to the closest eligible riders, first to accept wins). This is Norte's selling point. Push alerts become a pilot must-have. | 027, 032 |
| 2 | **Prepaid rider credit** for commission: GCash screenshot top-up approved by admin; commission held at accept, deducted at delivery, released on cancel; ₱200 to go online; never negative; separate from float. | 028 |
| 3 | **Pabili service fee** by item-budget band, per zone, set by ops; in the locked quote; **100% to the rider**; default ₱0. | 029 |
| 4 | Commission stays **12% of the delivery fee only**. | 010 |
| 5 | Distance: straight line × road factor now; **Google Routes** once a Google billing account exists (openrouteservice's free tier is non-commercial). | 030 |
| 6 | Docs first, then one PR per blocker. New tables use a generic `job_kind` + `job_id`, so rides reuse credit, offers, quotes and proofs. | 028, `MODULES.md` |

Calls made by Claude, accepted with the plan: quote guards (pins in zone, 150 m minimum, max distance,
`no_store_fee`), revoke `create_errand`, "Pin was wrong" report, drop-off photo for both services,
Fastest-rider defaults (5 riders, 5 km, 45 s, widen once, then the pick list), GPS stays foreground,
Expo push, admin "Send back". All in ADR-027…032 and `PHASE1_LOCKED.md`.

## Build order (each its own PR to `staging`)
| Step | Work | Checklist | Feature |
|---|---|---|---|
| 1 | These docs | — | — |
| 2 | Admin **Send back** (pending → resubmit with a reason) + missing required photos in the KYC queue | R3 | F1.10 |
| 3 | Real SMS OTP (Semaphore) | R1, C1 | F1.1 |
| 4 | Push notifications (`push_tokens`, Edge Function sender), realtime errand status, Activity list, customer cancel | R6, C5, C6 | F5.6 |
| 5 | Rider credit: `rider_credit_ledger`, `rider_credit_topups`, online/accept/offer guards, hold → deduct / release inside the existing accept, settle and cancel RPCs; rider wallet screen; admin top-up queue | R4, R5, R7, R9, O2 | F6.3, F6.4, F7.6 |
| 6 | Fastest rider: `job_offers`, offer RPC, first-accept-wins RPC with row lock, offer expiry cron, widen-then-fallback | R6, C4 | F2.8 |
| 7 | Fare hardening (guards, revoke `create_errand`) + service fee bands in quotes and the zone editor | C3, C7 | F3.3, F2.9 |
| 8 | Proof of delivery (`job_proofs`, drop-off photo before settle) + "Pin was wrong" | R9, O3 | F3.4 |
| 9 | Padeliver form (reuse `PinPickerModal` + `quoteDelivery`) | C8 | F3.1 |
| later | Google Routes in the quote Edge Function when billing exists | — | F3.3 |

Every migration: `new-migration` skill, pgTAP tests in the same PR, `rls-reviewer`, then
`pnpm test:db:hosted --with-migration` before `npx supabase db push --linked`.

## Rules that keep it scalable
- Money and trust state change only inside `SECURITY DEFINER` RPCs (ADR-016); credit balances are
  ledger sums, never an editable column.
- Holds use the same lifecycle as the float reserve; one RPC decides accept + float + credit + one
  active job together, under a row lock.
- Every new table keys jobs by `job_kind` + `job_id`; a new module adds a `job_kind`, not new wallet or
  dispatch tables.
- Defaults live in `PHASE1_BOGO` / zone config, never in the app (non-negotiable 3).
