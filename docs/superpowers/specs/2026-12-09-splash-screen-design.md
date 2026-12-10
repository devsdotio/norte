# Splash screen: "B spring, gentle"

> **Revision 2026-12-09 (developer):** the splash shows the emblem only, 150 pt wide and optically centred (its visual weight, not its box, sits just above the screen's middle) — no "norte" wordmark and no
> tagline (step 4 and the words in the final frame are removed). The spinner, when needed, sits under the emblem.
> The splash lasts **2 s**; the outline draw is slower and thorough (draw spring 55/13, ~0.9 s per piece, 200 ms
> stagger) and each piece fills only once its outline has fully closed.
> Each outline now draws in both directions from the point opposite the corner where the pieces meet, closing in that
> corner. Each outline is clipped to its own piece (only the inner half of the stroke shows, drawn at 2× width), so
> outlines never overlap where the tips run close. The per-piece pop is removed: pieces are drawn at their final
> positions, so nothing shifts or snaps after the outlines meet. Into sign-in (the developer asked for the exit to
> integrate with it and to minimise fading), the emblem flies into the header logo (`uiMotion.splash.flight`, 620 ms
> ease-in-out), the blue is dropped at once over the same-blue hero, the sheet slides up from off-screen with a
> no-overshoot spring, and "norte" slides out beside the logo. `AuthShell` holds its entrance while the splash covers it
> and registers its header logo as the target (`src/lib/splash-handoff.ts`). Other screens keep the zoom-through. Hand-off: the splash is a layer over the app (the first route loads underneath). The finished emblem drifts to
> 1.03 and the exit zooms through to 1.2 while fading (450 ms). The exit starts at the drift's speed, so the motion never pauses.

Date: 2026-12-09 · Dev: Torresypther · Branch: `xyp-frontend` · Size: small change

## Intent
Norte's opening moment should carry its identity: a delivery app built on community, connection and
convenience. The line is **"Norte is always with you."** The splash should feel quick and
confident and must never hold people up.

## What the user sees
1. The phone's native splash is plain **Electric Blue** with no logo, so the animation draws onto an empty screen.
2. The app takes over on the same blue. The white winged-F mark **draws its outline** one piece at a time
   (top wing → middle wing → base, staggered 130 ms). Each stroke is driven by a **spring**, not an even ease: it
   launches fast and lands softly, and the line thickens while it moves fast and thins as it settles.
3. As each piece closes it **fills white with a small spring pop** (scale 0.9 → 1). The whole mark springs from
   0.9 → 1 at the same time.
4. **"norte"** with the coral dot fades up, then **"Norte is always with you"**. The wordmark appears at about 1.1–1.3 s.
5. The final frame holds until sign-in and the profile are ready, then fades to the next screen (the stack's existing fade).

Spring settings, as approved in the preview (`gentle`, mass 1):
- outline draw: stiffness 120, damping 17
- piece pop: stiffness 260, damping 16 (from scale 0.9)
- whole mark: stiffness 140, damping 15 (from scale 0.9)
- fill starts at ~42% of the draw spring's settle time, and the stroke fades to 0 width after the fill
- stroke width 13 at rest, up to +14 at peak speed (viewBox units, 1472-wide mark)

## Approaches
- **1. React Native `Animated` + `react-native-svg` (chosen).** `Animated.spring` takes stiffness and damping directly,
  so the preview values carry over. It matches how the kit already animates (`kit/motion.tsx`, AppHeader, Card) and
  adds no new dependency. Risk: SVG props animate on the JS thread, so it could stutter on a low-end Android while
  start-up is busy. That gets checked on a device.
- 2. Reanimated (UI thread, smoothest). It means a new dependency and a babel change for both devs, and it animates
  differently from the rest of the kit. Fallback only if approach 1 stutters.
- Ruled out: Lottie (needs After Effects; its springs wouldn't match), video/Remotion (blurry at some sizes,
  heavy, can't wait for auth).

## Goals / non-goals / anti-goals
- Goals: one consistent opening for both flavors (customer and rider), with the gentle spring.
- Non-goals: onboarding, marketing copy beyond the tagline, sound, a store-listing video.
- Anti-goals: anything that delays a ready app. The splash never adds wait beyond its own ~1.4 s, it never
  loops, and it never replays mid-session.

## Behaviour rules
- Plays **once per cold start** (`app/index.tsx` entry). Later waits (e.g. `(rider)/gate.tsx`) show the
  **static final frame** (`LaunchLoading`), never the animation again.
- If auth is ready before the animation ends, the app waits for the animation to finish. Otherwise it holds the
  final frame. *Builder's call:* if the hold passes ~2.5 s, a small coral spinner fades in under the tagline, as
  `LaunchLoading` does today.
- **Reduce motion** (OS setting; read through `kit/motion.tsx`): show the final frame immediately, no drawing.
- Native splash: `expo-splash-screen` config in `app.config.ts`, background `#3760F8` (brandColors.electricBlue),
  no image, or a transparent one if the plugin requires an image. Kept up until the fonts are loaded and the first
  animated frame is mounted (`preventAutoHideAsync` / `hideAsync`).
- Status bar light on blue.

## Where it lives
- `apps/mobile/src/components/splash/` (or kit), as `SplashAnimation`, built from `logoMark` / `logoVariants.onBlue`
  in `@norte/shared`. Spring constants live in one exported object, not inline.
- Durations and springs belong with the motion tokens: if `uiMotion` (packages/shared design-tokens) has springs,
  add a `splash` entry there, with a test per ADR-012.
- `LaunchLoading` becomes the static final frame (blue background, mark + wordmark + tagline) so the hand-off is seamless.

## Left to the builder
- The exact Expo SDK 58 splash plugin syntax (check the current docs).
- Whether the stroke "swell" needs a per-frame listener or an interpolation of the spring value.
- Device check on Android (low-end if possible) and iOS. Expo Go can't show the native splash; that needs a dev build.
