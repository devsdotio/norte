---
date: 2026-12-16
dev: Torresypther
agent: claude-code
branch: xyp-frontend
features: [F5.2, F6.5, F4]
---

# Staging merge (F5.2 rider release, F6.5 budget approval) into xyp-frontend

## Goal
Pull `origin/staging` (up to PR 61, `7cbac84`) into `xyp-frontend`.

## Done
- Merge commit `34a9fa1` on `xyp-frontend`, no conflicts, pushed to `origin/xyp-frontend`.
- Brought in from staging (Rendyll's pilot-safety PRs):
  - PR 57: admin KYC queue names its link to `profiles`.
  - PR 58/59 F5.2: riders can give a job back before buying; riders with a location older than 10 min are not offered. Migration `20251217090000_rider_release_and_freshness.sql` (on hosted).
  - PR 60/61 F6.5: the customer approves a receipt above 110% of the budget. Migration `20251218090000_goods_budget_requests.sql` (on hosted) and `send-push` v4.
  - New SQL tests (`rider_release`, `rider_freshness`, `goods_budget`) and e2e flows (`scripts/e2e/flows/rider-release.mjs`, `over-budget.mjs`).

## Decisions
- None.

## Not done / loose ends
- `apps/mobile/app.config.ts` and `google-services.json` (own EAS/Firebase project) stay uncommitted on purpose. Later the same day they were hidden locally with `git update-index --skip-worktree` (this machine only; undo with `--no-skip-worktree`). A pull that changes either file upstream will stop on them.
- `apps/web-admin/tsconfig.tsbuildinfo` was tracked by mistake (already matched by `*.tsbuildinfo`): untracked in `00a5da5`, pushed.
- Our F9.5 suki / F7.3 ratings screens not checked in the app next to the new budget-approval and give-back flows.
- `docs/PHASE1_STATUS.md` infra line still says 44 migrations (repo has 49, head `20251218090000`); `AGENTS.md` is current.

## Verification
- `pnpm typecheck`: 3/3 packages pass.
- `pnpm test`: shared 599, web-admin 28, mobile 326 (953) all pass.
- SQL tests not run here.

## For Rendyll
- `apps/web-admin/tsconfig.tsbuildinfo` is no longer tracked (`00a5da5`); your local copy stays, git just stops showing it.
- `xyp-frontend` now has your PRs 57–61 on top of F7.3 ratings and F9.5 suki. No new migrations from our side.
