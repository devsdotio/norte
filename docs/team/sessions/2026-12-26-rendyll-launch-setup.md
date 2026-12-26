---
date: 2026-12-26
dev: Rendyll
agent: claude-code
branch: chore/eas-production-updates, chore/sentry-crash-reporting, docs/hosting-2026-12-26
features: [F1.1, F6.3]
---

# Launch setup: OTA updates, Sentry, admin on Vercel, Xendit and SMS functions

## Goal
Put the outside services in place for the pilot: over-the-air updates, crash reporting, a hosted admin site, and the
Xendit and Semaphore functions on hosted.

## Done
- **#127 (ADR-057):** `production` EAS profile, `expo-updates`, channels per profile, `release-config.test.ts`.
- **#128 (ADR-058):** Sentry project `norte-wv/norte-mobile`; `apps/mobile/src/lib/crash-reporting.ts` started first in
  `index.js`; `crash-scrub.ts` removes user, phones, emails, tokens, coordinates and query strings. Rendyll added
  `SENTRY_AUTH_TOKEN` to EAS (preview, production; checked by name).
- **Dev build:** Rendyll ran `eas build --profile development --platform android` from the Sentry branch (all of F5.3,
  F1.15, OTA and Sentry in it). Not yet tried on a phone.
- **Admin hosted (ADR-059):** Vercel project `norte-admin`, https://norte-admin-weld.vercel.app, deploys from `main`,
  region `hnd1`. Rendyll made `devsdotio/norte` public (Hobby can't link private org repos) and added
  `SUPABASE_SERVICE_ROLE_KEY` in Vercel. `/` → `/login` and `/pay/return` load without a Vercel login.
- **Xendit (F6.3):** `xendit-topup`, `xendit-webhook`, `xendit-reconcile` deployed on hosted. Rendyll set the five
  secrets (test mode) and the two webhooks (Payment Request Status, Payment Status). An unsigned webhook call gets 401.
- **SMS (F1.1):** `send-sms` deployed; Rendyll set its secrets and the Send SMS hook. An unsigned call gets 401.
  No SMS sent: Semaphore has no credits yet.

## Decisions
- ADR-058 (Sentry, 10% traces, scrubbed on the phone) and ADR-059 (admin on Vercel from `main`, repo public, Pro before
  the paid pilot), both decided by Rendyll.
- Webhooks: only Payment Request Status and Payment Status; other Xendit events are ignored by the function.

## Not done / loose ends
- `TOPUP_RETURN_BASE_URL` was set before the site existed; set it to `https://norte-admin-weld.vercel.app`.
- `xendit_settings` row (README → Xendit, step 5) and switching top-ups on; then a test-mode top-up end to end.
- SMS hook: keep off until Semaphore credits and the `NORTE` sender name are approved, then test with a real number.
- The hosted admin runs `main`, 22 commits behind `staging` (no Riders search, full Errands list…): `staging` → `main`
  after the phone test.
- Admin sign-in on the hosted site not tried yet.
- Phone test of the dev build: background location, account deletion, a Sentry error.

## Verification
- `pnpm verify` passed on #127 and #128 (latest: shared 734, mobile 519, admin 124, functions 171, admin build, app bundle).
- Hosted checks with curl: admin `/` 307 → `/login` 200, `/pay/return` 200; `xendit-webhook` and `send-sms` refuse unsigned calls (401).
- Secrets checked by name and digest only (values never read).
- This docs PR touches markdown only.

## For Torresypther
- **The repo is public now.** Never commit a secret; if one slips in, rotate it, don't just delete the commit.
- The admin site deploys from `main` on Vercel; env vars are in the Vercel project, not in `.env`.
- New app entry wiring: `index.js` imports `crash-reporting` first, then the background location task.
