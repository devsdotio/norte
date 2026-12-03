<!-- Approved 2026-12-03 by Rendyll. Steps ship as separate PRs to staging, in order. -->

# Maps (Google) + distance-based, admin-configurable delivery fees

## Context
The delivery fee is a flat ₱55 per zone (`service_zones.delivery_fee_base_centavos`, read by
`create_errand`; locked in `docs/PHASE1_LOCKED.md`). Rendyll wants the fee charged per delivery by
distance, with the pricing **and** the distance basis configurable by admins, and a real map in the
app. Today: `packages/shared/src/integrations/maps.ts` defines a `MapsProvider` interface with no
implementation (ADR-003 "deferred"); errands store **no coordinates** (only `dropoff_landmark` /
`pickup_hint` text); `customer_addresses.location`, `rider_presence.last_location` and
`customer_zone_at()` already exist; no map library is installed.

Decisions made with Rendyll (2026-12-03):
- **Provider: Google.** `react-native-maps` (Google on Android; free mobile SDK) for map + pins;
  **Routes API (Compute Routes / Route Matrix, Essentials)** server-side for road distance —
  10,000 free calls/SKU/month, then ≈$5 per 1,000. Pilot (<500 trips/mo) costs ₱0.
- **Fee model: admin-configurable per zone** — flat, per-km, or distance bands.
- **Distance basis: admin-configurable per zone** — `store → drop-off` or `rider → store → drop-off`.
- **Fee is fixed before the customer commits** and never changes afterwards.

Rule kept from ADR-016: the client never sends a fee. The server measures, prices and stores it.

## Approach

### 1. Docs first (Rendyll asked for this before any code)
- `docs/DECISIONS.md`: **ADR-025 Google Maps Platform** (supersedes ADR-003: react-native-maps +
  Routes API behind `MapsProvider`; Places search deferred for cost; key restrictions; Google
  terms: Directions/route content only shown on Google maps → use `PROVIDER_GOOGLE` on iOS too).
  **ADR-026 Distance-based fares, configured per zone** (models, bases, quote lock, fallback,
  versioning; supersedes the "₱55 flat" lock).
- `docs/PHASE1_LOCKED.md`: fee row → "per-zone fare config (admin); pilot default = flat ₱55 until
  ops changes it"; maps vendor removed from "not locked".
- `docs/PAYMENTS.md`: delivery-fee section (quote → lock → settlement; commission still 12% of the
  locked fee). `docs/DATABASE.md`: new tables/columns + `zone_fare_config` moves from "deferred" to
  built. `docs/SCALABILITY.md`: quote cost, caching, rate limits. `docs/ARCHITECTURE.md`: maps row,
  EAS dev build. `docs/BLUEPRINT_ALIGNMENT.md` T5 → DECIDED. `docs/OPEN_QUESTIONS.md` #2 and #7
  resolved. `docs/FEATURES.md` / `docs/PHASE1_STATUS.md`: F3.1, F3.3 rescoped (both verticals),
  new **F7.5 fare configuration (admin)**. `docs/COMPLIANCE.md`: storing pickup/drop-off points.
- `docs/plans/maps-distance-fees.md`: this plan, for Dev B. Claim on the WORKBOARD.

### 2. Fare config + pure pricing (no maps needed yet)
Migration `…_zone_fare_config.sql`:
- `zone_fare_config` (versioned, append-only): `zone_id`, `pricing_model` (`flat|per_km|bands`),
  `base_fee_centavos`, `included_meters`, `per_km_centavos`, `bands jsonb [{up_to_meters, fee}]`,
  `min_fee_centavos`, `max_fee_centavos`, `rounding_step_centavos`, `max_distance_meters` (refuse
  quotes beyond), `distance_basis` (`store_to_dropoff|rider_store_dropoff`), `no_store_fee_centavos`
  (Pabili "any nearby store"), `created_by`, `created_at`. Current = newest row per zone.
  Seeded per zone as **flat ₱55, store_to_dropoff** → no behaviour change until ops edits it.
- `public.fare_for_distance(config, meters) → bigint` (immutable, internal) = the one pricing rule.
- `admin_set_zone_fare(p_admin_id, p_zone_id, …)` (service role): validates (non-negative, bands
  ascending, min ≤ max), appends a version, logs who changed it.
- RLS: authenticated read of current config for enabled zones (to show "how fees work"); writes
  only via the RPC.
- Shared: `packages/shared/src/domain/fares.ts` — `computeDeliveryFeeCentavos(config, meters)`
  mirroring the SQL (same rounding), `FareConfig` type + zod schema, `describeFare()` copy.
  `PHASE1_BOGO.deliveryFeeBasePhp` stays as the seed default.
- Web-admin `/zones`: fare editor per zone (model picker, fields per model, basis, live preview
  table "1 km / 3 km / 5 km / 10 km → ₱"), version history. Reuse `assertAdmin` + service-client RPC
  pattern from `apps/web-admin/src/lib/admin/kyc.ts`.

