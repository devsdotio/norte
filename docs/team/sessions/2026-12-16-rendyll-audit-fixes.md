---
date: 2026-12-16
dev: Rendyll
agent: claude-code
branch: fix/db-audit-money-location
features: [F2.2, F2.5, F2.6, F5.2]
---

# Code audit, then four database fixes

## Goal
Audit the whole codebase against the feature list using the code only (not the status docs), then fix the four
most serious database bugs it found.

## Done
- **Audit** (code-based, reported in chat). Main gaps:
  - No code at all: social sign-in, stores table and search, fastest rider, cargo size use, multi-stop, background GPS, offline/SMS fallback, prefund, trip share, SOS, rider profile edit requests, rewards.
  - Partial: selfie liveness is a plain photo; no barangay or NBI clearances; the rider can't rate the customer; no support contact; no disputes queue.
- **Migration `20251219090000_audit_receipt_tip_matching_fixes.sql`:**
  1. `rider_submit_receipt` requires the rider's own upload in Storage (`errand-receipts`) and stores the type Storage recorded, as `rider_submit_dropoff_proof` already does.
  2. `rider_settle_errand` records no tip; `p_tip_centavos` is ignored so older apps still settle (ADR-046).
  3. `quote_rider_fees` uses `rider_location_is_fresh` (10 min) instead of its own 5-minute rule, and rounds each rider leg up to 100 m before pricing, since the quote rows are the customer's.
  4. New client RPC `customer_match_riders(p_errand_id)`: the caller's own errand awaiting a rider, origin = store pin or drop-off, distance rounded to 100 m. Riders who gave the errand back or hold another errand are left out, then the list is cut to 20, sorted by the rounded distance. `match_riders_nearby` is now internal.
- **App:**
  - `matchRidersForErrand(errand)` replaces `matchNearbyRiders` (`apps/mobile/src/lib/errands.ts`); `request.tsx` no longer falls back to phone GPS.
  - The tip field and row were removed from the settle card (`ActiveJobCard.tsx`, `jobs.tsx`, prototype jobs and backend).
- **Tests:** new `supabase/tests/audit_fixes.test.sql` (19). The fixture changes are logged in `docs/team/TEST_CHANGES.md`.
- **Docs:** `DATABASE.md` status (also the head was stale at `20251216090000`), `AGENTS.md` head, `PAYMENTS.md` (no tip), ADR-046.

## Decisions
- Tips: the developer asked to drop the field rather than cap it (ADR-046).
- `customer_match_riders` still returns `available_float_centavos`, because the picker shows "can front ₱X". That is unchanged behaviour, but only for the customer's own errand now.

## Not done / loose ends
- Not committed, no PR, migration **not pushed to hosted**.
- Other audit bugs are still open:
  - `rider_update_location` has no coordinate or zone check and no rate limit.
  - Nothing times out confirmed, purchasing or in-transit jobs, or takes stale riders offline.
  - A rider can cancel in transit with no consequence.
  - Commission `0.12` is hardcoded in SQL.
  - Suspended customers see only a raw error.
  - Receipt and drop-off photos upload raw, with GPS data in them.
- `.expo/types/router.d.ts` (git-ignored) is stale locally: `pnpm typecheck` fails on `"/sukis"` until `expo start` regenerates it.

## Verification
- `node scripts/test-db-hosted.mjs --with-migration supabase/migrations/20251219090000_…sql`: all 30 SQL files pass, rolled back, including `audit_fixes` 19/19, `permission_actors` 320/320 and `permission_matrix` 11/11.
- `rls-reviewer` on the migration: nothing blocking. Its two fixes (round the rider leg in `quote_rider_fees`; cut the list to 20 after the busy/released filters) are applied. Its nits are left: the exact `available_float_centavos` the picker shows, and no rate limit on `customer_match_riders`.
- Mobile: `vitest` 40 files / 326 tests pass; `tsc` passes apart from the stale `/sukis` route type; eslint shows no errors (warnings only).
- `node scripts/check-tests.mjs`: OK, 1827 tests in place.
- Not checked on a phone.

## For Torresypther
- Apply migration `20251219090000` after merge (`npx supabase db push --linked`).
- Apps must call `customer_match_riders(p_errand_id)`; `match_riders_nearby` now refuses client roles. The installed app keeps working only if updated together with the migration, since old builds call `match_riders_nearby`.
- No tip on settle: `settleErrand` no longer takes `tipCentavos`.
