---
date: 2026-12-26
dev: torresypther
agent: claude-code
branch: xyp/admin-dialogs-sheets
features: [F7.4]
---

# Admin pages: dialogs, detail sheets, modern tables

## Goal
Audit every admin page and make it easier to use: dialogs for updates, confirmations and reviews, sheets for details, modern tables, and icons and pills that point to what matters.

## Done
All under `apps/web-admin/src`; no migration, RPC or server action changed.
- Shared pieces in `components/ui`: `modal.tsx` (`Modal`, `FormDialog`, `DetailsSheet`, `DetailsButton`), `details.tsx` (`KeyFacts`, `Details`, `SheetSection`, `Timeline`, `Avatar`, `Person`), `tabs.tsx`, `table.tsx` (`TableCard`, `TableFrame`), `list-card.tsx`, `toast.tsx`, `icons.ts`, `field.ts`. `Badge` shows an icon in place of the dot. `action-form.tsx` deleted.
- Tabs on Errands (6), Top-ups (4) and Promos (4).
- KYC queue is a table; the photos, details and decisions are in a wide sheet. The approved count now counts required photos only.
- Settings shows the current values; each group is edited in a dialog.
- Finance, Zones, Customers, Riders and Dashboard use the same tables, sheets and dialogs.
- `DECISIONS.md` and `PHASE1_STATUS.md` now name the Errands tabs (Handoffs, To settle).
- `e2e/admin.spec.ts` follows the new screens (5 tests, logged in `TEST_CHANGES.md`).

## Decisions
- ADR-062 (proposed).
- Dialog and sheet icons are passed as elements (`icon={<Ban />}`): a server component can't pass the icon component itself to a client one.

## Not done / loose ends
- Committed as `f8dd9ac` and pushed; no PR opened yet (base `staging`).
- The e2e suite was not run against a local Supabase stack (no Docker here).
- Older problem, not from this branch: under heavy load about 15% of page loads log React error #418 (server and browser HTML differ) and React redraws the page. The code before this branch does the same (9 of 60 loads against 10 of 64).
- `pnpm check:tests` against `origin/main` lists `friendly-error.test.ts` (12 → 10 assertions) and `friendly-errors.test.ts`, both from earlier commits. Against this branch's start it passes.

## Verification
- `tsc --noEmit` (web-admin) clean; lint 0 errors, 1 old warning; web-admin tests 148/148; production build passes. Mobile and shared tests not run (nothing changed there).
- Scripted browser flows for all pages against a stand-in backend: open and close, focus, refused save, double click, tabs in the URL, 390 px width.
- The 7 admin e2e tests pass against that same stand-in backend, with its data adapted to them.

## For Rendyll
- Please confirm ADR-062.
- Merge order: `xyp/admin-ui-ux-audit`, then `xyp/admin-finance`, then this branch.
- "Handoff review" on the Errands page is now the **Handoffs** tab; cases to settle are under **To settle** (`/errands?tab=to-settle`).
- New admin forms: use `FormDialog`; new row details: `DetailsSheet` with `KeyFacts` first.
- Finance (#132) was renumbered so it no longer clashes with Monitoring (#133): **F7.9, ADR-063, `20260110090000`** (`47b1c6f` on `xyp/admin-finance`, merged here). Push #133's migration to hosted before it. #132 and #133 still conflict as text in the docs, `navigation.ts` and `route-skeletons.tsx`; whichever merges second resolves those.
