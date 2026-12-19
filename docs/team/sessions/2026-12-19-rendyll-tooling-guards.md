---
date: 2026-12-19
dev: Rendyll
agent: claude-code
branch: chore/tooling-guards
features: []
---

# Tooling guards (from the codebase audit)

## Goal
Three tooling gaps from the audit: the admin's server Supabase client (which can create a service-role client) had no guard against a client-side import; nothing built the admin or the app before merge (CI is by hand only, ADR-047); check-tests only compared test titles, so a weakened test with the same name passed.

## Done
- `apps/web-admin/src/lib/supabase/server.ts` imports `server-only` (new dependency `server-only@0.0.1`). Checked: a temporary client component importing it fails `next build` with Next's server-only error; removed after.
- `pnpm build:check` (root): admin `next build` + `pnpm --filter @norte/mobile bundle:check` (`expo export --platform android --output-dir .expo/bundle-check`, ~70 s). `pnpm verify` runs it last.
- `scripts/check-tests.mjs`: `testCases` / `changedCases` count each Vitest / node:test test's assertions inside its own callback. A test with the same title and fewer assertions fails unless logged; other edited tests print a warning. Checked by deleting one `expect` from a real test (fails, 3 → 2) and restoring it. 2 new tests in `check-tests.test.mjs`; none changed.
- Docs: TESTING.md, AGENTS.md, ADR-047 note, WORKBOARD.

## Not done / loose ends
- The assertion count can't see an assertion loosened in place (a weaker matcher, a changed expected value); that still only shows as a warning.
- The lockfile re-resolved one unrelated eslint-plugin-import entry on `pnpm add`; I restored it so the diff only adds `server-only` (`pnpm install --frozen-lockfile` passes).
- `build:check` adds about 3 minutes to `pnpm verify`. Run `pnpm verify` before PRs as before.

## Verification
- `pnpm verify` (now including `build:check`): see PR.

## For <other dev>
- Run `pnpm install` after pulling (new `server-only` dependency in the admin).
