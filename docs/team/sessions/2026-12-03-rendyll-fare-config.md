---
date: 2026-12-03
dev: Rendyll
agent: claude-code
branch: feat/F7.5-fare-config (on top of docs/maps-distance-fees, PR 15)
features: [F7.5]
---

# Fare configuration per zone (step 2 of the maps plan)

## Goal
Distance-based, admin-configurable delivery fees (ADR-026) — the rules and the admin editor.
No maps or quotes yet (step 3). Plan: `docs/plans/maps-distance-fees.md`.

## Done
- `supabase/migrations/20251204090000_zone_fare_config.sql`: versioned `zone_fare_config`
  (append-only by trigger, zone delete restricted), `fare_for_distance` / `fare_for_config` (the one
  pricing rule), `zone_current_fare`, `admin_set_zone_fare` (service role, admin checked, zone row
  locked, every input validated before any cast). Apps read the rules but not notes or who set them.
  Every zone seeded flat at its old fee.
- `packages/shared/src/domain/fares.ts`: `computeDeliveryFeeCentavos`, `validateFareConfig`,
  `describeFare`, `defaultFareConfig`; cases in `fare-cases.json` shared with the SQL test.
- Web-admin `/zones`: per-zone editor (flat / per-km / bands, distance basis, limits and rounding,
  live preview 1–20 km, note), version history.
- Until quotes ship, `create_errand` charges `service_zones.delivery_fee_base_centavos`, which
  `admin_set_zone_fare` keeps at the new fare's fee for the shortest distance (never ₱0).

## Decisions
- Per-km is charged pro rata per metre, rounded up to the centavo, then up to the rounding step;
  minimum then maximum applied last. Band upper bounds are inclusive.

## Verification
- `pnpm test`: shared 160 (16 parity cases + validation), mobile 34; typecheck 3/3; guard OK.
- SQL: 253 assertions on a fresh stack (25 migrations), incl. `fares.test.sql` (65).
- 18 deliberate breakages of the pricing and protections, all caught. RLS review: all findings fixed
  (₱0 interim fee for bands, band validation gaps, zone race, cascade, append-only, column grants).
- Browser: set per-km ₱55 first 2 km + ₱10/km, round ₱5, cap ₱150 → preview 3 km ₱65, 15 km ₱150;
  saved, history shows both versions; invalid max < min blocks Save.
- Also: `multipart.test.ts` "keeps a large file intact" now compares bytes with `Buffer.compare`
  (it timed out under load); logged in `TEST_CHANGES.md`.

## Not done / next
- Step 3: `delivery_quotes`, Edge Function with Google Routes API, `create_errand_v2`. Needs a
  Google Cloud project with billing, a Routes-only server key and a budget alert.
- Migration not applied to local dev or hosted.

## For Dev B
- Apply `20251204090000_zone_fare_config.sql` after PR 15. No app change needed yet.
