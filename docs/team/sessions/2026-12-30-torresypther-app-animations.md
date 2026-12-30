---
date: 2026-12-30
dev: torresypther
agent: claude-code
branch: feat/app-animations
features: []
---

# Norte app animations

## Goal
Add the animated pigeon scenes and feature icons, and show them on the screens their README suggests.

## Done
- `apps/mobile/src/components/art/`: `NorteArt` component, 7 pigeon scenes, 8 feature icons, tests and a README (props, suggested screens). Uses `react-native-svg` and `Animated`; no new dependency. Holds still under reduced motion.
- `packages/shared/src/brand/assets/animations/`: the same 15 animations as standalone SVGs for web, admin or slides.
- Screens: Shop and Delivery form start (`CustomerHomeView.tsx`), errand status card (`ErrandTracker.tsx`, one drawing per status), pay at the door (`HandoffCodeCard.tsx`), rider approved (`onboarding/review.tsx`), "No errands yet" (`activity.tsx`), "No deliveries yet" (`PastJobsList.tsx`), "Finding riders near you…" (`RiderPicker.tsx`), Shop and Delivery tiles (`services.tsx`).
- `EmptyState` (kit) takes an optional `art`, shown in place of the icon or spinner.
- Admin: `src/components/ui/norte-art.tsx` shows the standalone SVGs (they animate themselves). `EmptyState` takes `art`; used on the empty lists of Errands, Riders, Customers, KYC, Top-ups, Promos, Stores, Finance, Monitoring and the errand chat, "No matches", sign-in and not-found.
- New `offline` pigeon, built from the existing parts (scene in `art-scenes.ts`, `norte-offline.svg` for web), on all 12 app load errors, the map included.
- Napping pigeon on the app's main empty states: stores, store not found, suki, vouchers, messages, open and past chats, no chat here, no riders available, no job requests.
- Admin crash page: `src/app/error.tsx`, and `(admin)/error.tsx` so the sidebar stays. "Try again" reloads the page.

## Decisions
- Admin "No service zones" and "No scheduled jobs found" keep no drawing: both mean a setup problem.
- The request form shows its pigeon only when no errand is on screen, so a delivered errand doesn't get two.
- At the door only the pay card has a drawing; the status card drops its own.
- The SVGs sit with the other brand SVGs, not in `apps/mobile/assets/`, because React Native can't play them.

## Not done / loose ends
- `iconTracking`, `iconPay`, `iconVerified` and `iconDelivered` are unused: the pigeon version is shown at those moments.
- Not tried on a phone; check smoothness on a low-end Android.
- #181 (app and admin parts) merged to `staging` 2026-12-30. The ratings empty states came just after it, in their own PR from the same branch.
- Finance layout and zone fare (`zone-quote`) edits in the same working folder come from another session, not this one; keep them out of this branch's commits.
- `staging` (up to #180) merged in; conflicts resolved in `ErrandTracker.tsx`, `services.tsx` and the WORKBOARD, both sides kept.
- The status card's rider name and confirm countdown (from #176) were not seen beside an animation: the prototype data has neither.
- Left without a drawing on purpose: short loading states, small sections inside a page (rider credit lists, rider review), "Say hello" in chat, the on-hold and update screens, the admin's red "Couldn't load" notices, and the empty dashboard and finance charts.
- Commit `70ace05` (finance card heights, zones redesign) is from another session but sits on this branch.
- The admin ratings lists (#179) now use the drawings too: napping pigeon for no ratings yet, animated pin for no matches.

## Verification
- `pnpm test`: 1,672 pass after merging `staging` (up to #180) in (shared 794, admin 235, mobile 643); typecheck and lint pass; Vercel preview built.
- `pnpm typecheck`: passes after `pnpm install`. Mobile lint: 0 errors, 243 warnings (limit 245).
- Prototype in Chrome at 390×844: each screen above looked at with sample data.

- Admin: typecheck, lint, 223 tests and the production build pass. Sign-in, not-found and the shared empty states viewed in Chrome; the signed-in pages themselves were not opened.
- After the error and empty states: mobile 643 and admin 230 tests, typecheck, lint and the admin production build pass. Account, map, nearby riders and no riders states and the admin crash page viewed in Chrome; the other states use the same component and were not opened.
- Don't run a second `next dev` in `apps/web-admin`: both write `.next-dev`, and the first server then fails with ChunkLoadError until restarted.

## For Rendyll
- Nothing to apply: no migration, env var or dependency.
