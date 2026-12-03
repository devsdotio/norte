---
date: 2026-12-03
dev: Torresypther
agent: claude-code
branch: xyp-frontend
features: [F1.8, F1.7]
---

# Rider registration: inputs kept, pinned steps, validation, unit photo

## Goal
Make rider registration keep what the rider typed when they go back, keep the step tracker
visible while scrolling, tighten validation in the app and on the server, then add a unit photo
to the Unit step and drop the typed fields it replaces.

## Done
**Committed — `dc8f5e2`**
- Draft store `apps/mobile/src/features/rider/onboarding-flow.tsx` (in memory only, never on disk:
  holds the government ID number), mounted in `app/(rider)/onboarding/_layout.tsx`. Steps read
  it before the server copy. Forward = `router.push`; Back = `router.dismissTo` the previous step,
  so it works when the gate opened the flow mid-way. The tier screen starts on the saved tier
  (it used to default to Tier 2, which silently changed the tier on Continue).
- Split header: `AppScreen` `stickyHeader` / `stickyColor`, `AppHeader attached` and
  `HeaderStrip` in `src/components/kit/`. `onboardingHeader()` in `OnboardingHeader.tsx` returns
  the props; title scrolls away, the 5-step strip pins under the status bar.
- Shared `validateRiderVehicle` (`packages/shared/src/domain/kyc.ts`) and a stricter
  `validateRiderIdentity` (name deny-list, 80/60-char caps, "choose your birthdate").
- `apps/mobile/src/lib/rider-errors.ts` `friendlyRiderKycError`, used by the rider RPC wrappers.
- Migration `20251203090000_rider_registration_validation.sql`: `rider_save_identity` and
  `rider_save_vehicle` validate on save with readable messages; vehicle text over 60 chars is
  refused instead of silently truncated; expired / implausible license and unusable plate or
  license number refused on save. New helper `rider_name_is_valid` (internal).

**Committed — `90f22c7`**
- Soft 3D edge on blue headers: new `uiDepth.headerBlue` in
  `packages/shared/src/brand/design-tokens.ts` (blurred deep-blue lip instead of the graphite
  header's hard black line), used by `AppHeader` `blockBlue` and `HeaderStrip`.
- Unit photo (ADR-021 update): `KycDocumentKind.VehiclePhoto` (`vehicle_photo`),
  `UNIT_PHOTO_KIND`, `submitKycKindsForTier`, `missingSubmitKycKinds`; `requiredVehicleFieldsForTier`
  no longer has make/model/color. `nextRiderStep` sends a rider without the photo to the Unit step.
- Mobile: Unit screen (`app/(rider)/onboarding/vehicle.tsx`) captures the photo for every tier;
  Tier 1 now has a Unit step with only the photo. Documents always continues to Unit; Back no longer
  skips Unit; Review shows the photo for every tier. Consent text names the photo,
  `KYC_CONSENT_VERSION` → `2026-12-03`.
- Migration `20251203100000_rider_unit_photo.sql`: kind check allows `vehicle_photo`;
  `rider_required_kyc_kinds` requires it for every tier; `rider_assert_kyc_complete` drops the
  make/model/color checks; `rider_register` resets the photo's approval on tier change.
  `20251203090000`'s `rider_save_vehicle` reset list also includes `vehicle_photo` (edited in place —
  that file is not applied anywhere yet).
- `supabase/functions/kyc-upload/index.ts` `KINDS` accepts `vehicle_photo`.

## Decisions
- Unit photo for **every** tier, and make/model/color removed — developer, 2026-12-03. Recorded in
  ADR-021 (update), `BLUEPRINT_ALIGNMENT.md` K1, `PHASE1_STATUS.md` / `FEATURES.md` F1.7 (🔧 / `[~]`).
- Draft kept in memory only (privacy), so it survives moving between steps but not an app restart.
- No per-ID-type number formats (old card formats would be rejected).
- Required-field presence stays a submit-time rule; save still accepts a half-filled draft.

## Not done / loose ends
- SQL tests not run: no Docker on this machine. Run `npx supabase test db`. Both `rls-reviewer`
  passes found blockers in test fixtures; all are fixed and logged in `docs/team/TEST_CHANGES.md`.
- Nothing pushed yet.
- The one rider on hosted is already `approved` without a unit photo; approval stays, the photo is only required at the next submit/approval.
- Riders already `pending` or `suspended` without a unit photo can't be approved until ops sends
  them back with `resubmit` (no live riders yet).
