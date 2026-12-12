---
date: 2026-12-12
dev: Rendyll
agent: claude-code
branch: feat/F1.13-one-app
features: [F1.13]
---

# One Norte app (F1.13)

## Goal
Build F1.13 from `docs/superpowers/plans/2026-12-11-one-app.md` (Tasks 1–10): replace the customer and rider build flavors with one app, "Norte" (`com.norte`). The account's rider status and a remembered side decide which screens it sees (ADR-043 supersedes ADR-002). Draft PR 48 to `staging`.

## Done
- **Shared.**
  - `packages/shared/src/domain/app-side.ts` adds `AppSide`, `RiderStanding`, `resolveSide`, `defaultSide`, `canSwitchSide` and `appLockRequiredFor`.
  - `appLockRequired(flavor)` is removed.
  - `push.ts` takes `side`, adds `pushTarget(data, canRide)`, and the `job_picked` banner hides only on the rider side.
- **Mobile, the side.**
  - `src/lib/side-memory.ts` keeps the remembered side in AsyncStorage under `norte.side.<userId>`.
  - `src/lib/side-context.tsx` is the `SideProvider` / `useSide()`. Its pure rules are in `side-state.ts`: `currentSide`, `riderNeedsLock`, `isRiderRow`, `canRide`, `mayBeRider`, `shouldRereadStanding`.
  - `src/lib/flavor.ts` is deleted.
- **Mobile, entry.**
  - `src/lib/entry-route.ts`: `EntryState` has `side`, `rememberedSide` and `riderStart`. `RiderEntry` adds `none` and `step{kycStatus}`. New `stepTarget`: a retry always goes to "/", never Name.
  - `src/lib/rider-entry.tsx` resolves the rider standing for every account and adds `useRiderStanding()` and `useRiderEntryRetry()`.
  - `app/index.tsx`: the retry screen re-reads both the rider standing and the profile.
  - `app/(rider)/gate.tsx`: no rider row → "/"; a failed read shows a retry in place; it feeds a fresh read back into the shared state; the lock check comes after the row check.
  - `app/(rider)/_layout.tsx`: an account with no rider row is sent to "/" (onboarding screens are exempt, see loose ends).
- **Mobile, switching.**
  - `src/lib/side-switch.ts` (`switchDecision`, `switchSide`) and `use-switch-side.ts`.
  - `src/features/shared/SideSwitchRow.tsx` (the row and a footer), placed on customer Account, rider Home, the tier/profile/documents/vehicle onboarding steps and review.
  - `PushBridge.tsx`: a tap for the other side switches first. Pending taps are cleared when the account changes. Push registration is reset on sign-out.
- **Mobile, sign-out.** `src/lib/sign-out.ts` (`signOutSteps`) goes offline, then unregisters push, then signs out, each step limited to about 4 s. `needsRegistration` and `registeredAfterAuthChange` are in `push-registration.ts`, re-exported from `push.ts`.
- **Build.**
  - `app.config.ts`: Norte / `norte` / `com.norte`, EAS project `@rrndxx/norte`.
  - `eas.json` profiles: `development`, `preview`.
  - Scripts: `dev`, `live`. `.claude/launch.json`: `mobile-web`, `mobile-web-live`, `web-admin`.
- **E2E.**
  - Every `.maestro` flow uses `com.norte`.
  - New subflows: `switch-account`, `rider-home`, `rider-online`. New flow: `side-switch.yaml`.
  - The nightly builds one `dist/norte.apk`.
- **Docs.** ADR-043 (ADR-002 marked superseded), F1.13 in FEATURES (`[~]`) and PHASE1_STATUS (🔧), plus AGENTS, README, `apps/mobile/README.md`, ARCHITECTURE, TESTING and PILOT_CHECKLIST (new row R3a).
- No migration, RLS, RPC or `profiles.role` change.

## Decisions
All of these are in ADR-043.
- **Remembered side.** It is stored only for accounts with a rider row. "Become a rider" lasts only for this sign-in until `rider_register` creates the row. Then the side is saved, after a re-read in `onboarding/profile.tsx`.
- **Rider status can't be read.** With nothing remembered, the app shows the retry screen. With a remembered side, the lock check runs first, then the app opens that side.
- **Switching to ordering is refused** during an active job, or if checking presence or jobs fails, or if going offline fails. Jobs are re-checked after going offline.
- **Package id** is `com.norte` (developer, 2026-12-12; the approved design had an extra `.app` suffix). `google-services.json` now holds only that Firebase app.
- **Padeliver e2e on one phone:** the rider goes online, the app data is cleared (the rider stays online on the server), then the customer picks within the 5-minute freshness window.

