---
date: 2027-01-02
dev: torresypther
agent: claude-code
branch: xyp/mobile-dev-build-audit
features: [F1.12, F2.1, F2.8, F5.3, F5.6]
---

# Mobile audit before the development build

## Goal
Audit the mobile app in passes and fix what would break a phone test of a new development build.

## Done
- PR #193 to `staging` (open), commits `b98b83f`, `62b8ea9`, `d697230`, `522e6f5`, `3055c23`, `78d9e0c`, `6fc6c86`, `946d832`, `1e86622`, `f7d9381` and `2aa1352`.
- Report, build steps and phone test: `docs/team/AUDIT-2027-01-02-mobile.md`.
- App lock: `auth-context.tsx`, `app-lock-context.tsx`, `app-lock-store.ts`, `set-pin.tsx`, `LockScreen.tsx`.
- Orders are placed once when a reply is lost: `errands.ts` (`placeErrand`).
- Request time limit: new `fetch-timeout.ts`, used by `supabase.ts` and `kyc-upload.ts`.
- Rider location, offers and handoff code; push retry; smaller customer and UI fixes (list in the report).
- `app.config.ts`: microphone permission and cloud backup off. Root `.gitignore`: `supabase/.temp/`,
  `.claude/worktrees/` and `docs/graph/`, which EAS would otherwise upload from Windows.
- Photos and drafts survive Android closing the app behind the camera or gallery: new `capture-recovery.ts` and
  `CaptureRecovery.tsx`, used by both order forms, problem reports, chat, receipts, drop-off photos and registration.
- Failed drop-off, ID and unit photo uploads keep the photo and offer to send it again: `jobs.tsx`, `ActiveJobCard.tsx`,
  `documents.tsx`, `vehicle.tsx`; `uploadKycDocument` returns `notSent` when no answer came back.
- Every header (`HeaderCorners` in `AppHeader.tsx`, store page too): the page has the rounded top corners now, like a
  sheet, and content fades out under a pinned header. A short page can scroll far enough to close its header
  (`AppScreen.tsx`); Home used to stop part way with an empty blue band.
- Customer Activity: quick filters with counts, live errands as blue status cards, past errands in cards by date with
  Order again and Rate rider on them (`ActivityCards.tsx`, `activity-list.ts`). The separate "Order again" list is gone.
- The centre Services button opens a bottom sheet over the current tab (`ServicesSheet.tsx`) instead of a full page;
  `/services` links go to Home.
- Home shows the customer's errands in progress (up to 3) as blue strips that open the tracker: `use-open-errands.ts`,
  `fetchOpenCustomerErrands`, `LiveErrandCard compact`. Live updates only while one is open and Home is on screen.
- The errand map says how far the rider is from where they're heading ("About 1.2 km from your drop-off"):
  `riderDistanceLabel` in `rider-tracking-core.ts`. Straight line, no minutes; nothing while the rider shops.
- Home's floating "Riders ready now" card is shorter (one-line hint, shorter wording) and enters as a circle that springs
  open to both sides: new `SpreadIn.tsx`, used by `HomeMapReady`. Native driver only; already open with reduced motion.
- Map screens no longer crash on a build older than `react-native-maps` (`'RNMapsAirModule' could not be found`): the
  newest dev build is from 2026-12-27, the library came on 2026-12-28. `NorteMap.tsx` now loads the native map only when
  the build contains it, else the WebView map; rule in `chooseMapEngine`. The native map needs a new build and the key.
- The same map error came back during hot reload only: Metro re-runs every file that depends on an edited one, loaded or
  not. `NorteMapNative.tsx` now checks for the library itself. "useAuth must be used within AuthProvider" right after an
  edit to `auth-context.tsx` is hot reload too: reload the app.
