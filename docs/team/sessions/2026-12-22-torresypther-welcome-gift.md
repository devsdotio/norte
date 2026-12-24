---
date: 2026-12-22
dev: Torresypther
agent: claude-code
branch: xyp/customer-vouchers
features: [F9.1]
---

# F9.1: hardening on hosted, welcome gift box

## Goal
Push the F9.1 final-audit fixes and their migration, then build the welcome-voucher reveal.

## Done
- Commit `fb906df` (audit fixes and admin Promos hardening, details in `2026-12-21-torresypther-customer-vouchers-hardening.md`), pushed.
- `20260102090000_customer_vouchers_hardening.sql` pushed to hosted after a drift check (committed ₱0 = open face ₱0). The new `reward_rules` columns are confirmed.
- Commit `bcc15a2`: `apps/mobile/src/features/customer/WelcomeGift.tsx` (`WelcomeGiftHost` mounted in `app/(customer)/(tabs)/_layout.tsx`) is a gift box that drops in and opens on a tap with confetti and a voucher card. Reduced motion shows it already open.
  - `claimWelcome` / `takeWelcomeGift` in `lib/vouchers.ts` mean it plays once, after the claim that gave vouchers.
  - The copy comes from `welcomeGift` in `lib/voucher-labels.ts` (tested).

## Decisions
- Developer (2026-12-22): the welcome stays ₱20 off × 2 orders. The 50% new-user voucher and the spin wheel were dropped. Recorded under ADR-039.

## Not done / loose ends
- The gift animation has not been seen on a phone or on web.
- F9.1 is not merged to `staging`, and Rendyll has not been asked about it.
- Races and Playwright still need Docker.

## Verification
- Mobile Vitest: 51 files pass, 3 new tests for the gift copy. Typecheck and eslint show 0 errors on the touched files.
- Hosted: migration list up to date. SQL `customer_vouchers` 106/106 before the push (rolled back).

## For Rendyll
- Hosted is at head `20260102090000`; nothing to apply.
- The customer tabs layout now mounts `WelcomeGiftHost`.
