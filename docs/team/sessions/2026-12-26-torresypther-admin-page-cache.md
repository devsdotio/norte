---
date: 2026-12-26
dev: torresypther
agent: claude-code
branch: xyp/admin-ui-ux-audit
features: []
---

# Admin page cache and motion

## Goal
Build the page cache planned in `2026-12-26-torresypther-admin-page-cache-plan.md`, hide the sidebar scrollbar and ease the page switch.

## Done
All paths are under `apps/web-admin/`.
- `next.config.ts`: `staleTimes.dynamic: 300`. A page visited in the last 5 minutes opens from the browser's memory, with no request.
- `src/components/admin/navigation-pending.tsx`: the skeleton shows only after 150 ms; clicking the current sidebar page reads it again; links inside a page and `method="get"` search forms go through the same navigation, so they no longer reload the whole page and drop the kept pages.
- Nine `src/app/(admin)/**/loading.tsx` files removed. See the bug below. Their skeletons stay in `route-skeletons.tsx`.
- `src/components/admin/sidebar.tsx`: one blue highlight slides between links (320 ms, ease in-out); scrollbar hidden, still scrolls.
- `src/app/(admin)/template.tsx` and `page-in` in `tailwind.config.ts`: each page fades and rises 10 px as it arrives. The reduced-motion setting turns movement off.
- `e2e/admin.spec.ts`: new test for the cache.

## Bug found (already on `staging`)
Changing only the search on a page through a link (Riders Previous / Next and Clear) could hang for good in a production build: 7 of 16 tries. With a `loading.tsx`, Next 15.5.29 reuses its prefetched loading state for the new search (`handleAliasedPrefetchEntry`) and the data is never applied. Without those files: 0 of 16. **Don't add `loading.tsx` back to the admin.**

## Decisions
- 5 minutes, as the plan recommended. Data on a return visit can be that old; saving anything, signing out, reloading the browser tab or clicking the current page in the sidebar clears it.
- The cache lives in the browser tab's memory only. Nothing is cached on the server.

## Not done / loose ends
- The e2e test was not run (no Docker). The same steps passed by script against a production build with sample data.
- Another admin's change doesn't clear this admin's kept pages.
- React error #418 with 8 pages loading at once is rarer (1 of 32 loads, `staging` 9 of 64) but not gone.

- Committed as `cbf20a5` and pushed on 2026-12-26.
- Admin finance page: built the same day, see `2026-12-26-torresypther-admin-finance.md`.

## Verification
- `pnpm typecheck`, lint (0 errors, the 2 known warnings), 129 admin unit tests and the production build pass.

## For Rendyll
- The nine `loading.tsx` files are gone on purpose (bug above).
