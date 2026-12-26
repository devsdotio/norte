---
date: 2026-12-21
dev: Torresypther
agent: claude-code
branch: xyp/customer-vouchers
features: [F9.1, F9.4]
---

# F9.1 vouchers: final-audit fixes and admin Promos hardening

## Goal
Fix every finding from the 4-agent final audit (backend, RLS, frontend, docs) and harden admin Promos.

## Done
- **Migration `20260102090000_customer_vouchers_hardening.sql`** (redefinitions only, no new functions):
  - new-customer codes are checked per account as well as per phone;
  - a per-rider daily counted cap (`reward_rules.rider_daily_counted_limit`, default 6);
  - wrong-code tries come from `reward_rules.promo_tries_per_hour`;
  - holiday vouchers expire with their campaign;
  - the welcome is all or nothing against the budget;
  - rider quotes carry no voucher preview;
  - the `greatest(0, …)` clamps are gone, so drift now raises; the migration refuses to apply if committed ≠ open face value;
  - every budget writer locks the month before the voucher (expire job, `admin_void_voucher`);
  - codes must end in the future; `reward_budget_months.updated_by`;
  - column-level SELECT hides `void_reason` / `voided_by` / `voided_at` from customers;
  - `admin_reward_report` adds `budget_basis`, `stale_reservations`, `riders_at_cap`.
- **Shared:** `isCountedErrand` takes an optional `riderCountedToday` / `riderDailyLimit`; `PHASE1_BOGO.rewards.riderDailyCountedLimit = 6`.
- **App (customer side):**
  - `ErrandTracker` shows the voucher row and takes it off the door amount (`fetchErrandVoucher`, `errandVoucherDiscount` in `voucher-labels.ts`);
  - the rider picker shows each rider's fee net of the voucher;
  - Place stops with "The delivery fee changed…" when a stale quote is re-priced to a different total (`placeNeedsReview` in `order/order-steps.ts`);
  - Padeliver gets the promo field;
  - the discount row shows even when the kind lookup fails ("Voucher");
  - labels read "up to ₱X off", and vouchers past their end show Expired;
  - the Vouchers screen claims a missed welcome on open and shows dates in Manila time;
  - Enter in the promo field checks the length.
- **App (rider side):** `fetchRiderErrandDiscount` returns `"error"` on a failed read, and `settleAmount` treats error/loading as an unknown amount (never the full fee).
- **Admin `/promos`:**
  - Voucher rules form (`RewardRulesForm`, `setRulesAction` re-validates on the server with `parseRulesForm`);
  - a double-submit guard in every form;
  - Turn off asks first;
  - `Promise.allSettled`, so each card shows its own load error;
  - two-decimal pesos (`formatPeso`);
  - `min` dates in Manila (`manilaDate`) and `aria-describedby` on problems;
  - the budget-month note, and stuck reservations and rider-days at the cap under "Worth a look";
  - `loading.tsx` and a `PromosSkeleton` in the sidebar skeletons.
- **Docs:** status/feature rows (F9.1 106/106, F9.4 `[~]`), ADR-039 status and lifecycle wording, DATABASE §3c (`customer_vouchers` built), RISK M14 ✅ / M15 🔶, cron lists, SCALABILITY hot path, COMPLIANCE (account deletion vs `on delete restrict`), PHASE1_LOCKED, TEST_CHANGES (three entries, plus 24 → 22 functions), migration head (67 files).

## Decisions
- The `released` status is never set (a cancel returns the voucher to `issued` with `released_at`), so the admin filter needs no "released" option.
- The tracker's discount comes from the customer's own voucher row (reserved → computed like `voucher_discount`; spent → `applied_centavos`). A failed read keeps the last value.
- No campaign editing in admin yet: ops create a new campaign. Ending one early is not possible from the admin.

## Not done / loose ends
- `20260102090000` pushed to hosted 2026-12-22 after the drift check (December committed ₱0 = open face ₱0); new `reward_rules` columns confirmed.
- Races and Playwright still need Docker. Nothing has been tried on a phone.
- Spin raffle / 50% new-user voucher: dropped by the developer (2026-12-22). Instead the ₱20 × 2 welcome plays a gift-box reveal: `src/features/customer/WelcomeGift.tsx` (`WelcomeGiftHost` on the customer tabs; `claimWelcome` + `takeWelcomeGift` in `lib/vouchers.ts`; copy from `welcomeGift` in `voucher-labels.ts`, tested). Reduced motion shows it open. Not seen on a phone.

## Verification
- SQL on hosted, rolled back, with the migration: all 42 files green; `customer_vouchers` 106/106, `permission_matrix` 11/11 (rerun after the review fixes).
- `rls-reviewer` on the migration: no blockers. Its 2 fixes are applied (void lock order, drift guard), and so is its nit about the shared rider cap.
- Vitest: shared 709; mobile `settle-amount` 8, `vouchers` 7, `order-steps` 21; web-admin `promo-rows` 7. `pnpm verify`: exit 0, with shared 709, web-admin 35 and mobile 416 tests; typecheck, lint (no new warnings in touched files) and both builds ok. `check-tests`: 2567 still in place.

## For Rendyll
- New migration `20260102090000_customer_vouchers_hardening.sql` (after it is pushed, nothing to do). `fetchRiderErrandDiscount` now returns `number | "error"`. `request.tsx` gains `placeNeedsReview` in both Place paths and a Padeliver promo section, so watch for conflicts with Pabili-flow work.