## Not done / loose ends
- **Developer:**
  - Upload the FCM key with `npx eas credentials`, add `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` to the new EAS project (`eas env:create`, README step 4; the old projects' variables do not carry over), then make the dev build (the EAS project id is in `app.config.ts`).
  - Drop `EXPO_PUBLIC_APP_FLAVOR` from `.env.example` and `.env`.
- **Nightly:** run it on the branch (`gh workflow run nightly-e2e.yml --ref feat/F1.13-one-app`). First run (48923799901): customer-pabili, rider-job and padeliver passed; side-switch failed on a real bug: `replace("/")` from the customer screens opened the customer Home tab, so "Switch to riding" and "Become a rider" never left ordering. Fixed with `/entry` (`ENTRY_PATH`); side-switch then passed (run 48932708539). That run's padeliver failed twice: (1) an Android crash right after sign-in, `addViewAt: failed to insert view`: `HideWhileLocked` (F1.12) was flattened and came back when the lock status changed; now `collapsable={false}`. (2) The landmark tap arrived 5 s late, so the text was typed with no field focused and the form closed (most likely a typed space pressed Back); the flows now wait for the field's focus (`subflows/focus-field.yaml`). Needs a green rerun.
  - Run 48940860647 (on `041ffde`): admin and side-switch passed; customer-pabili and padeliver failed, and rider-job was skipped. Real bug: on Android the keyboard covered the lower fields of every `AppScreen` form, because an edge-to-edge window no longer shrinks for it. `AppScreen` now pads for the keyboard on Android too. Needs a green rerun; the next one runs on `feat/F1.14-welcome`, which includes this.
- **Push on a fresh install (found in the phone check):** on Android 13+ expo-notifications reports a never-asked permission as `denied`, so the app never showed the prompt and never registered. Fixed with `pushPermission` (uses `canAskAgain`); a failed registration now logs its step in development. Seen on a phone 2026-12-12: prompt shown, token saved on hosted. No push sent to the new app yet.
- **Old push tokens:** tokens from the two old apps belong to other Expo projects, and Expo refuses a request that mixes projects (`PUSH_TOO_MANY_EXPERIENCE_IDS`), so they must be removed from `push_tokens` before testing, not left for the first send to clean up.
- **Task 11 phone check** (plan Task 11, plus):
  - Back never crosses sides after a switch.
  - A push tap waiting while the rider status can't be read.
  - A rider whose status read failed goes through the gate, then switches to ordering while online.
- **Parked:** the `(rider)` layout lets an account with no rider row stay on any `onboarding/*` screen if it gets there by deep link. Fix: exempt them only in `PROTOTYPE_MODE`, or rely on `riderStart`.
- **Parked:** a push route opened after a switch can land on top of an onboarding screen (unapproved riders only).
- **Untested:** no component or hook tests for `SideProvider`, the PushBridge pending-tap state machine, the gate or the rider layout. Their rules are covered as pure functions.

## Verification
On `3c8b1e7`, all of these were run:
- `pnpm typecheck`: 3/3 packages pass.
- `pnpm test`: shared 29 files, web-admin 5, mobile 31 files, all passing.
- `node scripts/check-tests.mjs origin/staging`: all 1619 existing tests in place.
- `pnpm test:functions`: 32 pass, 0 fail.
- `pnpm --filter @norte/mobile lint`: 0 errors, 246 warnings (cap lowered from 247 to 246).
- Not run on a device or emulator.

## For Dev B
- This branch rewrites the files you own for the auth flow: `src/lib/entry-route.ts`, `rider-entry.tsx`, `launch-ready.ts`, `use-advance.ts` (it now uses `stepTarget`), `auth-context.tsx`, and `app/(auth)/phone|verify|name|location.tsx`. Merge PR 48 before you change them, or rebase onto it.
- Your uncommitted F5.2 Home-map work may conflict in `customer-place-context.tsx`: it now reads only when the side is customer.
- The `flavor` helpers are gone. Read `useSide()` (`side`, `standing`, `setSide`, `startRider`) instead of `getAppFlavor()`.
- Mobile scripts are now `pnpm --filter @norte/mobile dev` (prototype) and `live` (hosted). Uninstall the old Norte / Norte Rider dev builds once the new one exists.
