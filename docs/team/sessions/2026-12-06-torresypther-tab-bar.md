---
date: 2026-12-06
dev: Torresypther
agent: claude-code
branch: xyp-frontend
features: []
---

# Tab bar: only the active tab is labelled

## Goal
Commit the bottom tab bar redesign and the preview launch config; get them toward staging.

## Done
- `ede529b` on `xyp-frontend` (not pushed): `apps/mobile/src/components/kit/FloatingTabBar.tsx`. Inactive tabs show only an outline icon (`color.textMuted`), dropped half a label line so it sits centred. The active tab shows its filled icon and a bold label in `color.blue`, fading/sliding in. The label keeps its space so the bar height never changes, and is hidden from screen readers (the tab's own accessibility label is read).
- `.claude/launch.json` (same commit): preview servers `mobile-web-customer` (8083), `mobile-web-rider` (8084), `web-admin` (3001).

## Decisions
- Label colour is Electric Blue on white (~4.9:1), bold, which clears contrast at 11pt.

## Not done / loose ends
- Not pushed and not on staging. `xyp-frontend` is 52 commits ahead of `origin/xyp-frontend`; waiting on the developer: PR into `staging` (the usual route) or a direct push.
- Not checked in the app on a phone.
- `pnpm typecheck` fails on code this session didn't touch: mobile typed routes reject `/(auth)/name` and `/privacy` (`app/index.tsx:62`, `app/(customer)/(tabs)/account.tsx:25`, `app/(auth)/name.tsx:195`, `app/(auth)/verify.tsx:89`). The typed-routes file is probably stale (regenerate with an `expo start`). web-admin cannot find `recharts` (run `pnpm install`).

## Verification
- `pnpm --filter @norte/shared test`: 18 files, 225 tests pass.
- `pnpm test` for mobile and web-admin did not start: vitest loads a stray `C:\Users\CLIET\vite.config.ts` in the home folder (needs `@tailwindcss/vite`). Machine issue, not the repo; moving or deleting that file should fix it.
- `pnpm typecheck`: fails, see above.

## For Rendyll
- Nothing to act on. Tab bar look changes in both flavors once this lands on staging.
