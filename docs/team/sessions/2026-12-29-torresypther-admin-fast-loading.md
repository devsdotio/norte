---
date: 2026-12-29
dev: torresypther
agent: claude-code
branch: xyp/admin-fast-loading
features: [F7.8, F7.9]
---

# Admin pages load faster

## Goal
Make moving between admin pages feel quick, and stop one slow read from holding up a whole page.

## Done
- Finance and Monitoring show each part as soon as its own data arrives; a failed read still shows its own notice (`finance/page.tsx`, `monitoring/page.tsx`).
- Errands reads drop-off photos, receipts and seller proofs at the same time, and photos in one read instead of three (`errands/page.tsx`).
- Riders reads the list, totals and payment settings together, then presence and KYC history together (`riders/page.tsx`, `lib/admin/riders.ts`).
- The admin session is looked up once per request (`lib/admin/session.ts`).
- Navigation: thin bar at the top at once, skeleton after 180 ms, "Taking longer than usual" with Retry after 8 s (`navigation-pending.tsx`, rules in `navigation-pending-state.ts`).

## Not done / loose ends
- No before/after timing was recorded, and it was not walked in the browser when it was committed.

## Verification
- Admin typecheck clean, lint 0 errors (1 warning), 219 admin tests pass, `pnpm check:tests` OK.

## For Rendyll
- `xyp/admin-ratings-history` (F7.3: rider and customer ratings in admin) changes the same part of `riders/page.tsx`. Whichever merges second has a conflict there: keep the parallel reads and add the ratings read next to the credit read.