- `pnpm test` in `apps/mobile` picks up a stray `C:\Users\CLIET\vite.config.ts` outside the repo on
  this machine; ran it with an empty config instead.
- Documents/Unit capture tested only in the web prototype (simulated camera), not on a device.

## Hosted deploy (2026-12-03, via Supabase MCP)
- Applied to NorteExpress (`lwyyudnjzzbkcdeueupz`): `20251202120000_customer_addresses` (from staging, had
  never been applied), `20251203090000_rider_registration_validation`, `20251203100000_rider_unit_photo`.
  `schema_migrations` versions set to the local filenames so `supabase db push` sees them as applied.
- `kyc-upload` redeployed as v2 (`verify_jwt` on) — accepts `vehicle_photo`.
- Checked on hosted: name check, required kinds per tier, `customer_addresses` RLS on, helpers not
  callable by `anon`/`authenticated`. Security advisors: only the expected RPC-only warnings.
- Phone OTP on hosted: 2 confirmed phone sign-ins (last 2026-12-02). SMS vendor (Semaphore) still not wired.

## ID formats, sample placeholders, submit dialog (later 2026-12-03)
- `packages/shared/src/domain/rider-identity.ts`: `governmentIdNumberFormats`, `formatGovernmentIdNumber`,
  `governmentIdNumberMaxChars`. The ID number formats as typed per card (PhilSys 4-4-4-4, license
  3-2-6, UMID 4-7-1, voter's 4-5-12-1; passport, postal, PRC no dashes; numeric cards drop letters).
  `validateRiderIdentity` checks the length where every card of that type has the same count
  (PhilSys 16, license 11, passport 9, UMID 12, PRC 7); voter's and postal IDs are formatted only.
  This replaces the earlier "no per-ID-type formats" decision, at the developer's request.
  Server unchanged: `kyc_match_key` ignores dashes.
- `kyc.ts`: `DRIVERS_LICENSE_NUMBER_LENGTH`, `formatDriversLicenseNumber`; `validateRiderVehicle`
  refuses a license number that is not 11 characters. Selfie hint says "the photo on your ID".
- Screens: sample-value placeholders (names, ID number, plate, OR, CR, engine, chassis, franchise,
  license) plus where-to-find hints; numeric keyboard for numeric IDs; changing the ID type
  re-formats the number.
- Review: after a successful submit, a new kit `Dialog` says the application is pending review
  ("Got it" / "Go to rider home"). Captured photos show "Ready" until submitted (was "In review");
  birthdate shown as "1 January 2001"; vehicle tier row added.
- UI fixes found while reviewing: step strip's last column collapsed on web (`flex: 0`), so step 5
  was clipped; Documents showed the Tier 2 list while the profile loaded; chips and the consent
  checkbox had no accessible name.
- Not changed: the consent text still names the driver's license and OR/CR for every tier (it is
  versioned legal text; a Tier 1 wording needs a new `KYC_CONSENT_VERSION`).

## Verification
- `pnpm typecheck` — 3/3 packages pass.
- `@norte/shared` Vitest — 127 passed. `apps/mobile` Vitest — 34 passed. `pnpm check:tests` — OK, 239 tests in place.
- Web prototype (rider flavor, 375×812): Tier 4 + typed name kept across Back/forward; inline
  errors; step strip pins on scroll; Tier 1 walked to Review with the unit photo; Tier 2 Unit form
  shows plate, OR, CR, license number, expiry, no make/model/color.
- `rls-reviewer` on both migrations: migrations sound; fixture blockers fixed.

## For Rendyll
- Two new migrations replace your F1.8 RPCs: `20251203090000` (`rider_save_identity`,
  `rider_save_vehicle`) and `20251203100000` (`rider_required_kyc_kinds`,
  `rider_assert_kyc_complete`, `rider_register`). Applied on hosted 2026-12-03.
- Already done on hosted 2026-12-03: the three migrations above and `kyc-upload` v2. Nothing to apply.
- Web-admin needs no change: the queue lists any `KycDocumentKind`, labelled "Unit photo".
- Existing tests changed on purpose (`kyc_review.test.sql`, `rider_trust_lock.test.sql`,
  `rider-onboarding.test.ts`): see `docs/team/TEST_CHANGES.md`.
