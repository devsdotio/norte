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
