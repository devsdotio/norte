---
date: 2026-12-19
dev: Rendyll
agent: claude-code
branch: fix/rider-offline-sign-out
features: [F1.13]
---

# Sign out without signal

## Goal
From the codebase audit: a rider couldn't sign out without signal.

## Done
- `apps/mobile/app/(rider)/(tabs)/rider-account.tsx`: Sign out no longer runs its own go-offline step first. That step failed without signal and showed "Could not go offline", and sign-out stopped there. Its `leaveError` notice goes too.
- `apps/mobile/src/features/rider/rider-work.tsx`: `goOfflineToLeave` (only used by that step) and the `"signout"` busy state are removed.
- `apps/mobile/src/lib/sign-out.ts`: `signOutSteps` takes the scope. A `global` sign-out that fails with a network error falls back to `local`. A network error from a `local` sign-out counts as done, because supabase-js removes the session before sending that request (read in `@supabase/auth-js` 2.119.2 `_signOut`; `global` keeps the session when the request fails).
- `apps/mobile/src/lib/auth-context.tsx`: passes `signOut(scope)` and `isAuthRetryableFetchError`. The app lock is now also cleared after an offline sign-out, since the phone is signed out.

## Decisions
- No server change. Going offline is still tried once, bounded at about 4 s, before sign-out. A rider left online is offered no jobs after 10 minutes without a location and is switched offline after 30 by `expire_stale_jobs` (#64). ADR-043's sign-out bullet records this.
- Offline, other devices stay signed in and this session's refresh token isn't revoked on the server until it expires. That is the cost of signing out without signal.

## Not done / loose ends
- Not tried on a phone. The prototype skips the real sign-out, so this couldn't be shown in the browser.

## Verification
- `sign-out.test.ts`: 11 pass, 4 new. Mobile tsc clean; no new lint warnings. `pnpm verify` (see PR).

## For <other dev>
- App only, no migration: riders and customers get it with the next build.
