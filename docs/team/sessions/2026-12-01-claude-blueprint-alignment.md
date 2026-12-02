---
date: 2026-12-01
dev: (repo owner) with Claude
agent: claude (cowork)
branch: feat/rendyll-phase2 (working tree, uncommitted)
features: [F1.7, F7.4]
---

# Concept blueprint alignment + AI workflow setup

## Goal
Cross-check the concept PDF ("Norte — Project Concept & Architecture Blueprint") against the repo,
settle the differences, and set up a shared AI-assisted workflow for the two developers.

## Done
- `docs/BLUEPRINT_ALIGNMENT.md` — every PDF↔repo difference with a status; decision log. No OPEN rows remain.
- ADR-019 (pasabuy + Pabili/Padeliver kept; marketplace → F8.1–F8.6 Phase 2), ADR-020 (blueprint brand), ADR-021 (F1.7 extra clearances) in `docs/DECISIONS.md`.
- `docs/FEATURES.md`: new F1.7 row and section 1.8 (F8.x). `PHASE1_STATUS.md`, `PHASE1_LOCKED.md`, `COMPLIANCE.md`, `PRODUCT.md` updated to match.
- Brand applied: `packages/shared/src/brand/tokens.ts` rewritten (`brandColors` electricBlue/voltLime/midnightInk/lavenderMist, `onBrandColor`, `serviceColors`, `feedbackColors`, `brandTypography`) + new `tokens.test.ts`.
  Mobile: old token names renamed in 9 files; primary button is now Volt Lime with Midnight Ink label (`src/components/ui.tsx`); Android adaptive icon bg `#17161C`.
  Web-admin: Tailwind `brand.{blue,lime,ink,lavender}`, `service.*`, new `danger`; classes renamed across 14 files; error/badge uses of `service-pabili` moved to `danger`; Figtree via `next/font`.
- Doc drift fixed: migration count 18→19, mobile README KYC flow (draft → submit), ARCHITECTURE stack table (installed vs target) + real errand state machine, GAP_ANALYSIS marked archived.
- AI workflow: `CLAUDE.md` (imports AGENTS.md + session protocol), `AGENTS.md` ("Read when…" table, three-files table), `docs/team/` (README, WORKBOARD, session template), `docs/AI_WORKFLOW.md`, `docs/00-INDEX.md` (Obsidian home), `.gitignore` (local Claude/Obsidian files, `*.tsbuildinfo`), Cursor rule points at the WORKBOARD.
- `setup/claude-code/` holds `.claude/` (settings, SessionStart hook, 5 skills, 2 subagents), `.mcp.json` (Supabase read-only + Context7) and the PR template — the remote session could not write those paths. Install with `node setup/claude-code/install.mjs`.

## Decisions
- Error red is functional, not the Pabili accent (Pabili is now Volt Lime).
- Marketplace features get new IDs (F8.x) rather than reusing F2.x.

## Not done / loose ends
- **`pnpm typecheck` / `pnpm test` were NOT run** — the session had no shell on the dev machine. Run both before committing; the brand rename is mechanical but unverified.
- Mobile still uses the system font; Figtree needs `expo-font` + `@expo-google-fonts/figtree`.
- Mobile screens still hard-code slate grays (`#94A3B8`, `#1E293B`, …) designed for the old navy background.
- `apps/web-admin/tsconfig.tsbuildinfo` is now git-ignored; if it was tracked, `git rm --cached` it.
- CODEOWNERS / CONTRIBUTING handles and the WORKBOARD "Dev B" name still placeholders.

## Verification
- Hook script `session-context.mjs` and `install.mjs` run in a scratch copy; JSON configs parse.
- Grep confirms no remaining old token names or `brand-cobalt/teal/navy` classes in `apps/` or `packages/`.

## For the other dev
- Pull, run `node setup/claude-code/install.mjs`, set `SUPABASE_PROJECT_REF` (dev/staging project), start `claude` and authenticate Supabase via `/mcp`.
- Read ADR-019/020/021 — they change brand tokens (renamed exports in `@norte/shared`) and add F1.7/F8.x IDs.
- Fill in your name in your WORKBOARD block.