### 3. Quotes + Routes API (server)
- Secrets: `GOOGLE_MAPS_SERVER_KEY` (Edge Function secret, IP/API-restricted to Routes API only).
- Migration `…_delivery_quotes.sql`:
  - `errands` += `pickup_location geography(Point)`, `dropoff_location geography(Point)`,
    `distance_meters int`, `fare_basis text`, `fare_config_id`, `fee_breakdown jsonb`.
  - `delivery_quotes` (customer_id, zone_id, kind, pickup/dropoff points, distance legs,
    distance_source `google|estimate`, fare_config_id, fee_centavos, rider_id null, expires_at
    now()+10 min, used_at). Select-own RLS; no client writes.
  - `record_delivery_quote(...)` (service role) computes the fee with `fare_for_distance` — the
    Edge Function supplies only the measured distance.
  - `create_errand_v2(..., p_quote_id)`: quote must be the caller's, unexpired, unused, same zone/
    kind/points; copies points, distance, fee, config id onto the errand. Old `create_errand` keeps
    working as flat zone base (old app builds) and is retired later.
  - Rider basis: `customer_select_rider_v2(p_errand_id, p_rider_id, p_quote_id)` locks the fee
    from a per-rider quote at pick time (customer sees each rider's fee in the list before
    picking — still "fixed before committing").
- Edge Function `delivery-quote` (`supabase/functions/delivery-quote/`): auth caller → validate
  points inside the zone (`customer_zone_at`) → Routes `computeRoutes` (store→drop-off) or
  `computeRouteMatrix` (rider positions → store, for the rider basis; riders from
  `match_riders_nearby`, location ≤ 5 min old) → `record_delivery_quote`. Guards: per-customer
  rate limit (e.g. 30 quotes/hour), 15-min cache of identical rounded point pairs, `fieldMask` to
  distance+duration only (cheapest SKU), timeout → fallback **straight-line × road factor** (config,
  default 1.3) flagged `distance_source = estimate`.
- Implement `GoogleRoutesProvider` against the existing `MapsProvider.routeEstimate` shape.

### 4. Mobile: map + pins
- `react-native-maps` with `PROVIDER_GOOGLE`; `app.config.ts` plugin with Android/iOS keys from
  env (app-restricted). Needs an **EAS development build** (`eas.json`, `expo-dev-client`);
  prototype mode keeps working with a static mock map.
- `PinPicker` component (map tap/drag, "use my location", stays inside zone boundary; no paid
  Places search in this phase — store name stays free text, optional pin).
- Pabili form (`apps/mobile/app/(customer)/request.tsx`): drop-off pin (prefill from saved place),
  store pin or "any nearby store" → fetch quote → show fee + distance → submit with quote id.
- Padeliver (F3.1): pickup + drop-off pins → quote.
- Rider picker: show per-rider fee when the zone basis is rider→store→drop-off.
- Rider jobs: map with store and drop-off pins (read-only).
- `apps/mobile/src/lib/delivery-quote.ts` + prototype mock.

### 5. Out of scope here (later slices)
Live tracking map / background GPS (F5.3), Places autocomplete for stores, multi-stop (F3.5).

## Delivery order (each its own PR to `staging`, CI green before merge)
1. Docs (step 1) — no code.
2. Fare config + admin editor + shared pricing (step 2).
3. Quotes + Edge Function + errand v2 RPCs (step 3).
4. Mobile map + pins + quote UI (step 4).

## Verification
- **Pricing parity:** one table of cases (flat / per_km incl. included metres, rounding, min/max /
  bands, beyond max distance) run by Vitest (`fares.test.ts`) **and** pgTAP (`fares.test.sql`) —
  same inputs, same pesos.
- **Existing tests unchanged:** `errand_lifecycle.test.sql` still sees 5500 and 660 because the
  seeded config is flat ₱55; `payments.test.ts` untouched. `pnpm check:tests` must stay green.
- **Security (pgTAP):** clients cannot write `zone_fare_config` / `delivery_quotes`; a quote can't be
  reused, used after expiry, used by another customer, or used for different points; fee on the
  errand always equals the quote; non-admin `admin_set_zone_fare` refused. Add mutations to the
  break-one-rule pass.
- **Edge Function:** e2e step in `scripts/e2e/rider-flow.mjs` (or a new `fare-flow.mjs`) with
  the Routes call stubbed in CI (`ROUTES_STUB=1`) and a fallback-path check; one manual run with
  the real key against hosted.
- **App:** dev build on Rendyll's Android phone — pin drop, quote shown, errand created with the
  quoted fee, rider sees pins; admin changes the fare and a new quote reflects it while old errands
  keep their locked fee.
- **Cost:** Google Cloud budget alert at $1; check Routes usage after the first test week.
