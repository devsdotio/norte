# Welcome choice, rider tabs and in-errand chat — design

**Date:** 2026-12-12 · **Dev:** Rendyll (Dev A)
**Features:** F1.14 (new: welcome choice), F5.7 (new: rider tabs) with F6.4 (earnings view), F5.5 (chat)
**ADR:** ADR-044 (new, amends ADR-043); chat follows ADR-038
**Status:** direction approved by the developer 2026-12-12 (work-first rider Home); this document for review · nothing built

## Why

One app now serves customers and riders (F1.13), but it still greets everyone as a customer, and the rider side is one
long page with jobs behind a button. The developer wants the rider side to feel as intentional as the customer side,
with the expected features present. The aim: a rider can work a full day without hunting for anything.

## Goals

- The first open asks: order, or ride. Sign-in then speaks to that choice.
- A rider reaches jobs, the online switch, messages and account from any main screen.
- Rider Home shows the one thing that matters now.
- A rider sees past jobs and what they earned.
- Customer and rider can message each other during an errand.
- Everything that works today still works; existing tests stay unless their behaviour is deliberately changed.

## Non-goals

Ratings (F7.3), SOS (F7.2), calling (plan item D5), rewards (F9), background GPS (F5.3), cancel by agreement (the rest
of ADR-038, its own PR later), restyling the customer screens or the rider registration forms.

## Anti-goals

- A chooser on every launch. It shows once per phone.
- A rider left online while on the ordering side.
- An online switch that does nothing and doesn't say why.
- Phone numbers shown in chat.

## Approaches

**Rider Home (developer chose A)**

| | What | Trade-off |
|-|------|-----------|
| **A. Work-first** | Home shows the current task; the map appears during a job | Clear, light on battery; less lively |
| B. Map-first | Live map at the top, like customer Home | Lively; more battery, pushes the job down |

**Where the choice lives (our call)**

| | What | Trade-off |
|-|------|-----------|
| **A. On the phone** | An "intent" kept in AsyncStorage, applied at sign-in | No server change; not shared between phones |
| B. On the profile | A role column set at sign-up | Needs a migration; ADR-043 already rejected a server-side side |

## Part 1 — Welcome choice (F1.14) · branch `feat/F1.14-welcome`

```
 norte•
 Every errand, one local app.
 [ Order something   → ]  Pabili and Padeliver in Bogo
 [ Ride and earn     → ]  Run errands near you
```

- **Screen:** new `(auth)/welcome`, in the same hero and sheet as the sign-in steps, so the launch splash still lands
  on the logo. Two large choices and nothing else to decide.
- **When:** signed out with no saved intent. Tapping a choice saves it and opens Phone. After a sign-out the person goes
  straight to Phone.
- **Phone:** headline, line and hero art follow the intent (riding gets its own art). A link at the foot changes it:
  "Want to ride instead?" / "Want to order instead?". Existing testable labels ("Sign in", "Mobile number",
  "Send code") stay.
- **After a fresh sign-in the intent decides the side**, once:

| Intent | Account | Result |
|--------|---------|--------|
| Order | no rider row | customer steps, as today |
| Order | rider row, no active job | ordering side; goes offline first if online |
| Order | rider row, active job, or the check fails | rider side, with the existing "finish your job" message |
| Ride | rider row | rider side |
| Ride | no rider row | set a PIN, then registration |

- **Interrupted registration:** a person who chose "Ride" and quits before the rider row exists continues registration
  on the next launch. Switching to ordering ends that.
- **Restarts** of a signed-in app never use the intent; the remembered side decides, as in ADR-043.
- **Already signed in when updating:** no welcome screen.

## Part 2 — Rider tabs (F5.7, F6.4) · branch `feat/F5.7-rider-tabs`

```
 Home   Jobs   [Online]   Messages   Account
```

- **Tab bar:** the customer's `FloatingTabBar`, with a centre *action* instead of a centre route. Jobs shows a count of
  waiting picks; Messages an unread count (part 3).
- **Online button:** Offline / Going online… / Online, always labelled. If blocked it says why and offers the fix: not
  verified → review; credit too low → top up; location off → phone settings. Going offline during a job asks first.
