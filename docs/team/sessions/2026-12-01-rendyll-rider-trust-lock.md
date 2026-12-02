---
date: 2026-12-01
dev: Rendyll
agent: claude-code
branch: feat/F1.8-rider-trust-lock (uncommitted)
features: [F1.8]
---

# Rider trust lock (slice 1 of the rider flow)

## Goal
Audit the rider flow, then close the trust holes and enforce one rider account per person.

## Done
- `supabase/migrations/20251202090000_rider_trust_lock.sql`: grants closed (anon could call `release_errand_float`), `rider_identities`, `rider_unique_claims`, `rider_kyc_events`, `suspended` status, rider RPCs (`rider_register`, `rider_save_identity`, `rider_save_vehicle`), service RPCs (`kyc_record_upload`, `admin_review_kyc_document`, `admin_set_rider_status`, `admin_release_rider_claims`), KYC gate on online / cash / accept.
- `kyc-upload`: refuses locked riders, one object per capture, never overwrites evidence.
- `@norte/shared`: `domain/rider-identity.ts`, stricter `normalizeKycMatchKey`, `PHASE1_BOGO.riderMinAgeYears`.
- Tests: `supabase/tests/errand_lifecycle`, `kyc_review`; `scripts/e2e/rider-flow.mjs`; `nextRiderStep` extracted from the gate and tested; mobile Vitest; `scripts/check-tests.mjs` guard + CI `database` job; policy in `docs/TESTING.md`.
- `kyc-upload` loads only the Jimp parts it uses (faster cold start).
- Mobile: identity step, scrolling screens, labelled fields, locked review screen, sign-out goes offline, session guards, accepted job appears at once.
- Web-admin: identity in the queue, reject with reason, release ID numbers, decisions pinned to the submission on screen.
- `supabase/config.toml`: test-OTP login works locally (dummy Twilio, never sends); phone confirmations on.

## Decisions
- ADR-022. Minimum rider age 18 is an assumption — confirm.

## Not done / loose ends
- Migration is **not applied** to the local dev DB or hosted. It moves existing approved/pending riders to `resubmit`.
- No UI yet for suspend/reinstate or remark history (slice 2).
- F1.7 clearances go into slice 2 (Rendyll, 2026-12-01).

- **Fixed 2026-12-02 (pre-existing launch blocker):** `kyc-upload` could not process a 12 MP phone photo within hosted limits (355 MB vs 256 MB; over 2 s CPU). The app now shrinks captures to 1280 px (`expo-image-manipulator`) and the function refuses > 1600 × 1200 before decoding (ADR-018 amended). Verified with real 4000 × 3000 and 1280 × 960 JPEGs under the default local CPU limits; **not** on a device or hosted.
- `rider_advance_errand` lets a Pabili errand reach `in_transit` without a receipt (API only); it then cannot be settled.
- A rejected rider can resubmit without changing anything.
- **For Dev B and Rendyll:** run `pnpm install` (new `expo-image-manipulator`), then a new dev build — it is a native module.
- Local `pnpm install` must be rerun with `dev:rider` stopped (Expo locks `node_modules` on Windows).

## Verification
- `pnpm typecheck` 3/3 in a clean install (this tree needs `pnpm install` for `expo-image-manipulator`); `pnpm test` 80 (shared 67, mobile 13); guard self-tests 4.
- SQL: 173 assertions in 3 files pass; 14 deliberate breakages were all caught. `rider_trust_lock` part also ran (`npx supabase test db`) on a throwaway stack with all 20 migrations from zero, and on the existing local schema in a rolled-back transaction.
- HTTP end-to-end: 35 checks under the default local CPU limits (includes full-size photo refused, app-sized photo accepted): OTP, register, six uploads, submit, duplicate ID blocked, approve, online, locks, concurrent-submit race.
- Admin KYC queue viewed in a browser (approve refused, reject with reason). Rider app driven in a browser build (OTP → identity → vehicle → submit → reject/resubmit → approve → cash → online → sign out). **Not** run on a device; camera capture untested. CI workflow not run yet.

## Hosted (2026-12-02)
- Project `NorteExpress` (`lwyyudnjzzbkcdeueupz`) is linked. Its first 11 migrations had dashboard version numbers (`20261127…`); `supabase migration repair` relabelled them to the repo's numbers (names matched one-to-one, schema unchanged), then `db push` applied the other 9. `migration list` now matches the repo exactly.
- `kyc-upload` deployed. Cold start answers within the hosted limits; anonymous calls to internal RPCs and tables are refused.
- Existing hosted riders that were pending/approved are now `resubmit` and must add their ID details.
- pg_cron enabled by Rendyll; `20251202100000_schedule_confirm_expiry.sql` schedules the sweep (applied to hosted).
- KYC uploads always failed on the phone: Expo SDK 58's fetch rejects React Native `{ uri }` FormData parts. Fixed by sending a byte-built multipart body (`apps/mobile/src/lib/multipart.ts`). **Confirmed working on Rendyll's phone against hosted (2026-12-02).**

## For Dev B
- Apply `20251202090000_rider_trust_lock.sql`, deploy `kyc-upload`, then use the new app builds — in that order.
- New migrations must `grant` tables and functions explicitly; nothing is open by default any more.
