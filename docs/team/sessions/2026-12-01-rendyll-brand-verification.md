---
date: 2026-12-01
dev: Rendyll
agent: claude-code
branch: feat/rendyll-phase2 (working tree, uncommitted)
features: [F7.4]
---

# Verify and finish the blueprint-alignment working tree

## Goal
Run the checks the previous session could not (`2026-12-01-claude-blueprint-alignment.md`) and finish the brand switch (ADR-020).

## Done
- `apps/mobile/app.config.ts`: fixed a syntax error from the brand edit (the comma after the Android icon color had ended up inside the comment) — mobile typecheck and Expo config loading failed on it.
- Old-palette raw hexes the token-name grep could not find, replaced with tokens:
  - mobile: customer tab bar, customer category chips (active = Volt Lime + Midnight Ink label), rider `jobs.tsx` mint text (→ Lavender Mist); tier card teal fill removed (Volt Lime border marks the selection).
  - web-admin: `status-distribution.tsx` chart uses `feedbackColors` / `brandColors` from `@norte/shared`.
- web-admin `font-display` headings now use 800 / −0.03em as PRODUCT.md specifies (sidebar display name left at 600, it is UI text).
- `apps/web-admin/tsconfig.tsbuildinfo` was tracked: `git rm --cached` (staged; file stays on disk).
- `docs/team/README.md`: CI skips markdown-only **PRs**, not pushes (`ci.yml` `paths-ignore`).

## Decisions
- None beyond ADR-020.

## Not done / loose ends
- `setup/claude-code/install.mjs` was run (approved by Rendyll); `.claude/`, `.mcp.json` and the PR template match the source. Uncommitted. `SUPABASE_PROJECT_REF` is not set on this machine, so the Supabase MCP server will not connect yet.
- The working tree also pins web-admin `react`/`react-dom` to `19.3.0` (with lockfile). No session log explains it; it matches mobile's version, leaving one React in the lockfile.
- WORKBOARD item 10 is still open: Figtree on mobile, slate grays, logo assets.
- CODEOWNERS / CONTRIBUTING handles, Dev B's name.

## Verification
- `pnpm typecheck`: 3/3 packages pass (before the fix: mobile failed, TS1005).
- `pnpm test`: 47 tests, 6 files, all in `@norte/shared`, pass.
- `pnpm install --frozen-lockfile --lockfile-only`: lockfile consistent.
- `expo config`: loads, icon background `#17161C`.
- web-admin `next build`: passes in an isolated copy with dummy env. In the repo it failed at trace collection because a running `next dev` shares `.next` — stop the dev server before building.
- `/login` viewed in a browser: Figtree 800, −0.03em, Electric Blue button. Signed-in admin pages and the mobile screens were **not** viewed.

## For Dev B
- Once this is committed, pull instead of running the installer. Set `SUPABASE_PROJECT_REF` (dev/staging project) and approve the MCP servers.
