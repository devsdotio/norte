---
date: 2026-12-10
dev: Torresypther
agent: claude-code
branch: xyp-frontend
features: [F1.1, F1.2, F5.2]
---

# Auth flow cleanup, splash → Home hand-off, UI/UX audit + plan

## Goal
Remove redundant sign-in routing, make a signed-in cold start blend from the splash into Home, put the logo on the
home screens, and audit the rest of the UI/UX (subagents + review skills) into a plan.

## Done
- **One entry rule:** `apps/mobile/src/lib/entry-route.ts` (`entryRoute`, `RIDER_STEP_HREFS`) + `entry-route.test.ts`.
  `src/lib/launch-ready.ts` now exports `useEntryRoute()`; `useLaunchReady()` = route is not "wait".
- `app/index.tsx` redirects straight from `useEntryRoute()` (ProfileRetry on "retry").
- `src/lib/use-advance.ts` (`useAdvance`): Code (`app/(auth)/verify.tsx`) and Name (`app/(auth)/name.tsx`) move on
  by the entry rule from the state the providers already load. Removed `nextCustomerStep` (verify) and
  `shouldOfferPlaceStep` (`src/lib/customer-address.ts`): no second read of profile/place after sign-in. If the
  account doesn't load, Code shows an error + Continue; Name re-enables Continue.
- **Riders:** `src/lib/rider-entry.tsx` (`resolveRiderStep`, `RiderEntryProvider`, `primedRiderStep`) mounted in
  `app/_layout.tsx`. Launch and Code go straight to the rider's step (no gate hop); `app/(rider)/gate.tsx` reuses
  `resolveRiderStep`. `src/lib/use-rider-area.ts` trusts a step resolved in the last 15 s, so rider Home draws at
  once instead of blank behind a second check (focus re-check still runs).
