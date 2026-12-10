---
date: 2026-12-06
dev: Torresypther
agent: claude-code
branch: xyp-frontend
features: [F1.2, F2.4]
---

# Merge staging (customer trust) into xyp-frontend

## Goal
Bring Rendyll's customer trust work (PRs 32–33) into `xyp-frontend`, and set up local session automation.

## Done
- Merged `origin/staging` (`fdfd70d`) into `xyp-frontend` as `4cc218b`. Brings F1.2 customer name + privacy consent, ₱300 starter cap with "I'll pay the store myself", rider track record, admin Customers page, migrations `20251206090000`–`20251206120000` (already on hosted).
- One conflict, `apps/mobile/src/features/customer/CustomerHomeView.tsx`: kept both sides. Our `showForm` (hide the order form while an errand is active, from `8e22065`) and staging's "Paying for the items" section + door-total math. The new payment section is also gated by `showForm`.
- Local only (git-ignored, this machine): `.claude/settings.local.json` now enables the `obsidian` MCP by default and adds hooks in `.claude/hooks/local/`: `vault-refresh.mjs` (graphify update + `export obsidian` into `docs/graph`, at session start and at most every 15 min on Stop, in the background) and `handoff-check.mjs` (on Stop, asks for a handoff when work is newer than the newest session log).

## Decisions
- Conflict resolution: payment choice is part of the order form, so it hides with the form while an errand is active.

## Not done / loose ends
- Not pushed. `apps/mobile/src/components/kit/FloatingTabBar.tsx` still has an uncommitted change from before this session; `.claude/launch.json` untracked.
- Merged Request/Home screen not looked at in the app.
- `pnpm typecheck` fails in mobile only on Expo typed routes (`/(auth)/name`, `/privacy` not yet in the generated route types). Should clear after the next `expo start` regenerates `.expo/types`.

## Verification
- `pnpm typecheck`: fails, 4 errors, all stale Expo route types (above); none in `CustomerHomeView.tsx`.
- `pnpm --filter @norte/shared test`: 18 files, 225 tests pass.
- `pnpm test` for mobile and web-admin did not run: vitest loads a stray `C:\Users\CLIET\vite.config.ts` (outside the repo, needs `@tailwindcss/vite`). Local machine issue; move or delete that file, or add a `vitest.config.ts` to each app.

## For Rendyll
- Nothing to act on. `xyp-frontend` now contains staging up to PR 33.
