---
date: 2026-12-19
dev: Rendyll
agent: claude-code
branch: fix/payment-choice-reset
features: [F2.4]
---

# Pabili payment choice: keep the customer's pick

## Goal
From the codebase audit: the Pabili form's "who pays the store" choice could reset itself when the customer's trust record (their new-customer limit) loaded late or failed to reload.

## Done
- `packages/shared/src/domain/customer-trust.ts`: `nextPaymentChoice({ current, touched, prevOver, over })`. `over` is null while the record isn't loaded. Unknown or unchanged → keep. Limit just loaded and the customer already picked → keep. Budget crossed the limit → suggest (pay the store over it, cash on delivery under it).
- `apps/mobile/app/(customer)/request.tsx`: replaces the effect that re-applied `defaultPaymentChoice` whenever the suggestion changed. Its suggestion treated an unloaded record as "no limit", so a late load flipped the choice and a failed reload flipped it back to cash on delivery. The form now tracks whether the customer picked and the last over/under state. One fewer lint warning (no setState in an effect).

## Decisions
- `defaultPaymentChoice` stays in shared with its tests; nothing in the apps uses it now.
- Crossing the limit still re-suggests even after a pick, as before: going over means cash on delivery would be refused by the server.

## Not done / loose ends
- Not tried on a phone. In the prototype the record loads in 150 ms, before anyone can pick, so the late-load case is covered by unit tests only.

## Verification
- Shared tests: 6 new in `customer-trust.test.ts`. `pnpm verify` (see PR).
- Prototype (real `request.tsx`, ₱300 limit): ₱200 → "Rider pays"; picked "pay the store", typed ₱250 → kept; ₱500 → "pay the store"; picked "Rider pays" at ₱500, typed ₱550 → kept.

## For <other dev>
- App only, no migration: customers get it with the next build.
