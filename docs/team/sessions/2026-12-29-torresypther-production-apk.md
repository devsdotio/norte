---
date: 2026-12-29
dev: torresypther
agent: claude-code
branch: xyp/production-apk-notes
features: [F1.13, F5.6]
---

# Production APK and Expo settings

## Done
- Both Android builds were made on 2026-12-27 under torresypther's own Expo project (`@xy_pher/norte`), not Rendyll's:
  - Development build `3e90f5fe-c356-4f50-b2e3-088bc0561710`, finished.
  - Standalone production APK `7cd8f412-b19c-4ebd-81ac-12982ce5feb9`, version 0.0.1 (build 2), finished. Built from `dc5a616`, so it has nothing merged after #140.
- The APK used a temporary `production-apk` profile in `eas.json` (production, output as an APK, `preview` environment, no Sentry upload). Removed afterwards; the repo's `production` profile still builds an `.aab`.
- That Expo project's `production` environment pointed to another app's Supabase project and had no anon key. Norte's own `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` now cover `production` too.
- Native splash checked in the generated Android config: plain Electric Blue with a transparent icon, then the animated logo. No code change.
- #140 (dashboard cards show an error instead of 0) is merged.

## Not done / loose ends
- **Don't run `eas update` for `production` or `development` from torresypther's account yet.** An account-wide `EXPO_PUBLIC_SUPABASE_URL` from another app wins over Norte's when the command runs locally. Build servers use Norte's. Fix: move the account-wide values into the app that uses them.
- The APK has not been opened on a phone.
- The APK sends no source maps to Sentry: that Expo project has no `SENTRY_AUTH_TOKEN`.
- Testing anything merged since #140 needs a new build. The native map also needs `GOOGLE_MAPS_ANDROID_API_KEY` on the Expo project that builds it; without it the web map is used.
- Admin on Vercel: whether torresypther's own deployment now has `SUPABASE_SERVICE_ROLE_KEY` is not confirmed.

## Verification
- APK downloaded and inspected: package `com.norte`, Norte's Supabase address in the bundle, the other app's address absent.

## For Rendyll
- Nothing changed on your Expo project, hosted Supabase or the team's Vercel project.
