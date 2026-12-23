---
date: 2026-12-23
dev: Rendyll
agent: claude-code
branch: fix/audit-2026-12-21, fix/audit-2026-12-21-part2
features: [F1.3, F2.2, F2.5, F2.6, F2.8, F3.4, F5.6, F7.4, F7.x]
---

# Audit fixes 2026-12-21 (PRs #93, #94)

## Goal
Audit the whole repo (security, money, bugs, performance), then fix what it found.

## Done
**PR #93 · `fix/audit-2026-12-21`** (commits `7f67ae5`, `2c1f080`)
- `20260103090000_audit_rider_safety_fixes.sql`:
  - `customer_match_riders` no longer returns the rider's cash in `available_float_centavos`. It returns the errand's own item budget on a rider-fronts-COD Pabili, otherwise 0. It also leaves out the caller's own rider account.
  - `fastest_make_offers` / `rider_accept_offer`: no offers or accepts on your own order.
  - `rider_advance_errand`: a rider-fronts-COD Pabili can't go purchasing → in_transit; only `rider_submit_receipt` moves it.
- `20260103100000_cancel_case_cash_restore.sql`:
  - new columns `declared_cash_reduced_centavos`, `declared_cash_after_cancel_centavos`, `cash_restored_centavos` on `errand_cancel_cases`;
  - `admin_resolve_cancel_case` caps "paid back" at the spent amount and gives the declared cash back (nothing bought / goods returned: all; paid back: that amount; kept: none), unless the rider re-declared since, and never above the tier cap.
- Mobile: `RiderPicker.tsx` no longer shows "can front ₱X".
- Shared: `canRiderAdvance` takes a settlement mode and mirrors the receipt rule.
- Admin:
  - `safeNextPath` rejects control characters (`/%09/evil.com`) and is used in `middleware.ts` too;
  - the "paid back" field uses `pesoInputToCentavos`.
- SQL test `audit_fixes_2026_12_21.test.sql` (26).

**PR #94 · `fix/audit-2026-12-21-part2`** (commits `cd4e3eb`, `9066363`, stacked on #93)
- `20260103110000_audit_pins_dates_settlements.sql`:
  - `job_pin_reports` is unique per pin **per rider** (`job_pin_reports_one_per_rider_pin`), and `rider_report_wrong_pin`'s ON CONFLICT matches;
  - `customer_track_record` / `admin_customers` count distinct pins;
  - `rider_save_identity`, `rider_save_vehicle` and `rider_assert_kyc_complete` use the Asia/Manila day, not `current_date`;
  - `errand_settlements` is append-only: no INSERT/UPDATE/DELETE/TRUNCATE for service_role or the app roles.
- `send-push/push.ts`:
  - 10 s `AbortSignal.timeout` on every fetch;
  - `push_finish` is tried 3×; if it never succeeds, the run stops claiming and returns 502.
- Admin:
  - every date formatted with `timeZone: "Asia/Manila"`, enforced by `src/lib/dates-timezone.test.ts`;
  - dashboard fees come from `errand_settlements`, and both reads are paged;
  - `fetchCustomers` is capped at 300 and returns `{ rows, more }`;
  - `pin-reports.ts` counts distinct pins;
  - deleted `lib/supabase/client.ts`.
- Mobile: the fastest-rider poll in `app/(customer)/request.tsx` has an in-flight guard and pauses in the background.
- SQL test `audit_fixes_2026_12_21_part2.test.sql` (12).

## Decisions
- Migrations were renamed from `20260101090000`/`20260101100000` to `20260103…`. Dev B's F9.1 vouchers already use those versions on hosted, so `db push` would have skipped ours.
- `customer_match_riders` keeps the `available_float_centavos` column so installed builds still parse the row. Only its meaning changed.
- Cash given back on a cancel case errs low: with two open cases for one rider, the earlier one gives back nothing.
- The wrong-pin flag counts a pin once, however many riders reported it.

## Not done / loose ends
- **Top-up review** credits the amount the rider typed. The fix is for ops to enter the amount seen in GCash. That changes the ops process, so it **needs a decision** before building.
- The rider Jobs tab reloads every job's details on each 15 s refresh. It's small at pilot size, and caching risks showing a budget answer late. Left as is.
- Still open from the audit, not built: GCash reconciliation / CSV export, revenue report, refunds and disputes, settings history, BIR receipts. The customer doesn't confirm the cash amount at the door. Admin Errands still shows the newest 50 with no paging.
- `pnpm verify` (with builds) not run. Nothing tried on a phone or in the browser.

## Verification
- `pnpm typecheck` passes.
- `pnpm test`: 684 shared, 402 mobile, 33 admin.
- `pnpm test:functions`: 35.
- `check:tests`: all 2567 existing tests in place.
- Lint: mobile 245 warnings, at its limit.
- Hosted SQL, rolled back, 2026-12-23:
  - #93 with both migrations: 41 of 42 files green, including `audit_fixes_2026_12_21` 26/26. The one failure, `permission_matrix`, already fails on hosted: the F9.1 voucher functions aren't in staging's list.
  - #94 with all three migrations: `audit_fixes_2026_12_21_part2` 12/12, `proof_of_delivery` 45/45, `customer_track_record` 30/30, `errand_ratings` 34/34, `kyc_review` 40/40.
- `rls-reviewer` ran on both migrations; its findings are fixed.

## For Torresypther
- **Merge order:** your `xyp/customer-vouchers` goes to staging/main first, then #93, then #94. Hosted already has your `20260101090000`–`20260102090000`. `npx supabase db push --linked` refuses to run until this branch has them too. After that, push `20260103090000`–`20260103110000`. Rendyll gives the OK to push.
- None of your voucher migrations redefines a function changed here; you only touch `settle_errand_at_door`. Your `settle_errand_at_door` INSERT into `errand_settlements` still works: it's SECURITY DEFINER, owned by postgres.
- `permission_matrix` needs your 21 voucher functions in `expected_fn` (your branch already has them).
- Your 2026-12-20 audit findings 3, 6, 7 and 10 are covered by #93.

## Later the same day: merges and PR flow (ADR-052)
- **Merges:** #93, then #94, were merged into `main`, which left `staging` 9 commits behind.
- **New rule (ADR-052, developer's decision):** every PR targets `staging`, and `main` only takes PRs from `staging`.
  - The rule is in `AGENTS.md` (rule 11), `CLAUDE.md` (session protocol step 2) and `docs/team/README.md` (rule 6).
  - `/feature-start` branches from `origin/staging`; `/handoff` compares against `origin/staging`.
- **Syncing the branches:**
  - #95 (`docs/staging-first-prs`, cut from `main`) went into `staging`: it brought in `main`'s 9 commits plus the ADR-052 docs.
  - #96 (`staging` → `main`) went into `main`.
  - The two branches now have identical files; `main` has one extra merge commit (#96's).
- **Verification:** markdown and skill text only since the earlier handoff, so typecheck and tests were not re-run. The earlier run in this session: typecheck clean, 684 shared, 402 mobile, 33 admin, 35 Edge Function.

## For Torresypther (added)
- Cut new branches from `origin/staging` and open PRs with `--base staging`. Never open a PR into `main` except from `staging` (ADR-052).
- `xyp/customer-vouchers` should target `staging`. After it merges, the three audit migrations (`20260103090000`–`20260103110000`) can be pushed to hosted, with Rendyll's OK.
