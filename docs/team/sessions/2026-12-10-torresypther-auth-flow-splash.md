---
date: 2026-12-10
dev: Torresypther
agent: claude-code
branch: xyp-frontend
features: [F1.1, F1.2]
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

## Decisions
- Home is the splash's flight target for returning users; the blue fades (Home isn't all blue) instead of dropping.
- Sign-in steps never compute their own next step any more; only `entryRoute` does.

## Not done / loose ends
- Signed-in cold start (splash → Home flight) **not checked on a phone**; web can't replay it (prototype sessions
  don't persist). Check on Expo Go for both flavors, and with Reduce motion on.
- Rider Home still fills its rider data after the reveal (header shows "Rider" briefly).
- Plan decisions D1–D5 need both devs. Nothing committed.

## Verification
- `pnpm typecheck` — 3/3 OK. `pnpm test` — shared 237, mobile 125 (incl. 16 new), web-admin 23, all pass.
  `pnpm check:tests` — all 239 existing tests in place.
- Web preview (customer, prototype, 375×812): Phone → Code → Name → Location (skip) → Home works, no console
  errors; Home header shows the mark.

## For Rendyll
- Plan W2.3–W2.4 touch the Pabili form (`request.tsx`) — coordinate with your Pabili ordering v2 before either starts.
- Please weigh in on D1 (rider CTA colour) and D3 (account deletion RPC — needs a migration).
