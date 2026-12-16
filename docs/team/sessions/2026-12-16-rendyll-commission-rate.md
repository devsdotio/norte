---
date: 2026-12-16
dev: Rendyll
agent: claude-code
branch: fix/commission-rate-config
features: [F6.3, F2.6]
---

# The 12% commission: one rate, pinned everywhere

## Goal
An audit finding: the commission was written as `0.12` in SQL, separately from the shared config. Changing one wouldn't change the other.

## What the code actually had
- **Database:** one live source. `commission_for_delivery_fee()` computes `round(fee * 0.12)` (20251204160000), and every live hold, charge, release and quote calls it. Older, replaced versions of `rider_settle_errand` had inline copies.
- **App:** two constants, `PHASE1_BOGO.commissionRateOnDelivery` and `PILOT_PLATFORM_COMMISSION_RATE`, both 0.12. The admin labels and the rider's "you keep" line use them.
- **e2e scripts:** `0.12` in six places.

## Decision (developer, 2026-12-16)
Keep 12% fixed, not an ops setting. Pin the copies together.

## Done
- `PHASE1_BOGO.commissionRateOnDelivery` now reads `PILOT_PLATFORM_COMMISSION_RATE`, so the app has one constant.
- The e2e scripts have one `COMMISSION_RATE` in `flows/errand.mjs`. They still recompute independently of the database on purpose. `races.mjs` asks `commission_for_delivery_fee` directly.
- **New `packages/shared/src/domain/commission-rate.test.ts` (6).** It checks that:
  - the shared rate is 12%;
  - the live `commission_for_delivery_fee` uses it;
  - no other live SQL function has its own copy (it parses every migration and keeps each function's last definition, and proves it would catch the old inline copy);
  - the e2e scripts have exactly one copy;
  - JS rounding matches SQL `round()`.
- `PHASE1_LOCKED.md`: the commission row says how to change the rate (all three in one PR).

## Not done
- No migration and nothing on hosted changes.
- The SQL comments that say "12%" stay.

## Verification
- `pnpm test`: shared 605, mobile 326, admin 28. `check:tests`: OK. Shared `tsc`: clean. Every e2e script passes `node --check`. The e2e scripts weren't run (no local Docker stack).
