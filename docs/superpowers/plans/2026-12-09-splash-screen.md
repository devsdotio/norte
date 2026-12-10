# Splash Screen ("B spring, gentle") Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On every cold start, the Norte mobile app (customer and rider flavors) opens on Electric Blue, draws the white winged-F outline with gentle springs, fills each piece, fades in "norte" and "Norte is always with you", and holds that frame until sign-in is ready.

**Architecture:** The spring numbers live in `uiMotion.splash` (shared tokens). A pure timeline/phase module in `apps/mobile/src/lib` turns them into delays and decides when to leave, and is unit-tested with Vitest. A `SplashAnimation` component drives `react-native-svg` paths with RN `Animated.spring`. `LaunchLoading` becomes the static final frame. `app/index.tsx` plays the animation once per cold start. The native splash is plain blue (`expo-splash-screen`, no image).

**Tech Stack:** Expo SDK 58, expo-router, React Native `Animated`, react-native-svg 15.16.0, expo-splash-screen, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-09-splash-screen-design.md`

## Global Constraints

- Background `brandColors.electricBlue` (#3760F8); mark `logoVariants.onBlue` (white); coral dot `brandColors.sunsetCoral`; Figtree via `font` in `kit/theme.ts`. No raw hexes in app code (`app.config.ts` may use the literal with a comment, as it already does).
- Gentle springs, mass 1: draw stiffness 120 / damping 17; piece pop 260 / 16 from scale 0.9; whole mark 140 / 15 from scale 0.9; stagger 130 ms; fill starts at 0.42 × the draw spring's settle time; stroke 13 at rest, up to 27 at peak.
- Wordmark appears at ≤ 1400 ms. The animation never loops and never replays in the same session.
- Reduce motion → final frame at once.
- If the hold passes 2500 ms, a coral spinner fades in under the tagline.
- No new animation library (no Reanimated, no Lottie). The only new dependency is `expo-splash-screen` (via `npx expo install`).
- Domain/token changes ship with tests (ADR-012). Never edit an existing test's expectations.
- Do not commit unless the developer asks. Each task ends with a checkpoint instead.

## Review Focus

1. **Auth finishes before the animation** (fast network, cached session) → the app still waits for the animation to end, then leaves. Pinned by the `splashPhase` tests in Task 2.
2. **Auth takes very long or fails** (offline) → the final frame holds, the spinner appears after 2500 ms, and `ProfileRetry` / redirect still work once loading ends. Pinned in Task 2 (`waiting` phase) and checked by hand in Task 5.
3. **Returning to `/` later in the session** (sign-out, redirect back to the index) → no replay; the static frame shows. Pinned by the `hasSplashPlayed` test in Task 2.
4. **Reduce motion on** → no drawing; finished immediately. Pinned in Task 2 (`reduceMotion` makes the phase `done`/`waiting` at 0 ms).
5. **Rider `gate.tsx` wait** → the static final frame on blue, no animation. Checked by hand in Task 5.

---

### Task 1: Splash spring tokens + outline lengths (shared)

**Files:**
- Modify: `packages/shared/src/brand/design-tokens.ts` (inside `uiMotion`, after `spring`)
- Modify: `packages/shared/src/brand/logo.ts` (add `lengths` to `logoMark`)
- Test: `packages/shared/src/brand/design-tokens.test.ts` (new `it` blocks only), `packages/shared/src/brand/logo.test.ts` (new `it` only)

**Interfaces:**
- Produces: `uiMotion.splash = { stagger: 130, closeFraction: 0.42, strokeRest: 13, strokePeak: 27, draw: { stiffness: 120, damping: 17, mass: 1 }, pop: { stiffness: 260, damping: 16, mass: 1, from: 0.9 }, mark: { stiffness: 140, damping: 15, mass: 1, from: 0.9 }, waitSpinnerAfter: 2500, wordmarkBy: 1400 }`
- Produces: `logoMark.lengths: { top: 3978, middle: 2762, base: 2512 }` (path lengths in viewBox units, measured in a browser with `getTotalLength()`; react-native-svg has no synchronous equivalent).

- [ ] **Step 1: Write failing tests** in `design-tokens.test.ts` → `describe("design tokens — motion")`:
  - `it("keeps the splash springs gentle")`: for each of `draw`, `pop`, `mark`, the damping ratio `damping / (2 * Math.sqrt(stiffness * mass))` is `> 0.45` and `< 1` (a soft overshoot, never stiff or wobbly); `pop.from` and `mark.from` equal `0.9`.
  - `it("orders splash stroke widths")`: `strokeRest` 13 < `strokePeak` 27; `closeFraction` is within (0, 1).
  In `logo.test.ts`: `it("has a positive outline length per layer")`: the keys of `logoMark.lengths` equal the keys of `logoMark.paths`, and every value is a positive integer.
- [ ] **Step 2: Run** `pnpm --filter @norte/shared test` → the new tests FAIL (`splash` / `lengths` undefined).
- [ ] **Step 3: Add the values above** (with a one-line doc comment each, citing the spec) to `uiMotion` and `logoMark`. Keep `as const`.
- [ ] **Step 4: Run** `pnpm --filter @norte/shared test` and `pnpm --filter @norte/shared typecheck` → all PASS.
- [ ] **Step 5: Checkpoint** (no commit unless asked).

### Task 2: Splash timeline and phase logic (mobile, pure)

**Files:**
- Create: `apps/mobile/src/lib/splash-timeline.ts`
- Test: `apps/mobile/src/lib/splash-timeline.test.ts`

**Interfaces:**
- Consumes: `uiMotion.splash`, `logoMark.paths` key order (`top`, `middle`, `base`).
- Produces:
  - `springSettleMs(cfg: { stiffness: number; damping: number; mass: number }): number`: simulates a 0→1 damped spring at 60 fps (semi-implicit Euler) until |x−1| < 0.0008 and |v| < 0.002, after at least 20 steps; returns the ms.
  - `splashTimeline(): { pieceStart: Record<LogoLayer, number>; pieceClose: Record<LogoLayer, number>; wordmarkAt: number; taglineAt: number; finishedAt: number }`. `pieceStart = 150 + index × stagger`; `pieceClose = start + closeFraction × springSettleMs(draw)`; `wordmarkAt = max(pieceClose) + 180`; `taglineAt = wordmarkAt + 140`; `finishedAt = taglineAt + uiMotion.duration.slow` (320).
  - `type SplashPhase = "animating" | "holding" | "waiting" | "done"`
  - `splashPhase(input: { elapsedMs: number; ready: boolean; reduceMotion: boolean }): SplashPhase`. The effective end is `0` if `reduceMotion`, else `splashTimeline().finishedAt`. Before the end → `animating`. At or after the end: `ready` → `done`; not ready and `elapsedMs − end < waitSpinnerAfter` → `holding`; otherwise `waiting`.
  - `hasSplashPlayed(): boolean` / `markSplashPlayed(): void`: a module-level flag (once per JS runtime = once per cold start), plus `resetSplashForTests(): void`.

- [ ] **Step 1: Write failing tests** (`describe("splash timeline")`):
  - `springSettleMs(uiMotion.splash.draw)` is between 700 and 1100.
  - `pieceStart` is `{ top: 150, middle: 280, base: 410 }`; each `pieceClose[k] > pieceStart[k]`.
  - `wordmarkAt <= uiMotion.splash.wordmarkBy` (1400) and `> pieceClose.base`.
  - `splashPhase({ elapsedMs: 200, ready: true, reduceMotion: false })` → `"animating"` (auth was faster; we still wait).
  - At `finishedAt`: `ready: true` → `"done"`; `ready: false` → `"holding"`; at `finishedAt + 2500` with `ready: false` → `"waiting"`.
  - `reduceMotion: true` at `elapsedMs: 0` → `"done"` if ready, else `"holding"`.
  - `hasSplashPlayed()` is false after `resetSplashForTests()` and true after `markSplashPlayed()`.
- [ ] **Step 2: Run** `pnpm --filter @norte/mobile test -- splash-timeline` → FAIL (module missing).
- [ ] **Step 3: Implement** `splash-timeline.ts` with the signatures above (no React imports, so Vitest can load it).
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Checkpoint.**

### Task 3: `SplashFinalFrame`, `SplashAnimation`, and `LaunchLoading` on blue

**Files:**
- Create: `apps/mobile/src/components/splash/SplashFinalFrame.tsx`
- Create: `apps/mobile/src/components/splash/SplashAnimation.tsx`
- Modify: `apps/mobile/src/components/launch-loading.tsx` (render `SplashFinalFrame` with the spinner)

**Interfaces:**
- Consumes: Task 1 tokens, Task 2 `splashTimeline`, `LogoMark` / `logoMark` / `logoVariants.onBlue`, `useReducedMotion` from `kit/motion.tsx`, `font` and `space` from `kit/theme.ts`.
- Produces:
  - `SplashFinalFrame({ showSpinner?: boolean })`: full-screen Electric Blue; the mark (width 112, `onBlue`, `decorative`) centered at 42% height; "norte" in `font` ExtraBold 30 with −0.03em tracking, white, then a 7 pt coral dot; the tagline "Norte is always with you" (Medium 13, white at 90%). `accessible` with label "Norte. Norte is always with you". With `showSpinner`, a coral `ActivityIndicator` fades in below the tagline (`FadeIn` from the kit).
  - `SplashAnimation({ onFinished: () => void })`: the same layout, animated. Each layer is an `Animated.createAnimatedComponent(Path)`:
    - `progress` = `Animated.spring(0→1, { ...uiMotion.splash.draw, useNativeDriver: false })`, started at `pieceStart[layer]` (`Animated.delay` + `Animated.spring` in `Animated.sequence`; all layers in `Animated.parallel`).
    - `strokeDasharray = [len, len]` from `logoMark.lengths`; `strokeDashoffset = progress.interpolate({ inputRange: [0, 1], outputRange: [len, 0], extrapolate: "clamp" })`.
    - `strokeWidth = progress.interpolate({ inputRange: [0, 0.5, 1], outputRange: [strokeRest, strokePeak, strokeRest], extrapolate: "clamp" })`. The spring is fastest around the midpoint, so this follows its speed. Then a 240 ms timing to 0 from `pieceClose + 120`.
    - `fillOpacity`: a 200 ms timing (EASE_OUT) to 1 at `pieceClose[layer]`.
    - Pop: wrap each Path in an `Animated` `G` scaled by a `pop` spring from `pop.from` to 1 at `pieceClose[layer]`, with `originX`/`originY` at the layer's centre, computed once from the path bounds or set as constants next to the paths (builder's call; note which).
    - Whole mark: an `Animated.View` around the `Svg`, `transform: [{ scale }]`, with the mark spring from `mark.from` to 1, starting at 150 ms, `useNativeDriver: true`.
    - Wordmark and tagline: the kit's `FadeIn` with `delay = wordmarkAt` / `taglineAt`.
    - Calls `onFinished` once at `finishedAt` (a single `setTimeout`, cleared on unmount). With `useReducedMotion()` true, it renders `SplashFinalFrame` and calls `onFinished` on mount.
  - `LaunchLoading` → `<SplashFinalFrame showSpinner />` (keep the export name; `gate.tsx` keeps working unchanged).

- [ ] **Step 1: Write `SplashFinalFrame`** and switch `LaunchLoading` to it.
- [ ] **Step 2: Write `SplashAnimation`** to the interface above. Read every number from `uiMotion.splash` / `splashTimeline()`; none inline.
- [ ] **Step 3: Run** `pnpm --filter @norte/mobile typecheck` (or the root `pnpm typecheck`) → PASS.
- [ ] **Step 4: Checkpoint.**

### Task 4: Play once per cold start + native blue splash

**Files:**
- Modify: `apps/mobile/app/index.tsx`
- Modify: `apps/mobile/app/_layout.tsx`
- Modify: `apps/mobile/app.config.ts` (`plugins`)
- Modify: `apps/mobile/package.json` / `pnpm-lock.yaml` (via install)

**Interfaces:**
- Consumes: `SplashAnimation`, `SplashFinalFrame` (via `LaunchLoading`), and `splashPhase` / `hasSplashPlayed` / `markSplashPlayed` from Tasks 2–3.

- [ ] **Step 1: Install** with `pnpm --filter @norte/mobile exec npx expo install expo-splash-screen` → `package.json` lists `expo-splash-screen` at an SDK 58 version.
- [ ] **Step 2: Config:** add to `plugins` in `app.config.ts`: `["expo-splash-screen", { backgroundColor: "#3760F8" }]` with no `image` (the docs make it optional), plus the comment `// brandColors.electricBlue — the logo draws in-app (SplashAnimation)`.
- [ ] **Step 3: `_layout.tsx`:** call `SplashScreen.preventAutoHideAsync()` at module scope (not awaited, per the Expo docs). Hide it with `SplashScreen.hideAsync()` once fonts are loaded (or have errored) and the root view has laid out (`onLayout` on a root `View`), so the blue native splash hands over to the blue first frame without a flash. Change the stack's `contentStyle` background to Electric Blue only for `index` (`Stack.Screen name="index"` options), so other screens keep Graphite Navy.
- [ ] **Step 4: `index.tsx`:** if `!hasSplashPlayed()`, render `SplashAnimation` until `splashPhase({ elapsedMs, ready: !loading, reduceMotion })` is `done`, then call `markSplashPlayed()` and continue with the existing redirect logic. Track `elapsedMs` from mount, and with `onFinished` setting an `animationDone` flag; only `holding` / `waiting` need re-renders, so use one timer for the 2500 ms spinner. In `waiting`, swap to `<LaunchLoading />` (which has the spinner). If the splash has already played, keep today's behaviour (`<LaunchLoading />` while loading). The `!supabaseConfigured` redirect stays first, so the animation doesn't run for a misconfigured build.
- [ ] **Step 5: Run** `pnpm typecheck` and `pnpm test` at the root → PASS, and `pnpm check:tests` → PASS.
- [ ] **Step 6: Checkpoint.**

### Task 5: Verify, docs, handoff

**Files:**
- Modify: `docs/PRODUCT.md` (Brand → "Logo & usage": add a "Splash" paragraph pointing at the spec and `uiMotion.splash`)
- Modify: `docs/team/sessions/2026-12-09-torresypther-logo.md`, `docs/team/WORKBOARD.md`

- [ ] **Step 1: Run** `pnpm typecheck`, `pnpm test`, `pnpm check:tests` → record the real counts.
- [ ] **Step 2: Visual check on Expo web**, if it runs: `pnpm --filter @norte/mobile dev:customer`, then press `w`, or add a `.claude/launch.json` entry and use `preview_start`. Screenshot at ~0.4 s, ~0.9 s and the final frame. Check the console for `react-native-svg` animated-prop warnings. If web can't run the flavor, say so; don't claim it.
- [ ] **Step 3: Hand-check list for the developer** (put it in the session log): device cold start on Android and iOS dev builds (Expo Go can't show the native splash); a slow network → spinner after 2.5 s; Reduce motion on → static; sign out → back at `/` with no replay; rider `gate` → static blue frame; watch for stutter on a low-end Android (the fallback is Reanimated, per the spec).
- [ ] **Step 4: Update docs** and run the `handoff` skill.
