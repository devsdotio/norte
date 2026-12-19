---
date: 2026-12-19
dev: Rendyll
agent: claude-code
branch: fix/photo-leftovers
features: [F2.5, F3.4, F5.5]
---

# Rider photo leftovers and chat photo retries

## Goal
From the codebase audit: a retaken or refused receipt photo, and a drop-off photo replaced by a retake, stayed in Storage because riders had no delete policy in those buckets. A retried chat send uploaded its photo again.

## Done
- Migration `supabase/migrations/20251224090000_rider_photo_leftovers.sql`: helper `job_photo_is_recorded` (security definer) and two DELETE policies on `storage.objects`. The job's rider may remove their own photos that aren't recorded: receipts while purchasing or in transit, drop-off photos while in transit. Recorded photos, customers' files and anything after delivery stay.
- `apps/mobile/src/lib/upload-once.ts`: `takeLeftovers` returns the errand's other uploads in the bucket once one is recorded.
- `errand-receipts.ts`: after `rider_submit_receipt` succeeds, removes the leftovers (best effort).
- `job-proofs.ts`: reads the recorded drop-off photo first; after `rider_submit_dropoff_proof` succeeds, removes the replaced photo and leftovers (best effort).
- `errand-chat.ts`: remembers chat photos already uploaded; a retried send skips the upload.
- Database security review: one blocker, fixed. A delete racing `rider_submit_receipt` / `rider_submit_dropoff_proof` could remove the photo being recorded (a rider could record a total and destroy the receipt). The helper is now VOLATILE plpgsql that takes FOR SHARE on the errand row first, so the delete waits for the recording; it also counts seller screenshots as recorded, filters by errand id (indexed), and returns "recorded" for anyone but the job's rider.
- `permission_matrix.test.sql`: one row added for the new function, as that file asks; no check changed.
- Tests: SQL `rider_photo_leftovers` (16 checks; the two "can be removed" checks fail without the migration); `photo-leftovers.test.ts` (7; the four behaviour tests fail on the old code). No existing test changed.

## Not done / loose ends
- **Migration not on hosted.** Push with `npx supabase db push --linked` after merge. Until then the app's removes are refused quietly; nothing else changes.
- Leftovers are tracked in memory: if the app restarts between a refused receipt and the retake, the refused photo stays.
- A chat photo whose message is never sent still stays in Storage.
- Two drop-off submits in flight at once (double tap): if one's cleanup removes the other's photo before it is recorded, that submit fails with "didn't upload" and the rider retakes. No recorded photo can be lost; the database lock prevents that.

## Verification
- `node scripts/test-db-hosted.mjs --with-migration supabase/migrations/20251224090000_rider_photo_leftovers.sql`: all 34 SQL files pass, rolled back.
- `pnpm verify`: shared 622, mobile 347, admin 28; check-tests OK; no new lint warnings.

## For <other dev>
- Apply migration `20251224090000` (`npx supabase db push --linked`) after merge; the app part ships with the next build.
