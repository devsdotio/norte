---
date: 2026-12-16
dev: Rendyll
agent: claude-code
branch: fix/job-timeouts
features: [F2.3, F5.2, F7.4]
---

# Timeouts for jobs and riders that stop moving

## Goal
An audit finding: only the 5-minute confirm window expired. A rider who accepted and went quiet held the errand, the customer's float and their own credit hold for good. A request nobody picked stayed open forever. A rider who closed Norte stayed "online".

## Decisions (developer, 2026-12-16)
| Case | Rule |
|------|------|
| Accepted (or heading to a Padeliver pickup), not started | **30 min** → the server gives the job back. The customer re-picks; that rider can't be picked for it again. |
| Goods or a parcel in hand (shopping / delivering) | Never changed by the server. Flagged **Stuck** for ops after **2 h** without a status change. |
| Nobody picked | **2 h** → cancelled, with a push to the customer. |
| Online, no location and no job | **30 min** → offline. |

## Done
- **Migration `20251221090000_job_timeouts.sql`:**
  - `errands.status_changed_at`, set by a trigger on every status change. Open errands are backfilled from their last status event, with `updated_at` left alone so Messages order and Realtime don't move. A partial index covers open statuses.
  - `errand_rider_releases.reason` adds `timeout`.
  - **Internal `expire_stale_jobs()`, run every minute by pg_cron (`expire-stale-jobs`):**
    - A give-back works as `rider_release_errand` does: the float, then the credit hold, then the release row, then `awaiting_rider`, then a status event (note `timeout`). Neither the credit release nor the event names an actor.
    - The rider gets a `job_cancelled` push. The customer gets `rider_unavailable` from the existing trigger.
    - A cancelled request gets `errand_cancelled`.
    - A rider counts as stale when `last_location_at` and `updated_at` are both over 30 minutes old and they have no errand from `awaiting_confirm` through `disputed`.
- **`PHASE1_BOGO`:** `acceptedJobTimeoutMinutes`, `unpickedErrandTimeoutMinutes`, `riderStaleOfflineMinutes`, `stuckJobAfterMinutes`.
- **`@norte/shared`:** `isErrandStuck` / `STUCK_JOB_STATUSES` (`domain/job-timeouts.ts`), with tests that pin the numbers to the SQL.
- **Admin Errands page:** a **Stuck · no change for N h** badge under the status.
- **Tests:** new SQL test `job_timeouts` (28). `permission_matrix` lists both new functions as internal.
- **Docs:** `PHASE1_LOCKED.md` row, `DATABASE.md` row.

## Not done / loose ends
- **Deploy order:** push the migration **before** deploying the admin. The admin now selects `status_changed_at`, and the Errands page and dashboard fail without it.
- **The Stuck badge only shows on the 50 newest errands** the page lists. A stuck job older than that wouldn't show; there's no separate stuck list.
- **Push wording:** the rider's timeout push reuses "Job cancelled — No need to go."
  - There is no new push kind, so no `send-push` redeploy is needed.
  - The customer app has no line saying "requests with no rider are cancelled after 2 hours".
- `AGENTS.md` and the `DATABASE.md` head line still name the head before #62/#63. Update them once all three merge.

## Verification
- `node scripts/test-db-hosted.mjs --with-migration supabase/migrations/20251221090000_job_timeouts.sql`: all SQL files pass on hosted, rolled back, including `job_timeouts` 28/28. One file hit a Supabase 502 and passed on a rerun.
- `rls-reviewer`: nothing blocking; money is safe. Applied: the backfill touches only open errands and leaves `updated_at` alone; the credit release has no actor; a real second-run test.
  - Left as nits: the job_cancelled push wording; a rider whose action races the sweep sees "errand not found"; the cron block has no exception wrapper (hosted runs cron already).
- First run on hosted (counted read-only, rolled back): **gives back 0 jobs, cancels 1 old unpicked request, takes 0 riders offline**; 1 job shows as Stuck.
- `pnpm test`: shared 608, mobile 326, admin 28. `check:tests`: OK. Admin `tsc`: clean.
- Not run together with #62 / #63's migrations. They touch other functions.

## For Torresypther
- After merge: `npx supabase db push --linked`, then deploy the admin.
- After that, ops sees **Stuck** badges on the Errands page.
