---
date: 2026-12-26
dev: torresypther
agent: claude-code
branch: xyp/flat-mobile
features: [UI]
---

# Flat look on the customer and rider screens

## Goal
Give every customer and rider screen the flat look the rider credit screen got.

## Done
- Kit and feature screens: bevels, sheens, shadows and press tilt removed. White surfaces use the new `edge` token in `apps/mobile/src/components/kit/theme.ts`, or their own border.
- `<Flat>` / `useFlat()` (`flat.tsx`) deleted: flat is now how the kit draws. `usePressDepth` only sinks; it no longer needs `onLayout`.
- Text boxes, the date field and the chat box have a darker edge. The light `OtpField` (rider handoff code) is flat.
- Icon tiles now show their soft coral fill; the old sheen was opaque and hid it.

## Decisions
- ADR-065 (proposed): mobile is flat; only sign-in keeps `depth` and `sheen`.

## Not done / loose ends
- Pushed 2026-12-26; PR to `staging` not opened yet, and it comes after the one for `xyp/rider-credit-flat`.
- Not tried on a phone, and not against hosted Supabase.
- Sign-in screens still have the soft look.
- The branch also holds two commits from another session: `72fdc2a` (admin finance redesign and chart) and `6f7ff03` (Pabili / Padeliver labels become Shop / Delivery in the app). Not part of the flat look and not reviewed here. Open: split them into their own branches, or keep one PR and widen its description.
- Admin sidebar (`apps/web-admin/src/components/admin/sidebar.tsx`): only the menu scrolls; the account row and Sign out stay at the bottom. Zone, delivery base and commission are now a solid blue box with white text. Menu rows flex between 32 and 40 px at full width (44 px on the narrow rail), so the blue box shows without scrolling on windows about 710 px tall or more. The blue highlight glides to the new link and the icon springs right (`uiMotion.easing.glide` / `spring`, new shared tokens); pages fade in on the same curve. **Not committed.** Types and lint clean; measured in a browser on a copy of the layout with placeholder items, not on the signed-in page.
- Dashboard "unique key" console warning: the Open Finance link is now an outline button with the Finance icon, and has a key, in `money-overview-chart.tsx` (false warning, server element passed to a client component). Not committed, warning not rechecked on the signed-in page.
- Other uncommitted admin edits in the folder (dashboard page, finance chart, header, card, skeleton, shell) are someone else's.
- PR titles and descriptions for both branches are written; torresypther opens them.
- Admin dev server error `__webpack_modules__[moduleId] is not a function`: a `next build` ran at 23:40 while `next dev` (port 3001) was using the same `apps/web-admin/.next`. Not a code fault (admin types clean, 197 tests pass). Fix: stop dev, delete `.next`, start dev. Done 2026-12-26, then a second `next build` at 23:58 broke the running dev server again (stylesheet 404); fixed for good 2026-12-27: `next dev` now builds into `.next-dev` (`next.config.ts`, `tsconfig.json`, eslint, `.gitignore`), builds and Vercel still use `.next`. Checked with a full build beside the running dev server. `next-env.d.ts` is now in `.gitignore`; run `git rm --cached apps/web-admin/next-env.d.ts` when committing (typecheck passes without it). Not committed.
- Rider registration stepper splits "Documents" at 360 px in the browser; the stepper's sizes were not changed here.

- **Merged:** #134, #137 and #138 are in `staging` (2026-12-27). #138 stopped at `988ab68`, so `72fdc2a` (finance redesign), `6f7ff03` (Shop / Delivery rename) and two log commits are not in `staging` and need a new PR.
- **`staging` pulled in** (2026-12-27, merge `3206c71`, not pushed). Finance keeps the new design (chart, bars, tiles, month picker); expenses now use staging's add and void dialogs and details sheet.
- The admin work that was uncommitted is now committed on this branch by topic (dev build folder, sticky title bar, sidebar, dashboard, Shop / Delivery labels). Notes above saying "not committed" are out of date. In files both sides changed: the dashboard keeps the section-by-section loading, with staging's table card and badges ported into `dashboard-cards.tsx`; "Settle this errand" keeps staging's shared dialog, so the hand-made one in the other session's edits was dropped; Shop / Delivery wording applied to staging's new tables.
- Backups on this computer only: `stash@{0}` and `refs/backup/before-staging-pull-2`.
- **`staging` has a bug this merge fixes:** `MonitoringSkeleton` in `route-skeletons.tsx` uses `TableSkeleton` without importing it (typecheck fails, `/monitoring` loading view breaks).

## Verification
- Mobile typecheck, tests, lint and Android bundle.
- Browser at 360 px with the prototype backend: customer tabs, home, store, order form, vouchers, suki, rider picking; rider tabs, going online, accepting a job, credit, registration; sign-in unchanged. Chat threads, handoff code and dialogs not looked at.

- After the pull: admin types, lint, 197 tests and production build; shared 738 tests; mobile types and 522 tests; `pnpm check:tests`. Signed-in admin pages not looked at.

## For Rendyll
- `staging` alone fails the admin typecheck until this branch's PR (or a one-line import fix) lands, see the `TableSkeleton` note above.
- Confirm ADR-065 (with ADR-064). Next free number is 066.
- No migration, env var or RPC change.
