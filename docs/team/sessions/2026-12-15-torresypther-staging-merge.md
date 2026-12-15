---
date: 2026-12-15
dev: Torresypther
agent: claude-code
branch: xyp-frontend
features: [F2.7, F7.4, F9.5]
---

# Staging merge (F2.7 sample stores out) into xyp-frontend

## Goal
Finish the in-progress merge of `staging` (up to PR 54, `1ce6a6a`) into `xyp-frontend`, resolve the conflicts and push.

## Done
- Merge commit `4fb8aab`, pushed to `origin/xyp-frontend` (also pushes the earlier local commits `ceaae65`, `dbe57c7`, `10d1d57`).
- Brought in from staging: F2.7 cleanup (sample stores only in prototype builds; a live build's category opens the request form via `src/features/stores/category-link.ts`), F7.4 store receipts in admin Errands (`apps/web-admin/src/lib/admin/receipt-row.ts`), Maestro flow updates.
- Conflicts resolved by keeping both sides:
  - `apps/mobile/app/(customer)/(tabs)/index.tsx`: staging's version plus the F9.5 "Your suki" row (`SukiStrip`, `fetchMySukis`).
  - `apps/mobile/app/(customer)/request.tsx`: route params accept both `suki` (F9.5) and `category` (F2.7).

## Decisions
- None beyond keeping both sides.

## Not done / loose ends
- `apps/mobile/app.config.ts` and `google-services.json` (own EAS/Firebase project) stay uncommitted on purpose; `apps/web-admin/tsconfig.tsbuildinfo` is a build artifact, also uncommitted.
- Home with both the suki row and category links not checked in the app.

## Verification
- `pnpm typecheck`: 3/3 packages pass.
- `pnpm test`: shared 587, web-admin 26, mobile 315 (928) all pass.

## For Rendyll
- `xyp-frontend` now carries F7.3 ratings, F9.5 suki and the chat motion polish on your F5.5 files, merged with your PR 54. No new migrations in this merge.
