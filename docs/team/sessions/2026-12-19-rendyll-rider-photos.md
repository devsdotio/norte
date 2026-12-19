# 2026-12-19 · Rendyll · rider photo uploads (F2.5 / F3.4)

Branch `fix/rider-photo-uploads` (from `staging`). App + shared, no migration.

## What changed
- `@norte/shared` `photos.ts`: `ERRAND_PHOTO_MAX_EDGE_PX = 1600` and `fitLongEdge()`; `kycPhotoResize` now uses it (KYC stays at 1280).
- `apps/mobile/src/lib/photo-prep.ts`: `preparePhotoForUpload` resizes and re-saves as JPEG (expo-image-manipulator). Re-saving
  writes no EXIF, so the camera's GPS position isn't uploaded (confirmed in the Expo iOS source; Android re-encodes a bitmap,
  not checked on a device).
- Used by `captureCameraPhoto` (receipt, drop-off, chat photos), the customer's payment screenshot (`customer-gallery.ts`) and KYC.
- `upload-once.ts`: a receipt or drop-off photo is uploaded once per errand. Submitting it again (over-cap confirm, budget
  approval, a failed save) reuses the path instead of uploading a copy; forgotten once the server records it.

## Tests
- New: `photos.test.ts` (5), `upload-once.test.ts` (4), and in `errand-receipts.test.ts` "uploads the photo once when the
  rider submits it again after confirming an over-cap total".
- Changed: `errand-receipts.test.ts` "opens the rear camera…" expects the re-saved photo (logged in `TEST_CHANGES.md`).
- `pnpm test` (shared 622, mobile 335, admin 28), `check:tests` OK, mobile `tsc` clean apart from the stale `/sukis` type.
- Not checked in the browser: on web the prototype stands in for the camera before this code runs.

## Loose ends
- A retaken photo still leaves the earlier upload: riders have no delete permission on `errand-receipts` / `job-proofs`.
  Cleaning those up needs a storage policy (migration) or a server-side sweep.
- Chat photos (`errand-chat.ts`) are shrunk now but a failed send + retry still uploads again.
- Not tried on a phone: check a receipt is readable at 1600 px and the file has no GPS tag.
