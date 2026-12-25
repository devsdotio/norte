---
date: 2026-12-25
dev: Rendyll
agent: claude-code
branch: fix/F7.4-admin-list-limits, feat/F1.15-account-deletion, feat/F7.7-photo-retention, feat/F1.16-kyc-retention, feat/F5.3-background-location
features: [F7.4, F1.15, F7.7, F1.16, F5.3]
---

# Launch blockers: admin lists, account deletion, photo and KYC retention, background location

## Goal
After the 2026-12-24 launch-readiness audit (`sessions/2026-12-24-rendyll-admin-list-limits.md`), clear the
in-code launch blockers that don't need new accounts, and put each one on hosted.

## Done
- **#120 Admin list limits (F7.4):** KYC reuse check reads every row in pages (`paged.ts`), Errands lists every open
  errand, Riders has search, status filter and pages.
- **#121 Account deletion (F1.15, ADR-054):** migration `20260106090000_account_deletion.sql` (`account_delete`,
  `profiles.deleted_at`, guards), Edge Function `delete-account`, app screen Account → Delete account. Also the
  time-of-day fix in `rider_trust_lock.test.sql`. **On hosted**, function deployed.
- **#122 Order photo retention (F7.7):** migration `20260107090000_photo_retention.sql` (`photo_purge_candidates`,
  cron `photo-purge` 03:17 Manila), Edge Function `purge-photos`, `PURGE_SECRET` and `photo_purge_settings` row set.
  **On hosted and running** (first run removed 0).
- **#124 KYC retention (F1.16, ADR-055):** migration `20260108090000_kyc_retention.sql` (`kyc_purge_candidates/begin/
  finish`, freeze while a purge runs, cron `kyc-purge` 03:47 Manila), `purge-photos` `{"job":"kyc"}` (`kyc.ts`),
  `KycEventType.KycPurged`, "KYC removed" on admin Riders. **On hosted and running** (first run purged 0).
- **#126 Background rider location (F5.3, ADR-056):** Android foreground service while online with "Allow all the
  time" (`apps/mobile/src/lib/rider-background-location.ts`, pure logic in `background-location-core.ts`), task defined
  from the new app entry `apps/mobile/index.js`, disclosure dialog on rider Home, `expo-task-manager` added,
  `app.config.ts` background location on for Android only.
- Docs PRs #123 and #125: F1.15/F7.7/F1.16 marked on hosted. All **78 migrations are on hosted**.

## Decisions
- ADR-054 (account deletion: anonymise in place, refuse while money or goods are open, claims kept), ADR-055 (KYC:
  deactivated = deleted, or suspended/rejected 12 months with no change; photos + typed details removed, claims and
  events kept; drafts not purged), ADR-056 (background location on Android while online; decline → foreground only;
  iOS foreground only). All decided by Rendyll in this session.
- Order photos kept 90 days after the errand ends; held while a case, review or report is open.
- The real freshness rule is `riderLocationMaxAgeMinutes` = 10 (not 5, as said once in chat).

## Not done / loose ends
- **F5.3 and F1.15 untested on a phone.** Need a new Android build (`eas build --profile development --platform
  android`), then README → "Background rider location — F5.3" steps (kill, reboot, offline) and Delete account.
- Google Play background-location declaration + video, before the store listing.
- Still waiting on accounts: Xendit test account (5 secrets), Semaphore key (`send-sms`), Pro production project,
  Google Play developer account, support contact in admin Settings.
- `staging` is 18 commits ahead of `main`: a `staging` → `main` PR is due.
- Next in code: production build profile + over-the-air updates (started in `chore/eas-production-updates`), crash
  reporting, 1,000-user load test.

## Verification
- Every PR: `pnpm verify` passed (last run: shared 734, mobile 507, admin 124, functions 171, admin build, app bundle;
  lint 0 errors).
- Hosted SQL suite with each new migration, rolled back: 48/48 then 49/49 files.
- `rls-reviewer` on each migration; code review on F5.3. All findings fixed before merge (see each PR).
- On hosted after each push: functions, columns and cron jobs read back; manual dispatch of both purges returned 202
  and logged a clean run.

## For Torresypther
- **App entry changed:** `apps/mobile/package.json` `main` is now `index.js` (it imports the background location task,
  then `expo-router/entry`). Keep it that way; a task defined only in a screen won't run in the background.
- A new Android **native build** is needed before testing anything on a phone (new permissions + `expo-task-manager`).
- Riders deleting their account or getting their KYC purged: `profiles.deleted_at`, `rider_profiles.kyc_purged_at`;
  a purge freezes the rider for up to 15 minutes (status changes and KYC saves refused with "documents are being
  removed").
- `confirmAction` (`apps/mobile/src/lib/confirm.ts`) takes an optional `cancelLabel`.
