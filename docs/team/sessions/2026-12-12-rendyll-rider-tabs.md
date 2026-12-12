---
date: 2026-12-12
dev: Rendyll
agent: claude-code
branch: feat/F5.7-rider-tabs
features: [F5.7, F6.4]
---

# Rider side with tabs, and earnings

## Goal
Part 2 of `docs/superpowers/specs/2026-12-12-welcome-rider-tabs-chat-design.md`: bring the rider side up to the customer side.

## Done
- Tab bar `(rider)/(tabs)`: Home, Jobs (with a count), Online button, Messages, Account. Plan: `docs/superpowers/plans/2026-12-12-rider-tabs.md`.
- `features/rider/rider-work.tsx`: one provider owns presence, credit, jobs, earnings, the location sync and the new-pick alert, so they run once and keep running on every tab.
- Online button: if going online is blocked it says why (not approved, low credit, location) and opens the fix.
- Home shows one thing: a waiting pick, the job in hand, waiting, or going online; then today's earnings.
- Jobs: Current and Past (today, this week, each delivered job). Requests are sorted by time left. Receipt and cash amounts are kept per job; errors show on the job they are about.
- Account: commission credit, cash on hand, services, location, switch to ordering, sign out.
- A suspended rider finishing a job sees only Jobs and Account.
- `@norte/shared` `earnings.ts`: `riderEarnedCentavos`, `summarizeEarnings` (Philippine day, week from Monday).
- No migration, RPC or env change.

## Decisions
- D1 of the UI/UX plan is (b): one Sunset Coral button per rider screen.
- Earned = delivery fee + service fee + tip − commission.

## Not done / loose ends
- Not tried on a phone or the emulator. The updated Maestro flows parse but have not run.
- Messages is an empty state that promises chat: ship it together with F5.5.
- Flaky test, not from this branch: `app-lock-store.test.ts` checks that the stored text doesn't contain "2580", but the random salt or hash can (seen once, passed on rerun).

## Verification
- `pnpm typecheck` clean; `pnpm test` 868 (shared 551, mobile 294, web-admin 23); `pnpm check:tests` OK; mobile lint 0 errors, 245 warnings (new cap).
- Browser prototype at 375 × 812 and 440 × 956: go online, accept, receipt, too little cash refused, settle, earnings on Home and Past; a new pick while Commission credit was open returned to the same tabs; suspended mid-job; customer Home unchanged.

## For Dev B
- Rider Home and Jobs moved: `/(rider)/(tabs)/home`, `/(rider)/(tabs)/jobs`. To open a rider tab from code use `openRiderTab` (`src/lib/rider-nav.ts`); a plain push from Commission credit would mount a second set of tabs.
- `FloatingTabBar` takes `centerAction` and `counts`; `Section` now centres its link on the title.
