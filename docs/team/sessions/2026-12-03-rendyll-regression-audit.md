---
date: 2026-12-03
dev: Rendyll
agent: claude-code
branch: fix/F1.8-regression-audit
features: [F1.8, F1.7, F1.2]
---

# Regression audit after the rider-registration and UI merges (PR 12, PR 13)

## Goal
Check that the F1.8 guards, tests and flows still hold after Dev B's rider-registration work
(`20251202120000_customer_addresses`, `20251203090000_rider_registration_validation`,
`20251203100000_rider_unit_photo`, prototype mode, suspend/history UI).

## Findings
- **CI `database` job red since PR 12**, merged anyway (PR 12, PR 13, `staging`). Cause:
  `scripts/e2e/rider-flow.mjs` uploaded six documents, but `vehicle_photo` is now required.
  SQL tests had been updated; the HTTP flow had not. Fixed (fixtures only, logged in `TEST_CHANGES.md`).
- No bypass found. The three new migrations keep every write behind checked RPCs, internal helpers
  revoked, `customer_addresses` RPC-only with own-row read/delete. No direct table writes in the
  apps. Suspend/reinstate go through `admin_set_rider_status`.
- `20251202090000_rider_trust_lock.sql`, CI workflow and `scripts/check-tests.mjs` unchanged.
- Hosted `NorteExpress`: all 24 migrations match the repo; `kyc-upload` v2 is the repo code
  (bundler formatting only) and accepts `vehicle_photo`.
- **Prototype mode** (`apps/mobile/src/prototype/mode.ts`): off in production builds, but **on by
  default in dev builds** — Expo Go talks to an in-memory fake unless `EXPO_PUBLIC_PROTOTYPE=0`.
  Safe (server rules unaffected), but manual tests in Expo Go may not touch Supabase at all.

## Added tests
- `supabase/tests/customer_addresses.test.sql` (new): RPC-only writes, own-row read/delete, zone
  derivation, anon refused.
- `rider_trust_lock.test.sql` (appended): unconfirmed phone cannot register; identity and tier
  locked while pending — the two holes found by deliberately breaking rules.
- `scripts/e2e/rider-flow.mjs`: "submit refused without the unit photo".

## Verification
- `pnpm typecheck` 3/3; `pnpm test`: shared 135, mobile 34; guard: all 318 existing tests in place.
- SQL: 4 files, 209 assertions, on a fresh stack with all 24 migrations.
- HTTP flow: 37/37 on the same stack.
- 26 deliberate breakages (old 14 + 12 for the new code: unit photo, profile-insert self-approval,
  identity/vehicle locks, expiry check, address RLS, force-offline, server kyc_status guard, name
  lock, phone verification) — all caught.

## For Dev B
- Please don't merge with CI red; the `database` job is the one that runs the security tests.
- Testing against Supabase from Expo Go needs `EXPO_PUBLIC_PROTOTYPE=0` (or the `live:*` scripts).

## Follow-up: pending riders reached rider home
Rendyll reported that after "Submit for review", the pending dialog's "Go to rider home" opened home
with working features before ops approval.
- Cause: in prototype mode (`pnpm dev:rider`) the fake backend **approved every application by
  itself 5 s after submit**, so home unlocked with no ops decision. Against Supabase the server
  already refused online/cash/accept, but home was still reachable.
- Fix: `riderAreaAccess()` in `@norte/shared` (tested) decides the screens: approved → home; not
  approved but carrying an errand → jobs only (to finish it, ADR-022); otherwise review.
  `useRiderArea` enforces it on home and jobs (rechecked on focus). The pending dialog and review
  screen only offer home once approved. The prototype no longer approves itself — a
  "Prototype: simulate ops approval" button does it on purpose — and refuses cash before approval.
- Checked in the running app (web, prototype): pending → home redirects to review; after the
  simulated approval, home opens. New tests: `riderAreaAccess` (3), `prototype/backend.test.ts` (1).
