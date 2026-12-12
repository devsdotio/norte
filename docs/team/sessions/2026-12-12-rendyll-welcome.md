---
date: 2026-12-12
dev: Rendyll
agent: claude-code
branch: feat/F1.14-welcome
features: [F1.14]
---

# Welcome choice: order or ride

## Goal
Design the next UI/UX round (welcome choice, rider tabs, chat) and build its first part.

## Done
- Design for all three parts, approved: `docs/superpowers/specs/2026-12-12-welcome-rider-tabs-chat-design.md`.
- `src/lib/side-intent.ts`: the saved choice, what it does when a session starts (`sessionPlan`), and a rider opening ordering at sign-in (`openOrdering`, which reuses `switchSide`).
- `side-context.tsx` applies it once per session; `entryRoute` waits for that and sends a phone with no choice to `/(auth)/welcome`.
- `app/(auth)/welcome.tsx`, `components/side-choice.tsx`, two new hero drawings; the phone step follows the choice and can change it.
- Maestro: `sign-in.yaml` takes `ROLE`.
- No migration, RPC or env change.

## Decisions
- ADR-044. The saved choice follows the side in use while signed in.

## Not done / loose ends
- Not tried on a phone or the emulator. The updated Maestro flows parse but have not run.
- F5.7 rider tabs and F5.5 chat are next. Chat needs a migration.

## Verification
- `pnpm typecheck` clean; `pnpm test` 825 (shared 545, mobile 257, web-admin 23); `pnpm check:tests` OK; mobile lint 0 errors, 246 warnings (the cap).
- Browser prototype, 390 × 844: welcome → ride → registration; switch to ordering → sign out → phone step, no welcome. With a temporary approved rider: "order" took them offline and opened ordering; with an active job it opened riding and said why; "ride" opened rider Home on a phone that remembered ordering. Welcome also fits 375 × 667 and 440 × 956.

## For Dev B
- The design takes **chat only** out of "Pabili ordering v2".
- It settles D1 of `docs/plans/2026-12-10-ui-ux-enhancements.md`: rider screens keep Graphite, with one Sunset Coral main action each. Say so if you disagree; F5.7 will apply it.
- `EntryState` has two new fields, `intent` and `settling`.
