# Test changes

Existing tests protect features that already work. Add new ones freely; change an existing one
only when the **behaviour it checks was deliberately changed**, never to make a failing build pass.

`scripts/check-tests.mjs` (CI) fails when a test is removed, renamed or skipped without a line here:

    - YYYY-MM-DD · `path/to/file.test.ts` · "exact test title" · why the old behaviour no longer applies

## Log

- 2026-12-02 · `packages/shared/src/brand/tokens.test.ts` · "uses the blueprint palette" · palette is Sunset Coral again (ADR-024); replaced by "uses the Sunset Coral palette"
- 2026-12-02 · `packages/shared/src/brand/tokens.test.ts` · "maps each service to its accent" · ADR-020 service accents not adopted (ADR-024); replaced by "gives each service its own accent"
- 2026-12-02 · `packages/shared/src/brand/tokens.test.ts` · "always puts Midnight Ink text on Volt Lime" · no Volt Lime (ADR-024); replaced by "always puts Graphite Navy text on Sunset Coral"
- 2026-12-03 · `supabase/tests/kyc_review.test.sql` · "expired license refused", "absurd license expiry refused", "unusable plate refused" · titles and assertions unchanged; `rider_save_vehicle` now refuses these values on save (20251203090000), so the setup writes them as superuser instead of through the RPC
- 2026-12-03 · `packages/shared/src/domain/rider-onboarding.test.ts` · "does not ask a bicycle rider for a vehicle" · every tier now photographs its unit on the Unit step (ADR-021, decided 2026-12-03); replaced by "asks a bicycle rider only for a unit photo". The shared `complete` fixture now includes the unit photo
- 2026-12-03 · `packages/shared/src/domain/kyc.test.ts` · "caps text fields at KYC_VEHICLE_TEXT_MAX_CHARS" · title unchanged; checks the OR number instead of model, which the Unit step no longer asks for
- 2026-12-03 · `supabase/tests/kyc_review.test.sql` · "tier 1 documents", "motorised documents" · every tier now needs `vehicle_photo` (ADR-021, 20251203100000): expected kinds include it, motorised count 6 → 7; fixtures for b8/b9 upload it and b8 approves it before ops approval
- 2026-12-03 · `supabase/tests/rider_trust_lock.test.sql` · `pg_temp.upload_all` fixture · uploads `vehicle_photo` as well, so complete applications stay complete
- 2026-12-03 · `supabase/tests/rider_trust_lock.test.sql` · "saving an unchanged form keeps document approvals" · title unchanged; a complete application now has 7 documents (unit photo), so the expected count is 7
- 2026-12-04 · `supabase/tests/errand_lifecycle.test.sql` (e1, d1, e2 setup) and `supabase/tests/rider_trust_lock.test.sql` (c1 setup) · assertions unchanged; `create_errand` now needs a pinned drop-off (F3.3, decided 2026-12-04, `20251204090000`), so each customer saves a place pinned at the Bogo fare hub before creating an errand (0 km, so fees stay ₱55)
