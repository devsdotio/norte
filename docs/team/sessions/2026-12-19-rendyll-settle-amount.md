---
date: 2026-12-19
dev: Rendyll
agent: claude-code
branch: fix/settle-receipt-lookup
features: [F2.6]
---

# Settle step: no amount until the receipt is read

## Goal
From the codebase audit: when the receipt lookup failed on a rider-fronted Pabili, the settle step showed delivery + service fee as "Collect", so a rider could take far too little cash at the door.

## Done
- `apps/mobile/src/features/rider/settle-amount.ts`: `settleAmount()` returns the door amount, or `known: false` with `loading` / `error` when a rider-fronted Pabili's receipt total isn't read. Other jobs (pay-the-store Pabili, Padeliver) need no receipt. Built on `doorGoodsCentavos` / `doorSettlementDueCentavos` from `@norte/shared`.
- `app/(rider)/(tabs)/jobs.tsx`: a failed or empty receipt read in transit is stored as `"error"` instead of being dropped (which read as ₱0 goods). Retry re-runs the job-details load. `onSettle` refuses while the amount is unknown.
- `src/features/rider/ActiveJobCard.tsx`: `SettleForm.dueCentavos` is `number | null`, with `unknown` and `onRetry`. Unknown → a notice (red with Retry on failure, info while loading), no amount rows or cash field, Complete disabled. The amount rows and cash field moved into a small `CashAtDoor` component.

## Decisions
- No server change: `rider_settle_errand` already computes the amount due from the stored receipt, so the bug was only what the app showed and checked locally.

## Not done / loose ends
- Not tried on a phone. On web I forced the failed state in the prototype for a screenshot and reverted it; the prototype always knows the amount.

## Verification
- Mobile unit tests 340 passed (5 new in `settle-amount.test.ts`), mobile tsc clean, eslint clean on the changed files, `pnpm verify` (see PR).
- Prototype: failed state shows the notice, Retry, no amount, Complete disabled; normal state shows ₱420 goods + ₱55 + ₱10 = ₱485.

## For <other dev>
- App only, no migration: riders get it with the next build.
