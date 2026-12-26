---
date: 2026-12-26
dev: Torresypther
agent: claude-code
branch: xyp/admin-finance
features: [F7.9]
---

# Admin finance page

## Goal
Build the Finance page planned on 2026-12-24: income, expenses, net and growth per month. It was F7.7 in the plan; that ID went to photo retention.

## Done
- Merged `xyp/admin-ui-ux-audit` in, so the page uses the flat layout. **Its PR comes after the audit PR.**
- Migration `20260110090000_admin_finance.sql`: `business_expenses`, `admin_add_expense`, `admin_void_expense`, `admin_finance_months`, four indexes. Tests in `admin_finance.test.sql`, plus rows in both permission files.
- `packages/shared/src/domain/finance.ts`: categories, `financeTotals`, `percentChange`.
- Web-admin `/finance` (sidebar → Money): month picker, tiles, six-month chart, where the money went, growth, add and void expenses, CSV (`/api/finance-export`).
- Moved `useAction`, `Feedback` and the field classes from `promo-forms.tsx` to `components/ui/action-form.tsx`; both pages use them.
- Docs: ADR-063, `PAYMENTS.md` → Monthly finance (and its stale "commission not built" line), DATABASE, FEATURES, PHASE1_STATUS, AGENTS.
- Dashboard card "Income and expenses" (`components/dashboard/money-overview-chart.tsx`): two lines by month, 3/6/12-month picker, deliveries as quiet bars. Same `admin_finance_months` call, so no new SQL.
- `friendlyAdminError` logs a missing migration as a warning, so it no longer opens the Next.js error box in development.
- Merged `staging` (#129) into both branches and pushed them; the flat admin decision moved from ADR-059 to **ADR-061** because #129 took 059.
- Pushed: `xyp/admin-ui-ux-audit` at `076adc3`, `xyp/admin-finance` with the dashboard card at `225c5f9`. Both merge cleanly into `staging` (`4fd9c00`). No PR opened yet: torresypther opens the audit one first, then finance.

## Decisions
- A past month opens with a blank expense date, so nothing lands in the wrong month unnoticed.
- The month picker offers the last 24 months.

## Not done / loose ends
- **The migration is not on hosted.** Until it is, the page says this part isn't switched on.
- The dashboard card has no Playwright test; it was checked by script in Chrome.
- The new Playwright test is written but not run (no Docker). A script did the same steps in Chrome instead.
- A Xendit payment never settled in Norte but with a fee isn't counted (rare; reconciliation reports it).
- Promos: with vouchers listed, a narrow window probably scrolls sideways (its grid lacks `grid-cols-1`). Not touched.

## Verification
- `pnpm typecheck`, `pnpm lint` (0 errors), `pnpm test` (1,404: admin 147, shared 738, mobile 519), `check:tests`, `test:functions`, production admin build: passed.
- SQL: all 79 migrations and `admin_finance` (35), `permission_matrix` (11), `permission_actors` (328) passed on an in-process Postgres (PGlite + pgTAP) with stand-ins for Supabase's own schemas. Not run on hosted or the local stack.
- `rls-reviewer` on the migration: nothing blocking; added its `lock_timeout`.
- Browser: double click adds one expense, void puts the total back, CSV downloads and is refused when signed out, empty and negative months, 1024 px and phone widths.
- Dashboard card: typecheck, lint, `pnpm test` (1,405: admin 148, shared 738, mobile 519), production build; Chrome at 1440 and 390 px with sample data (three ranges, tooltip, no sideways scroll) and without the migration.
- After the push, `pnpm typecheck` in torresypther's main folder passes for admin and shared but fails for mobile: `@sentry/react-native`, `expo-updates` and `expo-task-manager` (from #126 and #128) are not installed there. It needs `pnpm install`; mobile typecheck passed in the up-to-date worktree on the merged code.

## For Rendyll
- Please confirm ADR-063 (finance) and ADR-061 (flat admin), then run `pnpm test:db:hosted` and `npx supabase db push --linked` for `20260110090000`. It adds indexes to `errand_settlements` and `rider_credit_ledger` and gives up after 5 s if they are locked.
- **Renumbered 2026-12-26** because #133 (Monitoring) already uses F7.8, ADR-060 and `20260109090000`: finance is now F7.9, ADR-063 and `20260110090000`. Commits before this still say F7.8. Push #133's migration to hosted first; an earlier number pushed later needs `--include-all`.
