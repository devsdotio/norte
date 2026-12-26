---
date: 2026-12-26
dev: torresypther
agent: claude-code
branch: xyp/admin-ui-ux-audit
features: []
---

# Admin page cache: plan only

## Goal
Plan how to stop the admin showing a loading skeleton each time you go back to a page.

## Done
- Plan only, no code changed. **Waiting for torresypther's approval.**
- Cause: Next 15.5.29 reuses visited dynamic pages for 0 seconds by default, and `PendingMain` (`apps/web-admin/src/components/admin/navigation-pending.tsx`) shows the skeleton on every sidebar click.
- Proposed steps:
  1. `experimental.staleTimes.dynamic: 300` in `apps/web-admin/next.config.ts`.
  2. Show the skeleton in `PendingMain` only after about 150 ms.
  3. `next/form` instead of plain GET forms in `components/ui/search-form.tsx` and `components/credit/xendit-filter-form.tsx` (full reloads wipe the browser cache); the top-up filter fields must reset on Clear.
  4. Playwright test that a return visit shows no skeleton, then `pnpm verify`.

## Decisions
- None final. Open: how old admin data may be (5 minutes recommended, 1 minute is the fresher option).
- Not recommended: a server-side cache (still a round trip per click), React Query/SWR (rewrites page loading), `router.refresh()` on each return (it clears the other cached pages).

## Not done / loose ends
- **`origin/staging` is ahead of this branch and changed the same admin pages** (Promos merged, new riders filter, `navigation.ts`, `route-skeletons.tsx`): merge it in before building this, then include the Promos page and the riders filter form. A trial merge conflicts in 6 files (errands, riders and zones pages, `navigation.ts`, `DECISIONS.md`, `WORKBOARD.md`), and ADR-054 is taken on staging by account deletion, so the flat-admin ADR needs a new number (next free: ADR-059).
- Nothing built. The cache behaviour was read from the code and the installed Next source, not tried in the running admin.
- Check on a production build: saving clears cached pages, sign-out clears them, and a top-up another admin already handled is refused.

## Verification
- None run: only markdown changed.

## For Rendyll
- Nothing to act on.
