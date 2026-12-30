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
2. **`pnpm typecheck`** and **`pnpm test`** pass locally (`pnpm verify` before a PR); GitHub Actions run by hand only (ADR-047).
3. Domain/payment/float changes include updates to **`@norte/shared`** tests and, if needed, `PHASE1_LOCKED.md`.
4. Architecture/product rule changes update `docs/DECISIONS.md`.
5. Supabase migrations follow **`docs/DATABASE.md`**; scale-sensitive features consult **`docs/SCALABILITY.md`**.

See **`docs/TESTING.md`** for the full testing policy.

## Git workflow

1. Fetch and branch from `origin/staging`, not `main` (ADR-052): `feat/F2.3-rider-confirm`.
2. Claim the feature ID on `docs/team/WORKBOARD.md`.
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

## Commit messages

`type(scope): what changed`

```
feat(F6.3): online top-ups through PayMongo
fix(mobile): keep Back in view on the store page
docs(team): handoff app status 2026-12-30
```

- **Type:** `feat` (new or changed behaviour), `fix` (something was wrong), `docs`, `test`, `perf` (faster, same
  behaviour), `refactor` (same behaviour), `chore` (tooling, dependencies).
- **Scope:** the feature ID when there is one (`F6.3`), else the area: `mobile`, `admin`, `shared`, `db`, `team`
  (WORKBOARD and session logs) or a short topic (`app-status`). Leave it out when the change spans several areas.
- **Summary:** say what is different now, not which files you touched. Start with a verb or the thing that changed,
  small first letter, no full stop, about 72 characters at most.
- **Body:** only when the summary can't carry it: why, and anything the next person must do (a migration to push, a
  function to deploy). Name the ADR or migration file.
- One purpose per commit. Docs that belong to a change go in the same commit.

## Pull requests

- **Title:** same form as a commit message. It covers the whole PR and becomes the line people read in the history.
- **Base:** `staging`. Only a `staging` → `main` release PR goes to `main`; title it `Release YYYY-MM-DD: <main changes>`.
- **Description:** fill in the template (`.github/pull_request_template.md`). With `gh pr create --body`, copy its
  headings, since the template is not added for you.
  - **What changes:** what a customer, rider or admin will notice, one bullet each. Then migrations, Edge Functions and
    env changes, or "App only".
  - **Checked:** what you ran or looked at, with the result.
  - **Not checked:** what still needs a phone, hosted data or the other dev. Never leave it out; write "Nothing" if so.
- If you add commits after opening the PR, update its title and description to match.
