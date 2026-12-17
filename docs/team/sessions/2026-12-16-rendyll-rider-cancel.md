---
date: 2026-12-16
dev: Rendyll
agent: claude-code
branch: fix/rider-cancel-after-pickup
features: [F5.2, F7.4]
---

# Riders can't cancel a job

## Goal
An audit finding: `cancel_active_errand` let the errand's rider cancel at any stage, even with the customer's goods or parcel in hand, with no consequence. A Padeliver parcel in hand didn't even open a case. The rider app never offers this cancel, but any rider can call it directly.

## Decision (developer, 2026-12-16)
Riders can't cancel at all. Before buying or picking up, they give the job back (`rider_release_errand`) and the customer re-picks. After that, they contact Norte and ops cancels (`admin_cancel_errand`), which already opens the "to settle" case. The customer keeps their rule: cancel only while the rider has just accepted.

## Done
- **Migration `20251222090000_customer_only_cancel.sql`:** `cancel_active_errand` (body from 20251204150000) now refuses the errand's rider with 42501: "You can't cancel a job. Before you buy or pick up, give it back. After that, contact Norte." It is the customer's only while `confirmed`.
- **New SQL test `rider_cancel` (12):**
  - the rider is refused while accepted, shopping, heading to a pickup, and with the parcel in hand;
  - giving the job back still works;
  - ops cancels and the case opens;
  - the customer still cancels while confirmed.
- **Fixtures:** tests and e2e scripts that used a rider cancel to set up a cancelled errand or a case now use an ops cancel. A `pg_temp.ops_cancel` helper calls `admin_cancel_errand` with a dedicated test admin.
  - Changed titles and expectations are logged in `TEST_CHANGES.md`.
  - SQL: `cancel_goods_cases`, `customer_sukis`, `customer_track_record`, `errand_chat`, `errand_ratings`, `rider_credit`, `errands_realtime`, `permission_actors`, `push_notifications`.
  - e2e: `flows/cancel-to-settle`, `races` (ops cancel vs rider settle), `seed-devices`.
- `@norte/shared`: the `ACTIVE_CANCELLABLE` doc no longer says riders may cancel.
- **Docs:** `PHASE1_LOCKED.md` row, `PAYMENTS.md` (cancelled after start), `DATABASE.md` row.

## Not done / loose ends
- **No app change needed:** the rider app never called `cancel_active_errand`, and the job card already says "Problem with this job? Contact Norte." (`ActiveJobCard.tsx`).
- **e2e scripts not run:** there is no local Docker stack here. Syntax was checked.
- **Gap left open:** a Padeliver rider can still give the job back while `picking_up`. That relies on them tapping "on the way" once the parcel is in hand, so a rider holding it without tapping can still hand it back. A pickup photo would close it.
- `rls-reviewer`: nothing blocking; no other client path lets a rider end a job after shopping or pickup. Applied: grants restated, a comment on the customer-and-rider case, an unused test branch dropped, a stale test comment fixed.
- **ADR-038 is unaffected:** "cancel by agreement" (an unavailable item, with the customer's confirm) is still planned. It would be its own RPC, not this one.
- `AGENTS.md` and the `DATABASE.md` head line wait for #62/#63/#64 to merge.

## Verification
- `node scripts/test-db-hosted.mjs --with-migration supabase/migrations/20251222090000_customer_only_cancel.sql`: all SQL files pass on hosted, rolled back. `rider_cancel` 12/12, `permission_actors` 322/322.
- `check:tests`: OK. Shared tests pass.

## For Torresypther
- After merge: `npx supabase db push --linked`.
- After that, a rider who needs out of a job after shopping or pickup must call ops, and ops cancels it from admin Errands.
