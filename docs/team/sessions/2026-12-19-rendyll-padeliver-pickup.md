---
date: 2026-12-19
dev: Rendyll
agent: claude-code
branch: fix/padeliver-pickup-proof
features: [F3.1, F5.2]
---

# Padeliver: no give-back after heading to the pickup

## Goal
From the codebase audit: a Padeliver rider who already had the parcel but hadn't tapped "on the way" could still give the job back, and the 30-minute timeout could do the same.

## Done
- Migration `supabase/migrations/20251223090000_padeliver_no_giveback_after_pickup.sql`: re-creates `rider_release_errand` (only `confirmed`) and `expire_stale_jobs` (gives back only `confirmed`). Both are copied from their current definitions, with only the status checks changed; grants are restated.
- `packages/shared/src/domain/rider-release.ts`: `RIDER_RELEASABLE_STATUSES` = `[Confirmed]`. The rider app hides "Give back" through `riderReleasable`, so no app change was needed.
- `packages/shared/src/domain/job-timeouts.ts`: `STUCK_JOB_STATUSES` adds `PickingUp`. The admin Errands page flags a pickup with no change for 2 h.
- New SQL test `supabase/tests/padeliver_pickup.test.sql` (6 checks); changed checks in `rider_release.test.sql`, `rider-release.test.ts` and `job-timeouts.test.ts` (logged in TEST_CHANGES).
- ADR-048; PHASE1_LOCKED, PAYMENTS, DATABASE, AGENTS, PHASE1_STATUS.

## Decisions
- Developer chose "No give-back after Head to pickup" over an ops alert or a 15-minute window (ADR-048).

## Not done / loose ends
- **Migration not on hosted.** Push with `npx supabase db push --linked` after merge.
- Database security review: nothing blocking; three stale comments fixed. It found a gap that predates this change: an ops cancel of a Padeliver in `picking_up` / `in_transit` opens no "to settle" case, so a parcel with the rider isn't recorded. Noted in ADR-048; follow-up.
- The rider isn't warned before tapping "Head to pickup" that give-back ends there; "Problem with this job? Contact Norte." shows after.

## Verification
- `node scripts/test-db-hosted.mjs --with-migration supabase/migrations/20251223090000_padeliver_no_giveback_after_pickup.sql`: all 34 SQL test files pass. Without the migration, the new test fails 5 of 6 checks.
- Shared tests for release and timeouts pass; `pnpm verify` (see PR).

## For <other dev>
- Apply migration `20251223090000` (`npx supabase db push --linked`) after merge. No app build needed; the admin Stuck flag for pickups comes with the next admin deploy.
