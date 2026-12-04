---
date: 2026-12-03
dev: Rendyll
agent: claude-code
branch: feat/F3.3-delivery-quotes (on top of feat/F7.5-fare-config, PR 16)
features: [F3.3]
---

# Delivery quotes in the database (step 3 of the maps plan)

## Goal
Price and lock each delivery fee on the server before the customer commits (ADR-026), with
distance estimated in PostGIS (ADR-025, OpenFreeMap — Google dropped: $30 billing prepayment).

## Done
- `supabase/migrations/20251204100000_delivery_quotes.sql`: `delivery_quotes` (owner-only read,
  10-min, single-use), errand pins/distance/fare-version columns, `quote_delivery` (zone checks,
  straight line × road factor, fare via `fare_for_config`, 30/hour), `create_errand_v2` (locks the
  quote's fee), rider basis: `quote_rider_fees` + `customer_select_rider_v2`; trigger
  `errands_rider_fee_lock` blocks the old pick for rider-basis errands and resets the fee on
  decline/expiry; daily purge of old quotes (pg_cron).
- `@norte/shared`: `estimateRoadMeters`, `DistanceSource` (checked against the migration).
- `scripts/test-db-hosted.mjs` / `pnpm test:db:hosted`: runs the SQL tests on the linked hosted
  project in a transaction that is never committed (no Docker). Documented in `docs/TESTING.md`.

## Decisions
- Rendyll: maps are free (OpenFreeMap + MapLibre in a web view; distance estimated), no Docker —
  test against hosted directly.
- Old `create_errand` stays until the app uses quotes (step 4), then is revoked from apps.

## Verification
- Hosted, rolled back, with both unapplied migrations: delivery_quotes 57, errand_lifecycle 55,
  fares 65, kyc_review 40, rider_trust_lock 93 — all pass. Afterwards hosted had no new tables,
  test users, pgTAP or open transactions.
- 15 deliberate breakages of the quote rules, all caught (4 by aborting the file).
- RLS review: no blockers; fixed fee reset on decline/expiry, call-based rate limit, FK on delete,
  advisory-locked quote count, zone/profile checks in `create_errand_v2`. Known limits (customer
  places the pins; old `create_errand`) documented in `docs/PAYMENTS.md`.
- `pnpm test`: shared 162, mobile 34; typecheck 3/3; guard OK.

## Not done / next
- Step 4: app map (MapLibre + OpenFreeMap in `react-native-webview`), pins, quote UI; then revoke
  the old `create_errand` from apps.
- Migrations `20251204090000` and `20251204100000` are **not applied** to hosted yet.

## For Dev B
- Run SQL tests with `pnpm test:db:hosted` (no Docker); never `COMMIT` in a test file.
