---
date: 2026-12-16
dev: Rendyll
agent: claude-code
branch: fix/rider-location-checks
features: [F5.2, F5.3]
---

# Server checks on rider location updates

## Goal
An audit finding: `rider_update_location` stored any point, as often as it was sent. Add coordinate, zone and rate
checks.

## Done
- **Migration `20251220090000_rider_location_checks.sql`:**
  - **Internal `rider_checked_point(zone, lng, lat)`:**
    - Coordinates must be real and in range (NaN and infinity are refused).
    - The zone must still be enabled, and the point must be inside its boundary or within 1 km of it.
    - It raises an error the rider can read: "That location isn't valid…" / "You're outside Bogo City…".
  - **`rider_update_location`:** reads the presence row without a lock and skips the write without an error if the last position is under 5 s old, so a skipped call never locks the hot row. Otherwise it makes one conditional write (still online, same zone, nothing newer stored).
  - **`rider_set_online`:** a position sent with going online is checked the same way, so going online from outside the zone is refused.
- `PHASE1_BOGO.riderZoneBufferMeters` (1000) and `riderLocationMinWriteSeconds` (5), tested against the SQL in `packages/shared/src/domain/rider-location-checks.test.ts`. That test also checks that 5 s stays below the app's 15 s send interval.
- New SQL test `supabase/tests/rider_location_checks.test.sql` (19). `permission_matrix` lists the helper as internal.

## Decisions
- **Outside the zone:** nothing is stored and the rider sees why. No forced offline: after 10 minutes the stale position stops them being offered (`rider_location_is_fresh`).
- **No approval check on each update:** "online" already implies approved, because `rider_profiles_force_offline` takes riders offline on suspension or send-back, and it saves a lock on the hot path.
- **Too-soon updates:** skipped silently rather than refused, so the app doesn't show an error for a harmless double send.
- **The 1 km buffer is a judgement call** for GPS drift and roads along the edge. Ops can't change it; it is in SQL and mirrored in `PHASE1_BOGO`.

## Not done / loose ends
- Not committed. The PR waits for #62, which touches the same doc lines (`AGENTS.md` and the `DATABASE.md` head line are left for after #62 merges).
- No speed or jump check on the server; the app filters jumps (`shouldPushFix`).

## Verification
- `node scripts/test-db-hosted.mjs --with-migration supabase/migrations/20251220090000_rider_location_checks.sql`: all 30 SQL files pass, rolled back, including `rider_location_checks` 19/19.
- `rls-reviewer`: nothing blocking. Applied: no lock on a skipped update; disabled zones refused; a test title corrected. Left as noted: going online again has no 5 s limit (the app never does this); a rider who leaves the zone keeps looking fresh for up to 10 min; going online without GPS keeps the old position fresh (pre-existing).
- Shared vitest: the new file's 3 tests pass.
- Not tested together with `20251219090000` (#62). The two touch different functions.

## For Torresypther
- After merge: `npx supabase db push --linked`.
- A rider outside Bogo City (beyond 1 km) can't go online and their position isn't updated.
