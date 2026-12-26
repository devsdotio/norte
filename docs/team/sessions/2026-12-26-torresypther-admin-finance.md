---
date: 2026-12-26
dev: Torresypther
agent: claude-code
branch: xyp/admin-finance
features: [F7.8]
---

# Admin finance page

## Goal
Build the Finance page planned on 2026-12-24: income, expenses, net and growth per month. It was F7.7 in the plan; that ID went to photo retention.

## Done
- Merged `xyp/admin-ui-ux-audit` in, so the page uses the flat layout. **Its PR comes after the audit PR.**
- Migration `20260109090000_admin_finance.sql`: `business_expenses`, `admin_add_expense`, `admin_void_expense`, `admin_finance_months`, four indexes. Tests in `admin_finance.test.sql`, plus rows in both permission files.
- `packages/shared/src/domain/finance.ts`: categories, `financeTotals`, `percentChange`.
- Web-admin `/finance` (sidebar → Money): month picker, tiles, six-month chart, where the money went, growth, add and void expenses, CSV (`/api/finance-export`).
- Moved `useAction`, `Feedback` and the field classes from `promo-forms.tsx` to `components/ui/action-form.tsx`; both pages use them.
- Docs: ADR-060, `PAYMENTS.md` → Monthly finance (and its stale "commission not built" line), DATABASE, FEATURES, PHASE1_STATUS, AGENTS.

## Decisions
- A past month opens with a blank expense date, so nothing lands in the wrong month unnoticed.
- The month picker offers the last 24 months.

## Not done / loose ends
- **The migration is not on hosted.** Until it is, the page says this part isn't switched on.
- The new Playwright test is written but not run (no Docker). A script did the same steps in Chrome instead.
- A Xendit payment never settled in Norte but with a fee isn't counted (rare; reconciliation reports it).
- Promos: with vouchers listed, a narrow window probably scrolls sideways (its grid lacks `grid-cols-1`). Not touched.

## Verification
- `pnpm typecheck`, `pnpm lint` (0 errors), `pnpm test` (1,404: admin 147, shared 738, mobile 519), `check:tests`, `test:functions`, production admin build: passed.
- SQL: all 79 migrations and `admin_finance` (35), `permission_matrix` (11), `permission_actors` (328) passed on an in-process Postgres (PGlite + pgTAP) with stand-ins for Supabase's own schemas. Not run on hosted or the local stack.
- `rls-reviewer` on the migration: nothing blocking; added its `lock_timeout`.
- Browser: double click adds one expense, void puts the total back, CSV downloads and is refused when signed out, empty and negative months, 1024 px and phone widths.

## For Rendyll
- Please confirm ADR-060, then run `pnpm test:db:hosted` and `npx supabase db push --linked` for `20260109090000`. It adds indexes to `errand_settlements` and `rider_credit_ledger` and gives up after 5 s if they are locked.
