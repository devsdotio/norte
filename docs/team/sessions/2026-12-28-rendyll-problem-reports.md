---
date: 2026-12-28
dev: Rendyll
agent: claude-code
branch: feat/F7.4-problem-reports
features: [F7.4]
---

# Post-delivery problem reports (disputes) + ops cancel reason

## Goal
A code-only audit (not docs) found two gaps in the errand lifecycle: nothing happened after delivery if something
was wrong, and the reason ops typed when cancelling was saved but never shown. Build both. PR #149 → `staging`.

## Done
- **Shared** (`packages/shared`):
  - `src/domain/problem-reports.ts` (+ test): kinds missing_item / wrong_item / damaged / overcharged / other; outcomes rider_refunded / rider_fixed / no_fault_found / customer_mistake; `canReportProblem`, `problemReportDeadline`, `checkProblemReport`, `checkProblemResolution`, `problemPhotoPath`, `PROBLEM_PHOTOS_BUCKET`.
  - The test reads the migration and fails if the SQL limits drift from these rules.
  - `PHASE1_BOGO.problemReportWindowHours: 48`; push kind `problem_resolved` in `CUSTOMER_PUSH_KINDS`.
- **Migration `20260114090000_errand_problem_reports.sql`**:
  - `errand_problem_reports`: one per errand, customer reads own, no client writes, check constraints on the closed shape.
  - Private bucket `errand-problem-photos`, with internal helper `problem_photo_uploads_pending()` (cap 10 pending uploads).
  - RPC `customer_report_problem(p_errand_id, p_kind, p_note, p_claimed_centavos, p_photo_paths)`: client. Requires a delivered errand and settlement ≤ 48 h ago; photos ≤ 3, own folder, real images, not in another report. A retry with the same report returns it again.
  - RPC `admin_resolve_problem_report(p_admin_id, p_report_id, p_outcome, p_refunded_centavos, p_rider_at_fault, p_note)`: service role, `assert_admin_actor`, refuses a party admin, closes once, pushes `problem_resolved`.
  - `push_outbox_kind_check` gains `problem_resolved`.
  - `photo_purge_candidates` holds an errand with an open report and keeps report photos.
- **SQL tests:** `supabase/tests/problem_reports.test.sql` (51); 3 rows in `permission_matrix.test.sql`.
- **Edge Functions:** `send-push/push.ts` copy for `problem_resolved` (no outcome or amount in the push). `purge-photos/purge.ts` `BUCKETS` gains the bucket, and a new test in `purge.test.ts` keeps it in step with the newest `photo_purge_candidates`.
- **App** (`apps/mobile`):
  - `src/lib/problem-reports.ts` (+ test), with a prototype version in `src/prototype/backend.ts`.
  - `src/features/customer/ProblemReportCard.tsx` under a delivered errand (folded link → form → open/closed card), wired through `CustomerHomeView` and `app/(customer)/request.tsx` (photo upload, then RPC).
  - `src/lib/cancel-reason.ts` (+ test) shows the ops reason, or the no-rider timeout, on the customer's cancelled errand (`ErrandTracker`, new `cancelReason` prop).
- **Admin** (`apps/web-admin`): `lib/admin/problem-reports.ts` (`assertAdmin`, service client), `lib/admin/problem-report-photos.ts` (+ test), `components/errands/problem-reports-table.tsx`, `problem-resolve-control.tsx`, `resolveProblemReportAction` and an **Errands → Problems** tab.
- **Docs:** AGENTS (migration head, 84 files), DATABASE (implementation row), FEATURES / PHASE1_STATUS (F7.4), PHASE1_LOCKED (problem report numbers), WORKBOARD.

## Decisions
Asked and answered by Rendyll:
- **The errand stays `delivered`.** The report is a separate case row. Moving it to `disputed` would have touched 21 migrations that count `delivered` (finance, earnings, trust, vouchers), and `disputed` is treated inconsistently today.
- **48 h window, customer only.** Riders already have pin reports, handoff reviews and chat reports.

Made while building:
- Norte moves no money; a refund is the rider paying the customer back and is only recorded.
- The rider is not shown reports in the app in v1; ops call them.
- No new ADR; these sit under F7.4.

## Not done / loose ends
- **Migration not on hosted** and functions not redeployed (see below).
- **Not tried on a phone.**
- **The rider doesn't see why their job was cancelled.** The rider app has no cancelled-job screen (the job just drops off the list). The cancel reason is customer side only; this could be its own small PR.
- Accepted from the `rls-reviewer` pass (nits):
  - two reports at once could share a photo;
  - photo type comes from storage metadata;
  - the report row has no `zone_id`;
  - the cap of 10 pending uploads can be passed by parallel uploads (same as item photos; commented).
- Next to build, from the audit:
  - the live store directory (it only exists in prototype mode, so live customers see no stores);
  - the privacy notice is still a DRAFT placeholder that contradicts in-app account deletion;
  - the app version is still 0.0.1.

## Verification
- `pnpm typecheck` passes.
- `pnpm test`: shared 767, mobile 586, admin 202. All pass.
- `pnpm verify` passes: the above, plus Edge Function tests and the admin and app builds.
- Hosted SQL tests, rolled back (`node scripts/test-db-hosted.mjs --with-migration …`):
  - `problem_reports` 51/51 and `permission_matrix` 11/11 on the final migration;
  - the full suite (54 files) passed on an earlier version of the migration.
- The `rls-reviewer` subagent found nothing blocking; its photo-path customer filters are applied.
- PR #149: GitHub checks pass, mergeable, Auto-fix on.

## For torresypther
- After #149 merges, someone runs `pnpm test:db:hosted`, then `npx supabase db push --linked` (applies `20260114090000`), then redeploys **`send-push`** and **`purge-photos`**. Until then the app's report link and the admin Problems tab return errors.
- New push kind `problem_resolved` (customer). Any new push kind must also go into `push_outbox_kind_check`, and the newest one is now in `20260114090000`.
- Any later redefinition of `photo_purge_candidates` must keep the new bucket and the open-report hold; `purge.test.ts` checks the bucket list.
