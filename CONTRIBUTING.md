# Contributing to Norte

## Prerequisites

- Node.js 20+ (`nvm use` / see `.nvmrc`)
- [pnpm](https://pnpm.io/) 9+
- Supabase CLI (when working on DB/migrations)
- EAS CLI (when building mobile)

## AI-assisted development

Follow **`AGENTS.md`**. Locked product numbers live in **`docs/PHASE1_LOCKED.md`**.

Two-developer coordination (claim on `docs/team/WORKBOARD.md`, one session log per session,
`/handoff` before stopping): **`docs/team/README.md`**. Claude Code skills, subagents, MCP and
Obsidian setup: **`docs/AI_WORKFLOW.md`**.

## Definition of Done

1. Feature ID in branch/PR (see `docs/FEATURES.md`).
2. **`pnpm typecheck`** and **`pnpm test`** pass locally; PRs also run **GitHub Actions** (`ci.yml` — see `docs/TESTING.md`).
3. Domain/payment/float changes include updates to **`@norte/shared`** tests and, if needed, `PHASE1_LOCKED.md`.
4. Architecture/product rule changes update `docs/DECISIONS.md`.
5. Supabase migrations follow **`docs/DATABASE.md`**; scale-sensitive features consult **`docs/SCALABILITY.md`**.

See **`docs/TESTING.md`** for the full testing policy.

## Git workflow

1. Pull `main`.
2. Claim the feature ID on `docs/team/WORKBOARD.md`, then branch: `feat/F2.3-rider-confirm`.
3. Keep PRs small and tied to one feature ID when possible.

## Code ownership (update with GitHub handles)

| Area | Primary |
|------|---------|
| `apps/mobile` | TBD |
| `apps/web-admin` | TBD |
| `packages/shared` | **Both** — require mutual review |
| Supabase migrations / RLS | TBD |

## Environment

Copy `.env.example` files per app when added. Never commit secrets.

## Commits

`feat(mobile): F1.1 phone OTP screen`