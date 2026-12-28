---
date: 2026-12-27
dev: torresypther
agent: claude-code
branch: xyp/dashboard-error-cards
features: [F7.9, UI]
---

# Dashboard error cards, Android dev build, admin on Vercel

## Done
- #139 (finance page, dashboard, sidebar, Shop / Delivery names) is merged to `staging`; the branch is level with `staging` (`b8cc6ee`). It also fixed the admin typecheck on `staging`.
- "Errands per day" and "Errand status mix" show the error when the read fails, not 0 and "No errands yet" (new `error` prop, used in `app/(admin)/page.tsx`). On `xyp/dashboard-error-cards`; PR to `staging` not opened yet.
- Android development build started on EAS under torresypther's own Expo project, from `b8cc6ee`: build `3e90f5fe-c356-4f50-b2e3-088bc0561710`. Result not known when this was written.

## Not done / loose ends
- **Admin on Vercel loads no data:** sign-in works but every read says the admin isn't set up, so `SUPABASE_SERVICE_ROLE_KEY` is missing or wrong on the project torresypther deployed. Not confirmed whether that is `norte-admin` or a separate project. Set the key for Production and Preview, then redeploy.
- `apps/mobile/app.config.ts` and `google-services.json` are marked skip-worktree on torresypther's computer. `app.config.ts` points to their own Expo project there; the repo keeps Rendyll's.
- Flat screens still not tried on a phone: chat threads, handoff code, pop-ups.
- Old backup `stash@{0}` on torresypther's computer can go once the signed-in admin pages are checked.

## Verification
- Both cards rendered in the error and empty states, and the status mix also while loading. Admin types and lint clean, 197 tests pass. Not seen on a signed-in page.

## For Rendyll
- If the affected Vercel project is `norte-admin`, please check its service role key.
- No migration, env var or RPC change.
