# Rider Tabs and Earnings (F5.7, F6.4) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A rider reaches jobs, the online switch, messages and account from any main screen, and sees what they earned.

**Architecture:** `app/(rider)/(tabs)` holds four tabs and a centre Online button. `RiderWorkProvider` in the tabs layout
is the only owner of profile, presence, credit, jobs, earnings, location sync and the new-pick alert; screens read it
with `useRiderWork()`. Choices the screens make (Home state, why online is blocked, earnings sums) are pure functions.

**Tech Stack:** Expo Router tabs, Supabase reads under existing RLS, Vitest, Maestro.

**Spec:** `docs/superpowers/specs/2026-12-12-welcome-rider-tabs-chat-design.md`, Part 2

## Global Constraints

- No migration. Earned = delivery fee + service fee + tip − commission. Today and the week (from Monday) are Philippine time.
- `/(rider)/home`, `/jobs`, `/credit`, `/gate` keep resolving (pushes already sent point there).
- Graphite rider headers; one Sunset Coral main action per rider screen. Existing kit and tokens only.
- Titles "You're online" / "You're offline" stay. Mobile lint stays at 246 warnings or fewer.

## Decisions made here

- The tabs are files `rider-messages.tsx` and `rider-account.tsx`: the customer tabs already own `/messages` and `/account`.
- The Online button is graphite when offline and green when online, so coral stays the screen's own main action.
- Jobs has two views, "Current" (New, then In progress) and "Past", so a long job form never buries the past jobs.
- A new pick buzzes and opens Jobs, except on Home and Jobs, which already show it.
- "Last sent" location stays, in Account.

## Review Focus

- Opening Credit and getting a new pick must not mount a second set of tabs (two GPS watches). (Task 4, `dismissTo`)
- A pick whose window ran out must not hide the rider's active job on Home. (Task 1)
- Cash typed for one job must not appear on another. (Task 4)
- A rider suspended mid-job keeps Jobs and Account, and nothing that goes online. (Task 3)
- A signal drop while working must not throw the rider out to the gate. (Task 2)

### Task 1: Rules

**Files:** Create `packages/shared/src/domain/earnings.ts` + test; `apps/mobile/src/features/rider/home-state.ts` + test;
`apps/mobile/src/features/rider/online-block.ts` + test.

**Produces:**
- `riderEarnedCentavos(row: SettlementAmounts): number`, `manilaDayStart(now: Date): Date`, `manilaWeekStart(now: Date): Date`,
  `summarizeEarnings(rows, now): { today: { earnedCentavos, jobs }, week: { … } }`
- `homeState({ incoming, active, online, nowMs }): { kind: "loading" | "pick" | "job" | "waiting" | "offline", job? }`
- `onlineBlock({ kycApproved, zoneReady, credit }): "not_verified" | "low_credit" | "no_zone" | null`, and
  `onlineBlockCopy(block)` with title, body and the fix's label

- [ ] Tests first, seen failing; implement; pass; commit

### Task 2: One owner for work state

**Files:** Create `src/features/rider/rider-work.tsx`, `src/lib/rider-earnings.ts`; modify `src/lib/rider-location.ts`
(say why a position couldn't be read), `src/prototype/backend.ts` (settlements).

**Produces:** `RiderWorkProvider`, `useRiderWork()`; `fetchEarningsSince(riderId, sinceIso)`,
`fetchPastJobs(riderId, beforeIso?)` (20 a page, by `created_at`).

- [ ] Implement; typecheck; commit

### Task 3: Tabs, Online button, routes

**Files:** Create `app/(rider)/(tabs)/_layout.tsx`, `rider-messages.tsx`, `rider-account.tsx`,
`src/features/rider/OnlineButton.tsx`; move `home.tsx`, `jobs.tsx` into `(tabs)`; modify `FloatingTabBar.tsx`
(centre action, counts), `app/(rider)/_layout.tsx`.

- [ ] Route test: every path `pushRoute` and `RIDER_STEP_HREFS` can return belongs to exactly one screen file

### Task 4: Screens

**Files:** Rewrite `RiderHomeView.tsx`, `RiderJobsView.tsx`; modify the two job cards, `jobs.tsx`, `credit.tsx`,
the two prototype pages; remove `OnlineToggle.tsx`.

- [ ] Forms and errors kept per job id; error shown beside the job's button; new jobs first

### Task 5: Flows, docs, checks

- [ ] Maestro rider flows use the tabs; TEST_CHANGES entries
- [ ] FEATURES, PHASE1_STATUS, WORKBOARD, UI/UX plan D1 + W1.5–W1.7, PILOT_CHECKLIST, session log
- [ ] Typecheck, all tests, `check:tests`, lint; every screen at 375 and 440 pt; PR onto `feat/F1.14-welcome`
