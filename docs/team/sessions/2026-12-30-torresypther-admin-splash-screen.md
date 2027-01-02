# 2026-12-30 · torresypther · admin splash screen

Branch `xyp/admin-splash-screen` from `staging`, PR #189 (merged). Admin only: no migration, no env change.

## Changed
- After a correct sign-in, an Electric Blue splash with the white emblem drawing itself covers the screen while the admin
  loads underneath, then zooms and fades (`apps/web-admin/src/components/splash/`). It lives in the root layout so it
  survives the change from sign-in to the admin. A wrong password never shows it.
- `signInWithEmail` returns `redirectTo` instead of calling `redirect()`, so the form can go there behind the splash.
- The dashboard page has one hidden marker (`data-page-loading`) that lasts until all its reads finish.

## Decisions
- Shows at least 1.3 s (the logo finishes drawing). Once the page is there it waits at most 4 s more for slow cards,
  then their own loading states take over. No page after 8 s: a "Try again" button that reloads.
- Not shown on reload, on a direct visit while signed in, or on sign-out: pages without streaming only arrive when they are
  ready, so a splash there would only add waiting.

## Verification
- Admin: typecheck, lint, 239 tests (4 new, `splash-state.test.ts`), production build.
- Production build in Chrome against a fake Supabase on this machine: wrong password, normal, fast and very slow loads, reduced
  motion, phone width, blocked page (stalled, then Try again), and `?next=/errands`.

## Not done / loose ends
- Not tried with a real admin account on hosted. The nightly e2e sign-in (needs Docker) was not run.
