# Welcome Choice (F1.14) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The first open asks "order or ride", and the next sign-in opens that side.

**Architecture:** The phone keeps one choice (`norte.intent`). Pure rules in `side-intent.ts` say what it does when a
session starts; `SideProvider` runs them once per session and the entry waits for it. While someone is signed in, the
saved choice follows the side they are on, so it never goes stale.

**Tech Stack:** Expo Router, AsyncStorage, Vitest (pure rules), Maestro flows.

**Spec:** `docs/superpowers/specs/2026-12-12-welcome-rider-tabs-chat-design.md`, Part 1

## Global Constraints

- No server change. The welcome screen shows only when signed out with no saved choice.
- Labels that stay: "Sign in", "Mobile number", "Send code". New: "Order something", "Ride and earn",
  "Want to ride instead?", "Want to order instead?".
- Colours, type and motion come from the existing tokens.

## Review Focus

- A customer becomes a rider in Account, signs out, signs in: rider side, not a stale "order". (Task 1: `intentToSave`)
- Storage can't be read: welcome shows, nothing blocks. (Task 1)
- Rider standing can't be read after a sign-in: retry screen, and the choice still applies once it is read. (Task 1)
- Rider picks "Order" with an active job, or the job check fails: rider side, with the reason. (Task 1)
- App restarted half-way through registration: registration continues; after "Switch to ordering" it doesn't. (Task 1)

### Task 1: Rules and storage

**Files:** Create `apps/mobile/src/lib/side-intent.ts`, `side-intent.test.ts`; modify `entry-route.ts`, `entry-route.test.ts`.

**Produces:**
- `type Intent = AppSide | null | "loading"`
- `createIntentStore(store): { get(): Promise<AppSide | null>; set(side): Promise<void> }`, key `norte.intent`
- `sessionPlan({ fresh, intent, standing, rememberedSide }): "wait" | "keep" | "start_rider" | "ride" | "order"`
- `openOrdering(deps): Promise<AppSide>` (`switchSide` without the question; "rider" when it is refused)
- `intentToSave({ side, settled, intent }): AppSide | null`
- `EntryState` gains `intent: Intent` and `settling: boolean`; `EntryHref` gains `/(auth)/welcome`

- [ ] Write the tests: each row of the spec's sign-in table, the Review Focus lines, and for the entry: no choice →
      welcome, choice → phone, loading → wait, settling → wait, unreadable standing → retry even while settling
- [ ] Run `npx vitest run src/lib/side-intent.test.ts src/lib/entry-route.test.ts`: fails
- [ ] Implement; run again: passes; commit

### Task 2: Wire it up

**Files:** Modify `side-context.tsx`, `launch-ready.ts`, `app/(auth)/verify.tsx`.

**Produces:** `useSide()` gains `intent`, `setIntent(side)`, `settling`, `startSignIn()`. Verify calls `startSignIn()`
before `verifyPhoneOtp`.

- [ ] Implement; `npx tsc --noEmit` passes; all mobile tests pass; commit

### Task 3: Screens

**Files:** Create `app/(auth)/welcome.tsx`, `src/components/side-choice.tsx`; modify `app/(auth)/_layout.tsx`,
`app/(auth)/phone.tsx`, `src/components/hero-artifacts.tsx` (new kinds `job`, `welcome`).

- [ ] Build; check in the browser at 375 and 440 wide: welcome → each choice → phone, the link flips the copy, and
      signing in as "ride" reaches registration; commit

### Task 4: Flows and docs

**Files:** Modify `.maestro/subflows/sign-in.yaml`, `switch-account.yaml`, any other caller of `sign-in.yaml`;
`docs/DECISIONS.md` (ADR-044), `FEATURES.md`, `PHASE1_STATUS.md`, `PILOT_CHECKLIST.md`, `docs/team/*`.

- [ ] `sign-in.yaml` takes `ROLE`, answers the welcome screen, and uses the link when the phone is set to the other side
- [ ] Full checks: typecheck, tests, `check:tests`, lint; commit; push; PR onto `feat/F1.13-one-app`
