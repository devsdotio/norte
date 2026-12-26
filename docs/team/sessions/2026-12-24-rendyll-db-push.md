---
date: 2026-12-24
dev: Rendyll
agent: claude-code
branch: docs/handoff-2026-12-24-db-push
features: [F6.3, F7.5]
---

# Hosted push of audit, Xendit and fare migrations

## Goal
After F9.1 vouchers merged to `staging` (#109), check hosted against `staging`, run the full SQL suite on hosted once more, and push the 7 pending migrations.

## Done
- Checked `npx supabase migration list --linked`: hosted matched `staging` through `20260103090000_customer_vouchers_audit_fixes.sql` (F9.1, already on hosted); the 7 pending were all Rendyll's and all after it.
- Checked for overlap: none of the 7 redefines a function the voucher migrations define (`customer_apply_promo_code`, `customer_claim_welcome`, `rider_errand_discount` and the earlier voucher RPCs), and `20260103090000` doesn't touch `errand_settlements`, `rider_credit_topups`, `zone_fare_config`, `job_pin_reports`, `admin_set_zone_fare` or `admin_review_topup`.
- **Pushed to hosted 2026-12-24** (`npx supabase db push --linked`), then confirmed with `migration list`:
  - `20260103093000_audit_rider_safety_fixes.sql`
  - `20260103100000_cancel_case_cash_restore.sql`
  - `20260103110000_audit_pins_dates_settlements.sql`
  - `20260104090000_topup_methods.sql`
  - `20260104100000_xendit_topup_rpcs.sql`
  - `20260104110000_xendit_cron.sql`
  - `20260105090000_fare_change_confirmation.sql`
- Docs: "not on hosted" notes removed in `AGENTS.md`, `docs/PHASE1_STATUS.md`, `docs/FEATURES.md`, `docs/DATABASE.md`; WORKBOARD updated.

## Decisions
- Pushed before the admin deploy, per the agreed order. Accepted the short window where the deployed admin can't save fares or load the new Top-ups sections.

## Not done / loose ends
- **Admin not redeployed yet.** Until it is, fare saving (old 4-argument `admin_set_zone_fare` is dropped) and manual top-up approval (`admin_review_topup` now takes the verified amount) fail in the deployed admin.
- **Xendit Edge Functions not deployed, secrets not set.** `20260104110000` scheduled the 10-minute check and daily reconciliation in pg_cron; they fail on each run until `xendit-reconcile` exists. Harmless while Xendit is off, but noisy.
- App build not shipped. Browser checks (Change fare / PILOT_CHECKLIST O1, Top-ups badge and filters, "Delivery from ₱5") not done.
- `staging` is 25 commits ahead of `main` (voucher merge + docs); release when the admin is out.
- Xendit test key still needed for plan Task 1 and a test-mode run.

## Verification
- `node scripts/test-db-hosted.mjs --yes --with-migration …` (the 7 above), rolled back: **46/46 files pass**, including `permission_matrix` 11/11 (green now that the voucher functions are in staging's list), `customer_vouchers` 118/118, `xendit_topups` 139/139, `fare_change_confirmation` 35/35, `audit_fixes_2026_12_21` 26/26, `audit_fixes_2026_12_21_part2` 12/12.
- `db push` finished cleanly; `migration list --linked` shows local = remote through `20260105090000`.
- No code changed this session, so no typecheck/unit run.

## For Torresypther
- Hosted is now at `20260105090000`. Your next migration needs a later version.
- `admin_set_zone_fare` takes 6 arguments (reason, expected version id, typed zone name); `admin_review_topup` takes the verified amount. Any script or test calling the old forms will fail.
- Don't deploy the admin from a branch without #102/#104 and #98/#100 — the old admin breaks against hosted now.

## Later the same day: admin browser check

The admin runs **locally** (`pnpm --filter @norte/web-admin dev`, no hosted admin), so "redeploy" just means running it from the latest `staging`. Ran it from `staging` at `c981cc0` against hosted and checked in the browser (nothing saved or approved):

- **Zones → Change fare:** fare read-only until Change fare; reason required (counter), an unchanged fare refused ("This is the same as the current fare"). Test change ₱2 → ₱3 per km reached the review: "Per km (changed)", fee by distance old → new with differences (10 km ₱21 → ₱29, +₱8). Confirm: "bogo city" shows "That doesn't match Bogo City yet.", `aria-invalid`, **Save new fare** disabled. Cancelled; fare unchanged.
- **Top-ups:** page loads with "Xendit off · manual GCash on", Needs attention, Reconciliation findings, Xendit payments, Waiting for approval (empty), Recently reviewed (3 past test approvals). `?status=expired&day=2026-02-30` keeps the status, drops the impossible day, shows "No payments match" and Clear.
- **Sidebar:** "Delivery base ₱5.00" from the live zone fare.
- No console errors; no server errors in the dev log.

Not tried: the manual approve-with-verified-amount (no top-up waiting), one real fare save (PILOT_CHECKLIST O1 stays ⚠️ until then), the app's "Delivery from ₱5". Docs only, no test run.

## Later the same day: real fare save and history label (#114)

- **Fare save + revert** in the local admin against hosted: Bogo ₱2 → ₱3 per km (reason "Pilot checklist O1 test save; reverted right after", review, typed "Bogo City", "Saved."), then ₱3 → ₱2 (reason "Revert O1 test save: back to P2 per km"; the review showed the decreases, e.g. 10 km ₱29 → ₱21). Bogo is back to ₱5 first 2 km + ₱2/km; history has 5 versions. `PILOT_CHECKLIST.md` O1 → ✅.
- **Bug found and fixed (#114, admin only):** the history labelled every admin save "Set by migration" when the admin had no display name, although `created_by` was recorded. New `fareVersionAuthor(createdById, displayName)` in `apps/web-admin/src/lib/admin/fare-review.ts` → display name, "An admin", or "Set by migration" only when `created_by` is null; `FareVersion.createdBy` is now always the label (`lib/admin/fares.ts`, `zones/page.tsx`). 3 new tests. History now reads "An admin" on the 4 admin-saved versions and "Set by migration" on the ₱55 seed.
- Checks: admin typecheck, lint (0 errors, 2 existing warnings), tests 106/106, `check-tests` 3135 in place. `pnpm verify` not run in full.
- Still open: Xendit test account + 5 secrets (none set on hosted yet), then the 3 Xendit functions. Correction: the Xendit pg_cron jobs do **not** fail without setup — `xendit_cron` returns early when the `xendit_settings` row is missing.

## Later the same day: rider Jobs tab refetch (#117)

Closes the 2026-12-21 audit item "rider Jobs tab refetch". `useRiderWork` re-reads the job list on every poll and live update (15–30 s while working), and each new list made `app/(rider)/(tabs)/jobs.tsx` re-read every detail of every job (pin reports, receipt totals, drop-off photos, discounts, budget requests, seller proofs).

- New `apps/mobile/src/features/rider/job-details.ts`: `planJobDetailReads(active, loaded, sellerProofs)` → `{ full, budgetOnly, sellerOnly }`; `jobDetailsKey` = id + status; `hasBudget` moved here from `jobs.tsx`.
- A job is read in full only when new, its status moved, a receipt/discount read failed (not marked as read), or Retry. Other refreshes read only the budget request (while shopping — `customer_answer_budget` doesn't change any column the app selects) and a missing Padeliver seller proof (`customer_attach_seller_proof` doesn't touch `errands`).
- `jobs.tsx` merges per job instead of replacing the maps and drops jobs no longer in hand. Rider actions (drop-off photo, pin report, budget ask) already update state locally.
- Checks: mobile typecheck, tests 487/487 (7 new in `job-details.test.ts`), lint 0 errors / 245 warnings (unchanged), `check-tests` 3138 in place. **Not tried on a phone:** a budget answer should still show within a refresh; an in-transit job should make no detail reads.
