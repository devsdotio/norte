---
date: 2026-12-09
dev: Torresypther
agent: claude-code
branch: xyp-frontend
features: [brand]
---

# New logo mark (winged F, Electric Blue)

## Goal
Replace the placeholder brand with the user's winged-"F" logo, recoloured to the ADR-024 palette, and use it across the mobile app and web admin.

## Done
- `packages/shared/src/brand/logo.ts`: the mark traced from the supplied PNG as three paths (`logoMark`, viewBox `0 0 1472 1208`), `logoVariants` (`color` = Electric Blue, `onBlue`/`onDark` = white, `mono` = currentColor), `logoSvg()`. Exported from `packages/shared/src/index.ts`. Tests in `logo.test.ts` (8).
- `packages/shared/src/brand/assets/`: `norte-mark-{color,on-blue,on-dark,mono}.svg`, `norte-app-icon.svg`, `norte-adaptive-{foreground,monochrome}.svg`, `norte-splash-icon.svg`.
- `apps/mobile/assets/*.png` replaced: the icon is a white mark on Electric Blue, the Android background is solid #3760F8, and the foreground, monochrome, splash and favicon are regenerated at the same sizes.
- Wiring (agent, interrupted before it reported, so review it): `apps/mobile/src/components/kit/logo.tsx` (`LogoMark`, `react-native-svg` 15.16.0 added), the lockup in `auth-shell.tsx`, the new `apps/mobile/src/components/launch-loading.tsx` (mark + coral spinner on Graphite Navy) used by `app/index.tsx` and `(rider)/gate.tsx`, admin `src/components/ui/logo-mark.tsx` + the `Wordmark` lockup + `src/app/icon.svg`, the Android adaptive background in `app.config.ts` set to #3760F8, and `docs/PRODUCT.md` "Logo & usage".
- Splash screen built (plan `docs/superpowers/plans/2026-12-09-splash-screen.md`, spec `docs/superpowers/specs/2026-12-09-splash-screen-design.md`): `uiMotion.splash` spring tokens + `logoMark.lengths` (shared, tested); `apps/mobile/src/lib/splash-timeline.ts` (+ 7 tests); `apps/mobile/src/components/splash/` (`SplashAnimation`, `SplashFinalFrame`, `useSplashGate`); `LaunchLoading` is now the still splash frame on blue; `app/index.tsx` plays it once per cold start; `app/_layout.tsx` holds the native splash until fonts + first layout; `expo-splash-screen` ~58.0.15 added with a plain `#3760F8` native splash.
- Splash review + fixes: a fresh reviewer found 0 critical / 2 important. Fixed: the gate now uses the animation's own "done" signal instead of comparing clock times (a clock step-back could strand it); the piece pop scales from each piece's centre; the stroke is hidden until each piece starts drawing; the root view is navy again, so screen fades never show blue.
- "Splash not rendering" (developer report): root cause — the splash ended on a fixed 1.4 s timer while RN springs advance one capped step per frame, so with few frames (busy start-up, a hidden/background page) it was dismissed half-drawn or blank. Now `SplashAnimation` reports done when its composite animation completes. Fill/pop are chained after each piece's draw lands, and the words are in the same animation. A 4 s safety cap (`splashTimeline().safetyMs`) covers a stalled animation.
- Web console warnings fixed: `LogoMark` passes ARIA attributes (`aria-hidden` / `role="img"` + `aria-label`) on web and the RN accessibility props on native; the splash's animated SVG parts drop `collapsable` on web. The splash was checked in a visible browser: it draws, fills, shows the words, then goes to sign-in.
- Splash revised (developer request): emblem only, 200 pt and optically centred (box nudged right/down by 60% of the gap to the shape's centroid (632, 553), placed at 47% height) — "norte" and the tagline removed from the animation and the still frame (`LaunchLoading`). The timeline now ends 450 ms after the last piece closes (`uiMotion.splash.settledBy` replaces `wordmarkBy`). Docs: PRODUCT.md, spec revision note.
- Splash lengthened to 2 s (`uiMotion.splash.totalMs` replaces `settledBy`); outline draw made thorough: draw spring 55/13 (was 120/17), stagger 200 ms, `closeFraction` 0.85, fill waits until the outline is within 0.3% of closed. Safety cap 5 s.
- Outline convergence: `logoMark.corner` (70, 719) added; the top and base paths are re-started halfway round from that corner (same shapes, same lengths; middle already was), and each outline is drawn as two strokes running opposite ways so they close in the corner.
- Converging outlines overlapped near the tips (each stroke straddled its edge and spilled into the narrow gaps). Fix: each piece's outline is clipped to its own shape (`ClipPath` per layer, stroke ×2 so the visible weight is unchanged), so the lines stay separate and match the final logo.
- Root cause of the remaining overlap (developer's diagnosis): each piece drew at 90% scale around its own centre and popped to 100% on fill, so the pieces were misaligned while drawing and snapped into place after the outlines met. The per-piece pop (and `uiMotion.splash.pop`) is removed; pieces draw at their final positions. Emblem reduced to 150 pt (developer: 200 pt was too large).
- Splash → sign-in integration (developer: "integrate it with the sign up screen, minimise the fade"): `src/lib/splash-handoff.ts` (state none/covering/leaving/landed, target registry with timeout, exit plan, flight math; 5 tests) + `useSplashHandoff`. `AuthShell` (first visit under the splash) holds its entrance, registers its header logo, keeps the logo row still, slides the sheet up from off-screen (damping 26, no overshoot) and slides "norte" out on landing. `SplashOverlay` draws its own blue and picks flight / zoom / fade. Token `uiMotion.splash.flight` (620 ms, ease-in-out; test).
- Sign-in header lockup (developer: "norte." not visually aligned with the logo): the mark stood on the baseline and towered ~11 px over the all-lowercase word. It is now centred on Figtree's x-height band (`WORDMARK_MARK_LIFT` in `auth-shell.tsx`, x-height 0.5 em measured); the coral dot stays on the baseline. Measured: mark centre 37.7 vs x-height centre 38.1.
- Splash stuck on the phone (developer report, Expo Go Android). Cause: the exit waited on `Animated.Value.stopAnimation` callbacks for native-driven values (the scale probe) with no time limit; if the native side never answers, the hand-off never reaches "leaving" and the splash covers the app. Fix: the probe no longer round-trips to native (exact scale when the animation completed; otherwise it pins the values to their end state), and every exit measurement goes through `withTimeout` (150 ms, falls back to zoom-through). New `withTimeout` in `splash-handoff.ts`, 2 tests (RED→GREEN). Browser: splash runs to the end and hands over. Confirmed on the phone by the developer (2026-12-09).
- Flight landed off / jumped (developer report). Causes found: (1) the start width assumed the planned end scale (150 × 1.03) but the emblem can still be mid-spring when the exit starts (seen at 135 pt when the safety cap ended a stalled run), so the size and position were off and the real logo jumped on swap; (2) the flight depended on a pixel `transformOrigin` string and on `useWindowDimensions`, which on Android can differ from the layer's real frame. Fix: `SplashAnimation` exposes a scale probe (stops the springs, reports the real scale); the overlay measures its own frame with `measureInWindow` and `splashFlight` now compensates for scaling about the layer's default centre (new test, RED→GREEN). Verified in the browser: projected landing (38.4, 32.25) vs header logo centre (38.49, 32.26).
- Seamless hand-off: `useSplashGate` replaced by `SplashOverlay`, a layer in the root layout over the Stack (the first route loads underneath; this also covers deep-link cold starts, the old M10). `useLaunchReady` is shared by the overlay and `app/index.tsx`. The emblem drifts to 1.03 after the last close and the exit zooms to 1.2 while fading (450 ms, a bezier curve that starts at the drift's speed), anchored on the emblem's visual centre. Tests: `splashExit`, drift timing, speed matching.
- `apps/mobile/vitest.config.ts` and `apps/web-admin/vitest.config.ts` added: a stray `vite.config.ts` in the home folder was stopping both suites from starting.
- Docs: PRODUCT.md (Logo & usage + Launch splash), BLUEPRINT_ALIGNMENT D4 decided, PHASE1_STATUS brand line, TESTING.md; vault refreshed (`graphify update .` + `export obsidian`).

## Decisions
- Logo is a single colour (the user's choice): Electric Blue on light surfaces, white on Electric Blue and Graphite Navy. An earlier multi-colour version (navy, coral and blue layers) was rejected.
- The app icon is a white mark on Electric Blue, not on the dark squircle the old PRODUCT.md text described.
- Splash: the developer compared three throwaway directions (coming together / drawn outline / rider arrives) and chose the drawn outline with the gentle spring. Implementation is approach 1 (RN `Animated`). Reanimated is the fallback only if it stutters on a low-end Android.

## Not done / loose ends
- The logo wiring from the interrupted agent now passes typecheck and tests, but only the splash code got a fresh review.
- Device checks still to do (dev build; Expo Go can't show the native splash): cold start on Android and iOS, slow network → spinner after 2.5 s, Reduce motion → still frame, sign out → no replay, rider gate → still blue frame, stutter on a low-end Android (fallback: Reanimated).
- Nothing has been checked on a device yet. A native build is needed for the new icons and splash; Expo Go shows only the in-app mark.

## Verification
- `pnpm --filter @norte/shared test`: 233 passed, and typecheck is clean (reported by the agent). Full repo: `pnpm typecheck` passes; `pnpm test` passes (shared 236, mobile 97, web-admin 23); `pnpm check:tests` OK (239 existing tests in place). Splash seen running in a static web export of the app (draws, fills, wordmark + tagline, then on to sign-in).

## For Rendyll
- New dependency `react-native-svg` in `apps/mobile`, so run `pnpm install` after pulling. Use `LogoMark` / `logoVariants` from `@norte/shared`; don't copy the path data.