- Sign-in sheet and keyboard (`auth-shell.tsx`): the sheet rises only until the main action is 16 px above the keyboard
  and the headline stays where it fits; links under the action go in the new `below` prop. It glides on Android (`Animated`
  transforms; React Native's layout animations are off there), follows the keyboard's curve on iOS, and lands without a
  bounce. The code step now reads a keyboard that is already open, so its boxes are not left behind it.
- Phone field: digits only, never more than a full number, "start with 9 or 09" error, Send code off until the number is
  complete (`cleanPhoneInput`, `phoneInputError`). A name needs at least one letter (`validateCustomerName`).
- Home's floating "Riders ready now" card sat too high: screens above the tab bar added the phone's bottom inset a second
  time. New `aboveTabBar` on `AppScreen`.
- Customer Home: new row of ready-made lists for the time of day (`home-ideas.ts`, `IdeaStrip.tsx`). A tap opens a Shop
  order with the list and category filled in (`/request?idea=lunch`). "Describe any errand" is a card with the pigeon now.
- Rider Home: "Day by day", this week's earnings as bars (`WeekBars.tsx`, `week-note.ts`), from the rows Home already
  loads; `weekEarningsByDay` and `manilaWeekday` in `@norte/shared`. Real earnings only, no bonuses or goals.
- Motion, all native driver and still with reduced motion: `Segmented` slides its coral part, icons pop when a `Chip` or
  category is selected (`usePop`), store cards enter one after another, the week's bars grow.
- Decoration: plain blue headers draw a faint delivery route with a pin that drops in (`HeaderRoute.tsx`).
- Lock screen (`LockScreen.tsx`): with fingerprint/face on it asks "Fingerprint or face" or "PIN" first; the prompt used to
  open by itself over the PIN screen and its keyboard. A white sheet over blue with the pigeon, instead of graphite. `PinPad.tsx`: white boxes
  with blue dots, everywhere a PIN is typed.
- No migration, no Edge Function, no new env variable.

## Decisions
- The PIN and fingerprint setting stay after sign-out and count again when the same account signs in on that phone
  (ADR-042 updated). Erased only by 5 wrong PINs, "Forgot PIN?", turning the lock off or deleting the account: `signOut({ forgetLock })`,
  `afterCodeSignIn` in `app-lock-store.ts`. The first SMS sign-in after this update may still ask once, if an older
  version already erased the PIN.
- A retry returns the earlier order only when the description is the same; a changed order is placed as new.
- The saved draft is encrypted, kept per account, dropped after an hour, and removed once read or on sign-out. The
  license number is never saved (ID numbers stay in memory only), so the rider types it again.
- Expo packages were not updated, to keep close to the versions that last built.

## Not done / loose ends
- Open findings are in the report.
- Nothing was tried on a phone; no build was started. The header, Activity, Services, Home strip, rider distance and Home card changes were looked at in a browser only.
- Studied a food delivery app demo for UI ideas (facebook.com/reel/1800081915460012); no code changed. Suggested for the
  errand tracker: rider distance and rider card (built on `xyp/tracker-rider-card-motion`); not started: the amount on
  the final order button (check the button first), and named waiting steps.

## Verification
- `pnpm --filter @norte/mobile typecheck`, `lint` (0 errors), `test` (709 pass), `bundle:check` pass.
- `@norte/shared` tests: 797 pass.
- Sign-in checked in a browser with a simulated keyboard at 360x640, 360x800, 390x844 and 412x892: button 16 px above it.
  Home, the order form, vouchers, rider Home and the new motion were looked at in a browser at 390x844 and 360x640.
  The lock screen was previewed with a stand-in lock: the real fingerprint prompt and sign-out, sign-in need a phone.
  The browser has no bottom inset: check the floating card's height on a phone.
  The Android glide and the iOS curve do not run in a browser: check them on a phone.
- New tests: `fetch-timeout`, `place-errand`, `remember-last`, `capture-recovery`, `kyc-upload-retry`, `activity-list`, one case in `app-lock-store`.

## For Rendyll
- ADR-042 changed: signing out no longer erases the PIN on that phone. Say so if you disagree.
- The app status address answers 404 (`DEPLOYMENT_NOT_FOUND`).
- Bump `version` in `app.config.ts` (now `0.0.2` on torresypther's computer only, the repo still has `0.0.1`) before the next preview or production build or `eas update`.
- Don't use one account on both developers' builds: its pushes fail (report, open item 7).
