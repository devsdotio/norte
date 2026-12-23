---
date: 2026-12-23
dev: Torresypther
agent: claude-code
branch: xyp/customer-vouchers
features: [F9.1]
---

# F9.1 vouchers: audit, test run and fixes

## Goal
Audit customer vouchers, run every test available, then fix all the findings.

## Findings (as audited; all handled, see Fixes)
1. `pnpm verify` fails: mobile lint has 274 warnings, cap 245. `WelcomeGift.tsx` adds 29 (`react-hooks/refs`: Animated values read from refs in render).
2. The bigger-budget card overstates the door total: `budgetDoorEstimateCentavos` (`apps/mobile/src/lib/budget-requests.ts`) ignores the voucher.
3. "See my vouchers" on the opened gift is nearly unreadable (`WelcomeGift.tsx`: `quiet` button, dark text on the dark scrim).
4. No budget row for a new month = nothing issued, and admin Promos can only set the current month. Come-back and every-10th vouchers missed then are never made up.
5. The rider's "Collect ~" pill (`ActiveJobCard.tsx`) shows the full fee until in transit, and `IncomingJobCard.tsx` shows no cash/credit split; ADR-039 says riders see it before accepting. `rider_errand_discount` already works for the assigned rider before transit.
6. A holiday code tried before its campaign starts says "This promo has ended" and counts as a wrong try; 5 tries lock the customer out for an hour.
7. `customer_claim_welcome` doesn't check for past deliveries: existing customers get the welcome too (the spec says "new account"). Needs a decision.
8. A voucher that expires while its order is open is lost if the order is then cancelled. Needs a decision.

## Verification
- Typecheck ok. Vitest: shared 709, mobile 419, web-admin 35. Edge Functions 33, scripts 6. Fare cases current, 2567 existing tests in place. Admin and Android builds ok. Lint fails (finding 1).
- SQL in a throwaway in-memory Postgres (PGlite, Supabase schemas stubbed): all 67 migrations apply; `customer_vouchers` 106/106; `permission_matrix` 9/11, both failures caused by the harness's own results table.
- Extra SQL probes: welcome → quote → order → settle; committed budget equals open face value at the end.
- Browser, prototype mode (fake backend): sign-up, gift box, voucher list, wrong and reused codes, review total with the welcome and with a 50% code.

## Fixes (same day, uncommitted)
1. `WelcomeGift.tsx`: Animated values in `useState(() => …)`; mobile lint back to 245 of 245.
2. `budgetDoorEstimateCentavos` takes the voucher; `request.tsx` passes it.
3. "See my vouchers" uses the `outline` button.
4. Admin Promos: a budget form for next month too, with a warning until it is set (`manilaMonth`, `fetchBudgetLimit`). Vouchers missed in a month without a budget are still not made up.
5. `IncomingJobCard` shows "₱35 cash + ₱20 Norte credit"; the "Collect ~" pill is net of the voucher and hidden while the voucher isn't known.
6. Early promo codes say "This promo hasn't started yet. Try again when it does." and don't count as wrong tries.
7. Welcome: only accounts with no delivered order.
8. Cancelled order: the voucher comes back only while still valid. That was already the behaviour; now tested.

5 (offers), 6 and 7 are in `20260103090000_customer_vouchers_audit_fixes.sql`, pushed to hosted 2026-12-23.

## Decisions
- Developer (2026-12-23): welcome for new accounts only; a voucher is given back only while still valid (ADR-039). "New account" is built as "no delivered order yet", not a sign-up date.

## Verification of the fixes
- Every `pnpm verify` step passes, run separately: typecheck, lint, Vitest (shared 709, mobile 422, web-admin 36), scripts 6, Edge Functions 33, both builds; 2567 existing tests in place.
- SQL in memory (PGlite, 68 migrations): `customer_vouchers` 118/118, `fastest_rider` 56/56, `customer_starter_cap` 54/54, `goods_budget` 52/52, `proof_of_delivery` 45/45.
- SQL on hosted with `20260103090000`, rolled back (developer agreed): `customer_vouchers` 118/118, `permission_matrix` 11/11. Then pushed; the three live functions have the new bodies and are still closed to anon.
- `rls-reviewer`: no authorization or money bugs.
- Browser prototype: gift buttons readable. The rider split and the admin budget form were not seen on screen (the prototype has no rider vouchers; admin needs a backend).

## Not done / loose ends
- Hosted: only those two SQL files were run with the new migration, not the full suite.
- HTTP e2e flows, races and admin Playwright need Docker; Maestro needs a device. None of them covers vouchers yet.

## For Rendyll
- Hosted is at head `20260103090000`; nothing to apply. No signature changed.
