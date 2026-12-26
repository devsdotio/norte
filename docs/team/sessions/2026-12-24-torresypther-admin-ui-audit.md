---
date: 2026-12-24
dev: torresypther
agent: claude-code
branch: xyp/admin-ui-ux-audit
features: []
---

# Admin UI/UX audit: flat look, clearer layout

## Goal
Audit every web-admin page except Promos (it is still on `xyp/customer-vouchers`), remove the 3D look, and improve layout, icons, placeholders and reason prompts.

## Done
All paths are under `apps/web-admin/`. No migration, RPC or shared-package change.

| Found | Fixed |
|---|---|
| Bevels, sheens and shadows on every control | Flat surfaces with one hairline edge: `tailwind.config.ts`, `src/components/ui/*` (ADR-054) |
| One flat list of nav links; sidebar unusable on narrow screens | Groups (Operations, Fleet, Money, Setup) and an icon rail below `lg`: `src/config/navigation.ts`, `src/components/admin/sidebar.tsx` |
| Dead controls: header search, bell, "New errand · Soon" | Removed |
| No way to find a person or errand | Search on Errands, Customers and Riders, plus a status filter on Errands: `src/components/ui/search-form.tsx`, `src/lib/admin/list-search.ts` |
| Money waiting for approval sat low on Top-ups | Moved to the top |
| Reasons typed from scratch each time | One-click common reasons for suspend, cancel, top-up reject and KYC photo reject: `prompts` on `src/components/ui/reason-field.tsx` |
| Zones showed raw database errors and developer terms | Plain messages through `friendlyAdminError` |
| Every browser tab had the same title | A title per page |
| `pilot-cta-banner.tsx` repeated a link already on the dashboard | Deleted |

## Decisions
- ADR-054 (proposed): the admin is flat, the mobile app keeps soft 3D.
- A quick reason adds to what is typed and never replaces it.
- Search runs on the rows the page already loads. On Errands that is the latest 50, and the page says so.

## Not done / loose ends
- Playwright e2e not run (no Docker). The labels its tests look for were checked by hand and are still there.
- KYC photos were not seen loaded: the preview backend has no photo storage.
- Forms were opened but not saved against a real database.

## Verification
- After these checks only a comment in `src/app/globals.css` changed (it still described the 3D look).
- Every step of `pnpm verify` passed, run in parallel: typecheck, lint (0 errors, 2 warnings, the allowed maximum), 1,260 unit tests (admin 100, shared 700, mobile 460), Edge Function tests, `check:tests`, fare cases, admin build and mobile bundle.
- Every admin page opened in Chrome with sample data: no sideways page scroll, no shadows, bevels or blur. The caption strip on KYC photos keeps its dark gradient so the text stays readable.

## For Rendyll
- Please confirm ADR-054.
- When Promos merges: give its item in `navigation.ts` a `group` (for example "Money"), and replace `shadow-well` with `shadow-rim`, then drop the `well` alias from `tailwind.config.ts`. Any `bg-sheen-*`, `shadow-card` or `shadow-button-*` class there no longer does anything.