- **One owner for work state:** a `RiderWorkProvider` in the tabs layout holds profile, presence, credit, location sync
  and the new-pick alert. Today these live in Home, so they must not stop or run twice when another tab is open.
- **Home, by state:** (1) new pick: countdown, fee, Accept / Decline; (2) active job: next step, map, open job;
  (3) online and idle: waiting; (4) offline: go online. Under it: today's earnings and jobs done. Notices only for
  things that block work.
- **Jobs:** New · In progress · Past. Past lists finished jobs with what the rider earned, totals for today and this
  week, 20 at a time.
- **Earned** = delivery fee + service fee + tip − commission, from `errand_settlements`, which riders can already read.
  The sum lives in `@norte/shared` with tests; "today" and the week (from Monday) use Philippine time. **No migration.**
- **Account:** name and tier, cash on hand, commission credit, services, app lock, switch to ordering, sign out.
- **Who sees tabs:** approved riders. A rider finishing a job after losing approval gets Jobs and Account only.
  Registration and review keep their own screens.
- **Routes:** `/(rider)/home`, `/jobs`, `/credit` and `/gate` keep resolving, because pushes already sent point there.
- **Look:** the existing kit and tokens. Rider operations stay Graphite, with one Sunset Coral main action per rider
  screen. This settles open item D1 of the UI/UX plan as option (b).
- **Fixes included** from that plan's audit: cash and receipt inputs shared between jobs (W1.5), errors shown beside
  the button that caused them (W1.6), the incoming job shown first (W1.7).

## Part 3 — Chat (F5.5) · branch `feat/F5.5-errand-chat`

- **Rules (ADR-038):** one thread per errand; opens when the rider accepts; read-only once delivered or cancelled.
- **Both sides:** the Messages tab lists threads (open first, then recent), replacing the customer's placeholder and the
  rider tab's. The customer's tracker and the rider's active job each get a Message button.
- **Thread:** text up to 1,000 characters, camera photos, quick replies (the agreed "Wala dito ang ___…" among them),
  sending / failed / retry states, pages of 30.
- **Server:** one migration: `errand_messages` (sender, body, photo path, created, read-at), message reports, a private
  photo bucket; `send_errand_message`, `mark_errand_messages_read`, `report_errand_message`, `admin_errand_messages`.
  Writes only through these functions; read access only for the two people and ops; 20 messages a minute per sender.
- **Live:** one Realtime channel for the open thread, its own topic per subscription; reload on return to foreground.
- **Push:** new kind `message`, valid for either side. The existing rule maps each kind to one side, so the push carries
  the recipient's side. Text is "New message from your rider/customer", never the message itself. No banner when that
  thread is open.
- **Ops:** a read-only thread on the admin errand page, and a list of reported messages.
- **Hosted database and `send-push` change only after the developer says yes**, after `rls-reviewer` has read the diff.
- **Other dev:** chat was claimed under "Pabili ordering v2"; this takes only chat out of it.

## Order and pull requests

Three PRs, each stacked on the one before, the first on PR 48. The rider Messages tab shows the customer's "No messages
yet" state until part 3 lands, so parts 2 and 3 should reach pilot phones together.

## Tests

- **Part 1:** every row of the sign-in table; welcome only without an intent; intent used once; interrupted
  registration; two accounts on one phone. Maestro sign-in flows choose a side first.
- **Part 2:** earned amounts, day and week edges in Philippine time, Home state choice, each "why can't I go online"
  reason, old push routes still resolving. Maestro rider flows use the tabs.
- **Part 3:** SQL tests for who can read and write, closed threads, rate limit and reports; permission matrix rows;
  push text and target per side; a Maestro flow where rider and customer exchange a message.
- **Every part:** typecheck, all tests, `check:tests`, lint caps, a look at each screen at 375 pt and 440 pt and at
  large text, and an entry in `TEST_CHANGES.md` for each existing test or flow that changes.

## Left to the builder

Component names, copy beyond the labels above, the rider hero art, and motion within the existing tokens.
