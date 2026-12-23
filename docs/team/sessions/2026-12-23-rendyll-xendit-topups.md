---
date: 2026-12-23
dev: Rendyll
agent: claude-code
branch: feat/F6.3-xendit-topups
features: [F6.3]
---

# Xendit GCash top-ups for rider commission credit

## Goal
Let riders top up commission credit by paying with GCash through Xendit, with no admin approval: every payment credited exactly once, webhooks handled safely, and a daily reconciliation against Xendit. Rider top-ups only (not customer prefund, F6.2).

## Done
- Design `docs/superpowers/specs/2026-12-23-xendit-topups-design.md`, plan `docs/superpowers/plans/2026-12-23-xendit-topups.md`, ADR-053. Built task by task with a review per task and a whole-branch review. **PR #98 merged to `staging`** (merge `25c3e31`).
- Migrations (**not on hosted**):
  - `20260104090000_topup_methods.sql`: `rider_credit_topups` gets `method` (`gcash_manual` | `xendit`), Xendit ids, `checkout_url`, `expires_at`, `paid_*`, `fee_centavos`, `flag`, `resolved_note`; statuses now `pending/approved/rejected/expired/failed/cancelled/review`; one open Xendit row per rider. New tables `payment_webhook_events`, `xendit_reconciliation_runs`, `xendit_reconciliation_items`, `xendit_settings`. `payment_settings` gains `xendit_topups_enabled` (false), `manual_topups_enabled` (true), `xendit_payment_expiry_minutes` (30). `admin_review_topup` now takes `p_verified_amount_centavos` (ops types the amount seen in GCash; a mismatch is refused). `rider_request_topup` / `rider_credit_summary` count manual rows only.
  - `20260104100000_xendit_topup_rpcs.sql`: `rider_start_xendit_topup`, `rider_cancel_xendit_topup`, `xendit_attach_payment_request`, `xendit_mark_start_failed`, `xendit_record_webhook`, `xendit_finish_webhook`, `xendit_settle_topup` (row lock + ledger unique index = exactly once), `admin_resolve_topup_review`, `xendit_record_fee`, reconciliation run/item RPCs, `xendit_pending_for_sweep`, `admin_resolve_reconciliation_item`. `push_on_topup_review` fires on any change into approved/rejected.
  - `20260104110000_xendit_cron.sql`: `xendit_reconcile_dispatch`; pg_cron `xendit-sweep` (every 10 min) and `xendit-daily` (03:00 Manila).
- Edge Functions: `xendit-topup` (rider JWT), `xendit-webhook` (`verify_jwt = false`, `x-callback-token`), `xendit-reconcile` (bearer `RECONCILE_SECRET`); shared `_shared/xendit.ts`, `_shared/token.ts`; fixtures `_shared/fixtures/xendit/*.json` (from Xendit's docs).
- Rider app: Pay with GCash on `apps/mobile/app/(rider)/credit.tsx` (polls on return, restarts its window when the app comes back), `src/lib/rider-credit.ts` (tolerates the old database until `db push`), shared `topupStatusLabel` in `packages/shared/src/domain/topup-status.ts`.
- Admin: public `/pay/return` (exact-path early return in `lib/supabase/middleware.ts`, no session/cookies, only links to `norte://credit?topup=<uuid>`), Top-ups page sections (Xendit payments, Needs attention, manual queue), Settings switches, dashboard tile.
- Docs: ADR-053, PAYMENTS, PHASE1_LOCKED, DATABASE, COMPLIANCE, AGENTS (head `20260104110000`), PHASE1_STATUS/FEATURES F6.3 row, README → "Xendit top-ups" (setup, deploy order, manual daily re-run).

## Decisions
- Norte absorbs Xendit's fee: credit = amount paid; the fee is only recorded (`fee_centavos`).
- Manual GCash stays as an ops-switched fallback (on by default); Xendit off by default.
- Credit only from values fetched from Xendit, never the notification body.
- A paid payment whose amount/currency/reference doesn't match goes to `review`; ops credits the paid amount or closes it with a note.
- Norte uses the expiry Xendit returns (GCash may fix it at 15 min). The app opens checkout with `Linking.openURL` (no new native dependency).

## Not done / loose ends
- **Plan Task 1:** record real Xendit responses in test mode — needs a Xendit test key; field names are from Xendit's docs until then.
- Not run: `scripts/e2e/races.mjs` ("xendit settle twice at once"), any Xendit test-mode run, any phone check.
- Deferred minors (none money-affecting): checkout-host allowlist, sweep index at scale, settle compares the requested amount (confirm with the test key), webhook payload retention to decide.
- `apps/mobile/.env` lists `SEMAPHORE_KEY` (names only seen): a server SMS key that belongs only in Supabase secrets.

## Verification
- `pnpm typecheck` clean; `pnpm test`: shared 700, mobile 453, web-admin 59; `pnpm test:functions` 136/136 (2026-12-23, on `staging` after the merge).
- `pnpm verify` exit 0 after the docs task.
- Hosted SQL, rolled back, with all six unpushed migrations (3 audit + 3 Xendit): 43/44 files pass, `xendit_topups` 139/139; `permission_matrix` fails only on the voucher functions already on hosted.

## For Torresypther
- Merge `xyp/customer-vouchers` into `staging` first: hosted already has its migrations, so `db push` of the audit (`20260103*`) and Xendit (`20260104*`) migrations waits for it. Its `permission_matrix` list should make that test green.
- **Deploy order:** `db push` (Rendyll's OK) → admin deploy → app build/OTA. The admin Top-ups page and the manual queue fail without the new columns.
- `admin_review_topup` has a new 5th argument `p_verified_amount_centavos`; any caller must pass it.
- New Supabase secrets before Xendit goes on: `XENDIT_SECRET_KEY`, `XENDIT_WEBHOOK_TOKEN`, `XENDIT_MODE`, `RECONCILE_SECRET`, `TOPUP_RETURN_BASE_URL`, plus the `xendit_settings` row (README → Xendit top-ups).

## Later the same day: admin follow-ups (#100)
- `feat/F6.3-xendit-admin-followups`, **merged to `staging` as #100** (`69e83a6`). No SQL.
- Sidebar badge: `countPendingTopups` (`apps/web-admin/src/lib/admin/credit.ts`) now adds Xendit rows in `review` and open `xendit_reconciliation_items` to manual top-ups waiting; each part counts 0 when unreadable, so the manual count still shows before `db push`.
- Xendit payments list: status + Manila-day filter through a GET form (`components/credit/xendit-filter-form.tsx`); `parseXenditFilter` (`lib/admin/xendit-filter.ts`, 7 tests) keeps only a known status and a real, non-future day, as a half-open UTC window.
- Not checked in a browser (needs admin login, and hosted has no Xendit tables yet): try the filter and badge after `db push`.
- Verification on `staging` after the merge: `pnpm typecheck` clean; `pnpm test` shared 700, mobile 453, web-admin 65; admin lint (2 existing KYC warnings) and build pass; `check-tests` 2912 in place.
