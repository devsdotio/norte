---
date: 2026-12-28
dev: Rendyll
agent: claude-code
branch: docs/audit-2026-12-28, fix/F9.1-account-delete-budget, fix/F9.1-budget-migration-locks, docs/F9.1-budget-on-hosted, docs/pilot-checklist-refresh
features: [F9.1, F1.15, all Phase 1 (audit)]
---

# Feature audit, reward-budget fix, pilot checklist refresh

## Goal
Audit every Phase 1 feature against the code, review the money and trust code, fix the docs drift, fix the
one real bug found, and refresh the pilot checklist for a phone test.

## Done
- **Audit** (PR #155): `docs/team/AUDIT-2026-12-28.md`. It holds a true status per feature with evidence, the
  money/trust findings ranked by severity, the docs drift list, 5 decisions for the developer and the code
  follow-ups. Design and plan are `docs/superpowers/specs/2026-12-28-feature-audit-design.md` and
  `docs/superpowers/plans/2026-12-28-feature-audit.md`.
- **Drift fixes** (PR #155):
  - `PHASE1_STATUS.md` + `FEATURES.md`: merged branches, migration head, stale "not on hosted" notes,
    F5.6 → ADR-067, F9.4 own row, 🟡 → 🔧 labels.
  - `PAYMENTS.md`, `ROADMAP.md`, the `DATABASE.md` §3c heading.
  - ADR-026 addendum, ADR-028, ADR-033 and ADR-054 status lines.
  - Dev A WORKBOARD block trimmed to current items.
- **Bug fix** (PRs #156, #157): `20260117090000_account_delete_reward_budget.sql`.
  - `account_delete` now gives a deleted customer's unused vouchers' face value back to
    `reward_budget_months.committed_centavos`, locking the months in order like `expire_customer_vouchers`.
  - It also runs a one-off reconcile of committed = open face value.
  - New SQL test `supabase/tests/account_delete_reward_budget.test.sql`.
  - `account_deletion.test.sql` setup counts its voucher against the budget (logged in `TEST_CHANGES.md`).
- **On hosted 2026-12-28.** The first push failed with 25P01, because `supabase db push` runs statements
  without a transaction. Nothing was applied. #157 moved the table locks inside the `DO` block. Checked on
  hosted afterwards:
  - the migration is recorded;
  - `account_delete` has the new body, service role only;
  - December has ₱40 committed = ₱40 open (no drift).
- **Docs** (PR #158): the migration is marked on hosted in `AGENTS.md`, `DATABASE.md`, `PHASE1_STATUS.md`
  and the WORKBOARD.
- **Pilot checklist** (PR #159): `docs/PILOT_CHECKLIST.md` rewritten:
  - a new 🧪 state ("built and server-tested, waits for the hand check");
  - a P1–P10 "Before the phone run" list;
  - rows for the features built since 2026-12-10;
  - a run order for two Android phones and the live admin.

## Decisions
- Audit depth: docs vs code for every feature, plus a code review of the money/trust features only (developer's
  choice).
- Decision-dependent wording was flagged, not changed: ADR-009 and ADR-013 prefund.
- `20260117090000` was edited in place after its failed push. It was merged but never applied anywhere, so this
  is allowed.

## Not done / loose ends
- **Developer decisions** (audit §4):
  1. F6.2 prefund: manual GCash proof (ADR-013) or PayMongo (ADR-066).
  2. Pay-the-store service fee on the quote, the estimate or the rider's receipt (§2 #2).
  3. Whether a suspended customer may delete and re-sign-up (§2 #3).
  4. Whether suspension should release an order waiting for a rider (§2 #4).
  5. Pilot scope of F1.5, cargo size and SOS.
- **Hosted ops settings** (read-only check 2026-12-28; see checklist P4–P7):
  - the go-online minimum is **₱10** (locked: ₱200);
  - Norte's GCash number and the support phone are **placeholders**;
  - **0 stores** are listed;
  - the reward budget is set for **December only**, so no vouchers are issued from 1 January.
- **Not fixed** (unverified or a code file):
  - `README.md` Xendit steps;
  - root `.env.example` Xendit keys (seen in a search hit, not opened: permission rule);
  - the `vouchers.ts` comment that names a non-existent `voucher_is_counted`.
- **Stale lapses in `PHASE1_STATUS.md` → Known lapses** (Engineering):
  - "Rider location is foreground-only" (F5.3 background location is built);
  - "KYC retention has no … purge job" (F1.16 built it).
- **Code follow-ups** (audit §5):
  - concurrency tests in `scripts/e2e/races.mjs`;
  - `kyc-upload` tests;
  - seller proof in web-admin (F3.4);
  - rider rates customer (F7.3);
  - cancel by agreement (F5.5).
- `main` is 24+ commits behind `staging`.

## Verification
- `pnpm typecheck`: exit 0.
- `pnpm test`: 1,592 passed (web-admin 210, shared 780, mobile 602).
- `node scripts/test-db-hosted.mjs --with-migration supabase/migrations/20260117090000_account_delete_reward_budget.sql`:
  all 57 SQL files pass (rolled back), before #157. After #157: account_delete_reward_budget 9/9,
  account_deletion 41/41, customer_vouchers 118/118, stores 54/54, permission_matrix 11/11.
- The new test failed 5/9 before the fix.
- `pnpm check:tests`: OK.
- `rls-reviewer` on the migration: no blockers. Comment and notice fixes applied.
- Nothing tried on a phone.

## For Dev B
- **Migration `20260117090000` is on hosted.** `account_delete` changed body, same signature and grants. If you
  touch vouchers or account deletion, start from this file.
- **`supabase db push` has no transaction around a migration file.** Put `lock table` / `lock_timeout` inside a
  `DO` block. `test-db-hosted.mjs` wraps everything in `BEGIN`, so it won't catch this.
- **Read `docs/team/AUDIT-2026-12-28.md` before claiming F9.x or F1.11 work.** §2 lists the voucher and trust
  findings: second-SIM self-dealing, the starter-cap side doors, the settle deadlock nit.
- **`PILOT_CHECKLIST.md` states changed.** ✅ now means checked by hand; most rows are 🧪 until the phone run.