- **Splash → Home:** `src/lib/splash-handoff.ts` adds `SplashBackdrop` ("matches"/"differs") to
  `registerSplashTarget`, plus `splashTargetBackdrop()` and `waitForSplashTarget()` (tests in
  `splash-target.test.ts`). `SplashOverlay` waits up to 250 ms for the next screen's target, and keeps/fades the
  blue when the backdrop differs. New `src/components/splash/useSplashCatch.ts` (`useSplashCatch`, `useHeldBySplash`).
  `AppHeader` gets `brand` (winged-F + "norte", the splash's flight target); `FadeIn` gets `hold`; `AppScreen`
  holds its section entrance until the splash leaves. `brand` on customer Home and `RiderHomeView`.
- **Audit + plan:** `docs/plans/2026-12-10-ui-ux-enhancements.md` (W0 done; W1–W6, decisions D1–D5).

### Later the same day: nearby-riders map in the Home header (uncommitted)
- Customer Home header **is** the map: `AppHeader` got a `background` prop (edge to edge, under the status bar,
  clipped to the rounded block). `src/features/customer/HomeHeaderMap.tsx` provides `HomeMapLayer` (OpenFreeMap
  centred on the saved place or Bogo, round rider badges with counts, blue gradient scrims top and bottom so white
  text stays readable) plus the pieces that float above it: `HomeMapStatus` ("N riders nearby"), `HomeMapWindow`
  (clear band), `HomeMapActions` ("Delivery from ₱55" + "Start an errand"). Logo, place title and search sit on top.
  Replaces the coral promo tile.
- Home revised (same day, after feedback): copy is service-neutral (the app will offer more than delivery): no store
  search, no delivery price. Logo row holds a small place button ("Set your place / Bogo City", `AppHeader`
  `titleInBrandRow`); recenter button beside it on the logo row (`AppHeader` `brandAside`); taller map (window 300) with a
  riders pill bottom-left (rider icon with a pulsing live dot, "7 riders nearby" + "Ready now"); riders drawn as motorbike markers pointing at the area with a count bubble, pulsing (reduced motion
  off). Map is interactive with MapLibre `cooperativeGestures` (two fingers / Ctrl+wheel move it, one finger scrolls
  the page); tapping a rider marker zooms in (**not verified**: the preview's automated clicks don't reach the
  sandboxed map iframe). "Riders are ready now · Book" card floats above the tab bar (AppScreen `bottomBar`); Book opens a service
  choice in place (Pabili, Padeliver, Ride "Soon": rides are Phase 2 per `MODULES.md`, not bookable), one tap opens
  `/request?kind=…`. Riders pill sits near the map's bottom-left edge. Stores
  are a compact sideways-scrolling row (`StoreCard` 216 px, no delivery pill).
- Home header collapses on scroll (`AppScreen` `headerPinnedHeight`, `useHeaderCollapse`): the logo row and the top of
  the map stay pinned at the top; content slides under. Riders pill positioned absolutely (no overlap with Categories).
- Map robustness (`map-html.ts`, `NorteMap`): tile/glyph errors no longer kill the map, 12 s load timeout, map
  creation failure (no WebGL) reported, two quiet reloads before "Map didn't load" (`MAP_AUTO_RETRIES`).
- Request form, fewer inputs (`src/lib/request-shortcuts.ts`, tests): quick-add item chips under "What do you need?",
  category guessed from the text until the customer picks one, one-tap budget amounts capped to a new customer's
  limit, store name (Pabili) and seller proof (Padeliver) folded until wanted. No fee/cap/settlement change.
- Location freshness (F6.1): `@norte/shared` `location-fix.ts` (`shouldPushFix`, `betterFix`, tests): send moves as
  soon as allowed (≥ 15 s apart, ≤ 4/min per SCALABILITY.md), heartbeat every `riderLocationRefreshSeconds` when still,
  hold vague (> 100 m) fixes and GPS jumps (> 40 m/s) unless the pin would go stale (3× heartbeat).
  `useRiderLocationSync` now watches the position (`watchRiderGps`, high accuracy, 5 s / 10 m) and sends the most
  accurate recent fix; `readRiderGps` uses a recent precise last-known fix at once, else high accuracy with an 8 s
  fallback. Customer Home rider map reloads on app foreground and stops polling in the background.
  **Not tried on a phone** (web preview can't exercise GPS); request form not re-checked in the preview (pane in use).
- **Fix: name + location asked on every sign-in.** Prototype mode kept the name, consent and saved place only in
  memory, so a reload (which also signs you out) forgot them. They now persist through AsyncStorage
  (`setPrototypeStorage` in `src/prototype/backend.ts`, plugged in by `customer-address.ts`; test
  `src/prototype/customer-persist.test.ts`). Live mode: a failed saved-place read was treated as "no place" and sent the
  customer back to Location; it now retries once and a failure no longer counts as missing (`needsPlaceStep` in
  `entry-route.ts`, tests). Checked in the preview: sign up → reload → sign in again goes straight to Home.
- **Home map centres on the customer.** `pickHomeMapCenter` (`src/lib/home-map-center.ts`, tests): the phone's
  position if location was already allowed and it is within 30 km of the zone (never prompts on Home:
  `readGrantedPosition`), else the saved pin, else the zone centre. No more fitting to the riders; the recenter button
  flies back to the customer; nearby riders are counted around the same point. New map option `padding`
  (`map.setPadding`, test) so the centre sits in the clear band under the logo row.
- `.claude/launch.json`: `mobile-web-customer-live` (port 8085, `EXPO_PUBLIC_PROTOTYPE=0`) to preview live mode on web.
  Live Home shows "Couldn't load riders" until migration `20251210090000` is on hosted (RPC 404).
- **Migration `20251210090000_nearby_riders_preview.sql` applied to hosted** (NorteExpress, marked production; developer
  approved). `pnpm test:db:hosted --yes --with-migration …` → 10/10 (rolled back), then `db push --linked --yes`.
  The CLI link had been lost here; re-linked to `lwyyudnjzzbkcdeueupz`. Hosted had `20251207090000_permission_fixes.sql`
  (from `main`) missing on this branch; copied unchanged from `origin/main` so push would run. `scripts/test-db-hosted.mjs`
  gained `--yes` (passed to the CLI, which asks for consent on a production project). Live Home now says
  "No riders nearby" (no riders online) instead of "Couldn't load riders".
- **Home map: one finger moves it**; `cooperative` off. While a finger is on the map the page doesn't scroll
  (`useScrollLock` in `AppScreen`, `onTouchStart/End` on the map layer, `setNativeProps` so the first move isn't a
  scroll). Not tried on a phone (web preview input can't reach the map iframe).
- `docs/PHASE1_STATUS.md` F5.3 moved ⬜ → 🔧 (position watch + push filter, approximate Home rider map); WORKBOARD line
  updated. Checks: typecheck 3/3, tests shared 252 / mobile 139 / web-admin 23, `check:tests` OK (239). Nothing committed.
- Migration `supabase/migrations/20251210090000_nearby_riders_preview.sql`: `nearby_riders_preview(zone, lng, lat)`,
  read-only, `authenticated` only. Reviewed by `rls-reviewer`; its blockers are fixed: origin snapped to the grid and
  the 5 km cut made cell-to-cell (no edge probing), freshness on `last_location_at` (not `updated_at`), cells of one
  rider get no position (k = 2) and a separate `total` keeps the count honest. SQL test
  `supabase/tests/nearby_riders_preview.test.sql` (**not run**: no Docker; hosted run not done).
- Shared `packages/shared/src/domain/nearby-preview.ts` (`summarizeNearbyRiders`, 6 tests); mobile
  `src/lib/nearby-riders.ts` (`useNearbyRiders`, polls every 30 s while Home is focused; prototype cells).
- Map page: optional `label` on pins draws a round count badge; optional `padding` for `fitBounds`
  (`map-html.ts`, `NorteMap` `fitPadding`); new tests, existing ones untouched.
- Fix: `primeSplashHandoff` tells subscribers after render (React "cannot update a component while rendering"
  warning from `SplashOverlay` once `AppHeader` subscribed).
- Docs: migration head/count in `AGENTS.md`, `DATABASE.md`, `PHASE1_STATUS.md`; F5.2 row notes the map and the
  `match_riders_nearby` exact-distance gap the reviewer found.

## Decisions
- Home is the splash's flight target for returning users; the blue fades (Home isn't all blue) instead of dropping.
- Sign-in steps never compute their own next step any more; only `entryRoute` does.

## Not done / loose ends
- Signed-in cold start (splash → Home flight) **not checked on a phone**; web can't replay it (prototype sessions
  don't persist). Check on Expo Go for both flavors, and with Reduce motion on.
- Rider Home still fills its rider data after the reveal (header shows "Rider" briefly).
- Plan decisions D1–D5 need both devs. Committed as `88da810` on `xyp-frontend`, not pushed.

## Verification
- `pnpm typecheck` — 3/3 OK. `pnpm test` — shared 237, mobile 125 (incl. 16 new), web-admin 23, all pass.
  `pnpm check:tests` — all 239 existing tests in place.
- Web preview (customer, prototype, 375×812): Phone → Code → Name → Location (skip) → Home works, no console
  errors; Home header shows the mark. Header map: chip "7 riders nearby", badges "2" and "3" clear of the overlays.
- After the map work: `pnpm typecheck` OK; `pnpm test` shared 243, mobile 128, web-admin 23; `check:tests` 239 in place.

## For Rendyll
- **Apply migration `20251210090000_nearby_riders_preview.sql`** after `pnpm test:db:hosted --with-migration ...`
  passes (not done yet). Until then the live app shows "Couldn't load riders" on the Home map.
- `match_riders_nearby` (yours) returns `rider_id` + exact distance to any signed-in caller with any origin and an
  unbounded radius, so riders can be triangulated. Suggest rounding distance to 100 m and clamping the radius.
- Plan W2.3–W2.4 touch the Pabili form (`request.tsx`) — coordinate with your Pabili ordering v2 before either starts.
- Please weigh in on D1 (rider CTA colour) and D3 (account deletion RPC — needs a migration).

## Committed and pushed (end of session)

`xyp-frontend` pushed to origin (`811974f..fb973dc`): `88da810` plus 7 commits (`0d78764` shared, `139666a` db,
`16b9395` rider GPS, `9c2b31e` sign-in fix, `f4fcc5d` request form, `9f33f24` Home map, `fb973dc` docs).
**PR not opened**: `gh` is not signed in on this machine. Open it into `staging`
(https://github.com/devsdotio/norte/compare/staging...xyp-frontend?expand=1) or run `gh auth login` and ask again.
This log update itself is not committed.
