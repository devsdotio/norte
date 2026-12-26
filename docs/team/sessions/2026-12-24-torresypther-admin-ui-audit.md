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
| Bevels, sheens and shadows on every control | Flat surfaces with one hairline edge: `tailwind.config.ts`, `src/components/ui/*` (ADR-061) |
| One flat list of nav links; sidebar unusable on narrow screens | Groups (Operations, Fleet, Money, Setup) and an icon rail below `lg`: `src/config/navigation.ts`, `src/components/admin/sidebar.tsx` |
| Dead controls: header search, bell, "New errand · Soon" | Removed |
| No way to find a person or errand | Search on Errands and Customers, plus a status filter on Errands: `src/components/ui/search-form.tsx`, `src/lib/admin/list-search.ts` |
| Money waiting for approval sat low on Top-ups | Moved to the top |
| Reasons typed from scratch each time | One-click common reasons for suspend, cancel, top-up reject and KYC photo reject: `prompts` on `src/components/ui/reason-field.tsx` |
| Zones showed raw database errors and developer terms | Plain messages through `friendlyAdminError` |
| Every browser tab had the same title | A title per page |
| `pilot-cta-banner.tsx` repeated a link already on the dashboard | Deleted |

## Decisions
- ADR-061 (proposed): the admin is flat, the mobile app keeps soft 3D.
- A quick reason adds to what is typed and never replaces it.
- Search runs on the rows the page already loads. The Errands page says so.

## Not done / loose ends
- Playwright e2e not run (no Docker). The labels its tests look for were checked by hand and are still there.
- KYC photos were not seen loaded: the preview backend has no photo storage.
- Forms were opened but not saved against a real database.

## Verification
- After these checks only a comment in `src/app/globals.css` changed (it still described the 3D look).
- Every step of `pnpm verify` passed, run in parallel: typecheck, lint (0 errors, 2 warnings, the allowed maximum), 1,260 unit tests (admin 100, shared 700, mobile 460), Edge Function tests, `check:tests`, fare cases, admin build and mobile bundle.
- Every admin page opened in Chrome with sample data: no sideways page scroll, no shadows, bevels or blur. The caption strip on KYC photos keeps its dark gradient so the text stays readable.

## Merge with staging (2026-12-26)
- Riders: kept Rendyll's search and pages from #120, restyled flat; this branch's own Riders search is gone.
- Errands: kept the #120 list (every open errand, then the latest 50 closed); this branch's search and status filter run on it.
- Promos: moved under Money in the sidebar, fields made flat, the `shadow-well` alias removed. The page itself was not audited.
- The flat-look ADR was renumbered from 054 to 059; `staging` had used 054-058.

- Checks on the merged code: typecheck, lint, 1,382 unit tests (admin 129, shared 734, mobile 519), function tests, `check:tests`, fare cases, admin build and mobile bundle all pass. Pages opened from the production build with sample data; Promos had no voucher data to show.
- **Already on `staging`, not fixed:** the production admin build sometimes logs React hydration error #418 when many pages load at once (8 tabs: 9 of 64 loads on `staging`, 14 of 64 here; none with 4 tabs or fewer). The pages still showed their content. Cause not found.

## For Rendyll
- Please confirm ADR-061.
- The finance plan on `xyp/admin-finance` also claims F7.7, which is now photo retention on `staging`. It needs a new ID before it is built.
