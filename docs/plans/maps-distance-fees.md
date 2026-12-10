<!-- Approved 2026-12-03 by Rendyll. Steps ship as separate PRs to staging, in order. -->

# Maps (OpenFreeMap) + distance-based, admin-configurable delivery fees

> **Revised 2026-12-03:** Google needs a billing account (a $30 prepayment) even for the map, so maps are **OpenFreeMap tiles in MapLibre** and distance is **straight line × zone road factor in PostGIS** (ADR-025). Steps 3 and 4 below are the revised versions; road routing (OSRM or Google) is a later upgrade.

## Context
The delivery fee is a flat ₱55 per zone (`service_zones.delivery_fee_base_centavos`, read by
`create_errand`; locked in `docs/PHASE1_LOCKED.md`). Rendyll wants the fee charged per delivery by
distance, with the pricing **and** the distance basis configurable by admins, and a real map in the
app. Today: `packages/shared/src/integrations/maps.ts` defines a `MapsProvider` interface with no
implementation (ADR-003 "deferred"); errands store **no coordinates** (only `dropoff_landmark` /
`pickup_hint` text); `customer_addresses.location`, `rider_presence.last_location` and
`customer_zone_at()` already exist; no map library is installed.

Decisions made with Rendyll (2026-12-03):
- ~~**Provider: Google.**~~ *Superseded 2026-12-03 — see the revision note above and ADR-025.* `react-native-maps` (Google on Android; free mobile SDK) for map + pins;
  **Routes API (Compute Routes / Route Matrix, Essentials)** server-side for road distance —
  10,000 free calls/SKU/month, then ≈$5 per 1,000. Pilot (<500 trips/mo) costs ₱0.
- **Fee model: admin-configurable per zone** — flat, per-km, or distance bands.
- **Distance basis: admin-configurable per zone** — `store → drop-off` or `rider → store → drop-off`.
- **Fee is fixed before the customer commits** and never changes afterwards.

Rule kept from ADR-016: the client never sends a fee. The server measures, prices and stores it.

## Approach

### 1. Docs first (Rendyll asked for this before any code)
- `docs/DECISIONS.md`: **ADR-025** (as first drafted: Google Maps Platform; now OpenFreeMap) (supersedes ADR-003: react-native-maps +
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

### 3. Quotes (server, no external service)
- Migration `…_delivery_quotes.sql`:
  - `errands` += `pickup_location geography(Point)`, `dropoff_location geography(Point)`,
    `distance_meters int`, `fare_basis text`, `fare_config_id`, `quote_id`.
  - `delivery_quotes` (customer, zone, kind, points, distance legs, `distance_source`, fare version,
    fee, rider null, `expires_at` = now() + 10 min, `used_at`). Select-own RLS; no client writes.
  - `quote_delivery(p_kind, p_zone_slug, p_dropoff, p_pickup | null)` (SECURITY DEFINER): points must
    be inside the zone; distance = `ST_Distance` × road factor; fee via `fare_for_config`; refuses
    beyond the longest delivery; "any nearby store" Pabili = `no_store_fee_centavos`; rate-limited.
    For the rider basis it returns the store → drop-off part, and `quote_rider_fees(p_quote_id)`
    adds each nearby rider's leg (from `rider_presence.last_location`, ≤ 5 min old).
  - `create_errand_v2(..., p_quote_id)`: quote must be the caller's, unexpired, unused, same zone and
    kind; copies points, distance, fee and fare version onto the errand. `customer_select_rider_v2`
    locks a per-rider fee for the rider basis. Old `create_errand` keeps the zone fee for old builds.
- Road routing later: an Edge Function fills `distance_meters` from OSRM or Google and records
  `distance_source`; nothing else changes.

### 4. Mobile: map + pins
- `react-native-webview` (in Expo Go) hosting MapLibre GL JS with the OpenFreeMap "liberty" style and
  OSM attribution. A `PinPicker` screen: tap or drag a pin, "use my location", stays inside the zone;
  messages pass the point back to React Native. No API key, no dev build.
- Pabili form: drop-off pin (prefilled from the saved place), store pin or "any nearby store" →
  quote → fee and distance shown → create with the quote. Padeliver (F3.1): pickup + drop-off pins.
- Rider picker shows per-rider fees on the rider basis; rider jobs show the pins read-only.
- Prototype mode keeps a mock quote and a static map.

**Built (2026-12-03, `feat/F3.3-map-ui`):** `src/features/map/` — `map-html.ts` (MapLibre GL JS 5.24.1
from unpkg, pinned with Subresource Integrity; OpenFreeMap liberty; attribution always expanded;
validated message bridge), `NorteMap` (WebView on phones, sandboxed iframe on web), `PinPickerModal`
(fixed centre pin, move the map, "use my location"), `navigation.ts` (Google Maps directions link,
no key). Pabili form: drop-off pin (prefilled from the saved place), "any nearby store" or a store pin,
fee from `quote_delivery` shown before ordering, order through `create_errand_v2` (a stale or spent
quote is re-priced automatically). Rider list is matched around the store/drop-off pin; on the rider
basis it shows each rider's fee and picks through `customer_select_rider_v2`. Rider job cards show
the pins and "To store" / "To drop-off" buttons. Prototype prices with the shared fare rules.
**Not done here:** Padeliver form (F3.1, still "Soon" in the app; it reuses `PinPickerModal`), and
revoking the old `create_errand` from apps (a follow-up migration once hosted has the F3.3 migration
and the e2e script moves to quotes).

### 5. Out of scope here (later slices)
Live tracking map / background GPS (F5.3), Places autocomplete for stores, multi-stop (F3.5).

## Delivery order (each its own PR to `staging`, CI green before merge)
1. Docs (step 1) — no code.
2. Fare config + admin editor + shared pricing (step 2).
3. Quotes in the database + errand v2 RPCs (step 3).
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
- **Quotes:** pgTAP for distance (known Bogo point pairs), road factor, refusals (outside zone, too far, expired, reused, someone else's quote) and the rider basis; one HTTP check in `scripts/e2e`.
- **App:** Expo Go on Rendyll's Android phone — pin drop, quote shown, errand created with the
  quoted fee, rider sees pins; admin changes the fare and a new quote reflects it while old errands
  keep their locked fee.
- **Cost:** ₱0 — no external service is called.
