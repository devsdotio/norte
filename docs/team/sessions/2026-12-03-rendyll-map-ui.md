# 2026-12-03 · Rendyll + Claude Code · F3.3 step 4: map in the app

Branch: `feat/F3.3-map-ui` (off `feat/F3.3-delivery-quotes`, PR 17).

## What changed
- **Map (ADR-025):** `apps/mobile/src/features/map/` — MapLibre GL JS 5.24.1 (unpkg, SRI-pinned) with
  OpenFreeMap "liberty" in `react-native-webview` 14.0.1 (Expo Go, no key); web build uses a sandboxed
  iframe. Messages both ways are validated (`parseMapMessage`, `serializeMapCommand`). OSM attribution
  always expanded; attribution links open in the browser.
- **PinPickerModal:** fixed centre pin, move the map, "Use my location", confirm.
- **Pabili form:** Delivery section — drop-off pin (prefilled from the saved place's point), "Any nearby
  store" or "Pin the store", small map preview, fee from `quote_delivery` (debounced, newest answer
  wins). Order goes through `create_errand_v2`; a quote within 30 s of expiry or rejected is re-priced.
  Button total = budget + quoted fee (no client-side fee guess).
- **Rider list:** matched around the errand's store/drop-off pin (GPS only for older errands). Rider basis:
  joins `quote_rider_fees`, shows each rider's fee, picks with `customer_select_rider_v2`.
- **Rider jobs:** `JobMap` on incoming and active cards; active ones get "To store" / "To drop-off"
  (Google Maps directions link, free).
- **Shared:** `domain/geo.ts` (`parseEwkbPoint` for PostgREST geography hex, `haversineMeters`,
  `formatDistance`, `quoteIsFresh`, `isLatLng`); `PHASE1_BOGO.mapCenter` / `mapZoom`.
- Errand reads select `fare_basis, distance_meters, pickup_location, dropoff_location`
  (`ERRAND_COLUMNS`); `CustomerAddress.location`.
- Prototype: quotes priced with the shared fare rules; sample errands carry pins.

## Checks
- Vitest: shared 170 (+8 geo), mobile 43 (+9 map). Typecheck 3/3. `check-tests` OK.
- Map page checked in a real browser: tiles, attribution, both pins, fit-to-pins, ready/centre messages.
- No new migration, so no DB test changes.

## Loose ends
- Hosted: `20251204090000` and `20251204100000` applied after all SQL tests passed on hosted with them
  (331/331, rolled back). Checked: Bogo fare flat ₱55 (zone fee 5500 kept), v2 RPCs present, anon can't
  quote, apps can't set fares, `purge-delivery-quotes` cron scheduled, errand columns added.
- Padeliver form (F3.1) not built; it reuses `PinPickerModal` + `quoteDelivery`.
- Revoke `create_errand` from apps in a follow-up migration (tests + `scripts/e2e/rider-flow.mjs` still use it).
- Not yet tried on a phone (WebView on Android/iOS).
- Installing the package needed the Expo dev server stopped (Windows file locks); it was stopped.
