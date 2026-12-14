---
date: 2026-12-14
dev: Torresypther
agent: claude-code
branch: xyp-frontend
features: [F7.3]
---

# Rider rating after a delivered errand + errand tracker fixes

## Goal
Customers rate their rider after every delivered errand (F7.3 part 1, ADR-040), and fix two errand-screen bugs:
the status card's progress stepper overflowing, and the order form flashing before an opened errand loads.

## Decisions
- F7.3 sat under Dev A's "Rewards and ratings" claim; the developer chose to build it here ("Build it all").
  **Tell Rendyll**: rewards (F9.x), Top rider badge and `rider_at_fault` are still theirs.
- Server rates both ways (`rater_role` customer/rider) so the rider app only needs a card later.
- Numbers live beside the rules in `@norte/shared` `RATINGS` (like `ERRAND_CHAT`), not in `PHASE1_BOGO`;
  `ratings.test.ts` reads the migration so tag codes and numbers can't drift.
- Delivery time = `errand_settlements.created_at` (written by `rider_settle_errand` with the status change).
- No "New" label for riders under 5 ratings: it would mislabel a long-time rider who is rarely rated.
- Haptics on outcome only (sent/failed), per `lib/haptics.ts`.

## Done
- Migration `20251214090000_errand_ratings.sql`: `errand_ratings` (RLS, no client writes, `comment` not granted to
  clients), `rate_errand`, `errand_rating_states`, `rider_rating_summaries`, internal helpers; permission matrix rows.
- SQL test `supabase/tests/errand_ratings.test.sql`: **34/34 on hosted** with the migration, rolled back (`test:db:hosted --with-migration`); `permission_matrix` 11/11.
- Shared `domain/ratings.ts` + 14 tests; friendly error sentences + test.
- App: `lib/ratings.ts` (+ prototype backend), `RateRiderCard` under the status card when delivered, Activity
  "Rate rider" pill, ★ average in `RiderPicker`, `/prototype/customer` shows the card.
- `StepProgress` (kit): the track spans the card's text width (first node flush with the text above, last flush
  right); labels placed by percentage under their nodes (first left-aligned, last right-aligned, middle centred with
  inner padding so a tight one wraps instead of touching), each at least 64 px so no word splits; all steps checked
  once delivered. Used by the customer tracker, rider job card, onboarding header. Measured at 375 and 320 px.
- `request.tsx`: with `?errand=` the screen shows "Loading your errand…" (or the error + Try again) until it loads.
- Checked in the browser (`/prototype/customer`, 375 and 320 px): stepper fits, stars → tags → submit → thank-you.
- `pnpm typecheck`, `pnpm test` (578 shared, 309 mobile, 24 admin), `check:tests`, lint ratchet (mobile 245) pass.

## Review (rls-reviewer)
No blockers. Fixed: averages now count ratings a day old and round to 0.1 (a live exact average leaked the latest
rating's stars; ADR-040 updated); tags checked against the score's mood on the server too; record comparisons in
the SQL test cast to text; no row lock on `errands`; `errand_delivered_at` is security invoker. Left: no `zone_id`
on `errand_ratings` (zone is reachable via `errand_id`; add when the ops list needs it), NBSP-only notes trim
differently in SQL than JS.

## Loose ends
- Commit and PR the app code; the migration is already on hosted (pushed 2026-12-14, only `20251214090000` was pending).
- The form-flash fix is not seen in the real app yet (the prototype session doesn't survive a reload); try it on a phone from Activity.
- Rider → customer card, Top rider badge, `rider_at_fault`, web-admin low-ratings list.

## Later the same session: suki plan (no code)

- Wrote `docs/superpowers/plans/2026-12-14-suki-riders.md`: customer marks a rider they've had as suki
  (max 10), Home "Your suki" row with Available / On a job / Offline, book in one tap ("Send to Juan"),
  fallback to the picker when the suki can't take it. Backend: `customer_sukis` table + 4 RPCs;
  booking reuses `create_errand_v2` + `customer_select_rider` unchanged.
- Found: ADR-039 makes suki automatic (3 counted errands); the plan proposes ADR-045 (customer chooses,
  3 errands only suggests). Riders are anonymous in the picker today, so the plan shows "Juan D." only
  for riders who delivered to that customer. F9.x is claimed by Dev A: suki proposed as new F9.5.
- Developer decided: suki is the customer's preference only (no 3-errand rule, no suggestion, no
  ranking), and riders are suggested by location, nearest first. Plan updated: suggestion table/RPCs
  dropped (2 RPCs left), ADR-039 "suki priority" and F9.2's suki part to be removed.
- Still open (plan §8): measure "nearest" from the store pin (today) or always the drop-off; short
  names; rider tag; availability words; Rendyll's OK. Nothing built.
- Names: recommended the verified short name ("Juan D.") plus an optional private nickname only the
  customer sees, not a nickname alone (door check + RA 10173 purpose/minimal data). Plan §4.2; needs a
  line in the rider privacy notice (bump `KYC_CONSENT_VERSION`). Waiting on the developer's OK.
- Developer re-added the 3-errand rule as an **unlock**: the customer can make a rider their suki only
  after 3 delivered errands together (counted errands once F9.4 exists); still the customer's choice,
  still no ranking. Plan: `suki_states` RPC, "2 more errands…" hint, tests for 1/2/3.

## Suki riders built (F9.5, ADR-045)

Developer said "proceed with the feature building" after the plan; recommended answers taken (short name +
private nickname, rider tag, availability words, "nearest" measured as today). F9.x is Dev A's claim: suki
taken as new F9.5 on `xyp-frontend` — **tell Rendyll**.

- **Migration `20251215090000_customer_sukis.sql` (not on hosted):** `customer_sukis` (RLS select own, no client
  writes), `set_suki` (3 delivered errands, max 10, rider approved, advisory lock), `set_suki_nickname` (1–30,
  JS-style trim, no control chars), `suki_states` (one grouped pass; riders delivered/accepted only — not a pick
  still waiting), `my_sukis` (availability word), `rider_errand_is_suki` (open errands only); index
  `errands_customer_rider_idx`. pgTAP `customer_sukis.test.sql`; permission matrix updated.
- **rls-reviewer:** no blockers. Fixed: rider could learn who removed them via old errands; customer could read a
  rider's name before they accepted (pick → read → let expire); `suki_states` per-id loops; trim/control chars;
  rider_short_name only for approved riders; "busy" starts at confirmed. Left: `my_sukis` doesn't return ratings
  (the app merges `rider_rating_summaries`).
- **Shared:** `domain/suki.ts` (`SUKI` 3/10/30, availability labels/order, unlock hint, nickname check) + test
  reading the migration.
- **App:** `lib/suki.ts`; `ErrandRow.riderId` (reads `rider_id`); `SukiCard` under a delivered errand (countdown
  on errands 1–2, "Make Juan D. your suki" from 3); Home "Your suki" row (`SukiStrip`, refreshed on focus);
  `/request?suki=` pins the rider ("Send to Juan"), falls back to the list with the order kept; `/sukis` screen
  (book, nickname, remove); picker hearts + names (order unchanged); Account link; rider `CustomerLine` "Your suki
  customer". Prototype backend: Ana R. starts as suki, Juan D. has 2 past errands.
- **Docs:** ADR-045 (+ ADR-039 struck line), PHASE1_LOCKED, FEATURES F9.5 (F9.2/F9.3 suki bits removed),
  PHASE1_STATUS, DATABASE, COMPLIANCE (rider notice line), AGENTS head, plan §5.3.
- **Not done:** SQL tests not run (needs hosted `test:db:hosted` with the developer's yes, or Docker); migration
  not pushed; rider privacy notice text + `KYC_CONSENT_VERSION` bump; phone check; nothing committed.
- **Checked in the browser prototype (375 px):** suki card under a delivered errand → "Juan D. is your suki";
  Home "Your suki" row; tapping Ana → pinned form, "Send to Ana R." went straight to "Waiting for the rider to
  confirm"; Your suki screen with nickname (real name under it). After that, `sukiFullName` so Home chips, the
  picker and the pinned row also show the real short name with a nickname — type-checked, not seen on screen
  (no hot reload; a page reload drops the prototype session). Fallback to the list and the rider tag not seen.
- Checks: typecheck, mobile 310 + shared 588 tests, check:tests, lint (mobile 245, shared 0) all pass.
- **Hosted SQL (rolled back, developer's yes):** `customer_sukis` 40/40, `permission_matrix` 11/11. Migration still
  not pushed.
- Home suki chip: developer found the 3D too strong; now the resting-card depth (`depth.card` + light sheen, no
  border; flat when not bookable). Seen in the browser.
- **Migration `20251215090000` pushed to hosted (NorteExpress) on the developer's yes.** First try failed before
  applying anything (`failed to initialise login role: TransportError`); the retry applied it; `migration list`
  shows local = remote.
- Suki cards reworked on request ("intuitive and user friendly"): Home cards (168 px) with avatar + status dot,
  name, real name under a nickname, "N errands together", and a coral "Book Ana →" button, or "On a job" /
  "Offline" in its place; Your suki screen puts a full-width "Book Ana" first, nickname / remove below, and says
  why when a suki can't be booked.
- **Developer: remove the nickname; Remove only on long press.** Nickname taken out of shared (`SUKI.nicknameMaxChars`,
  nickname helpers; added `sukiFirstName`), app, prototype, errors and docs. Follow-up migration
  `20251216090000_drop_suki_nickname.sql` drops `set_suki_nickname`, the column, and recreates `my_sukis` without it
  — **not run on hosted and not pushed** (needs the developer's yes). pgTAP and permission matrix updated. Your
  suki screen: full-width "Book Ana"; press and hold a card shows a red-outlined "Remove Ana R.?" panel with Keep /
  Remove (screen readers get a "Remove from suki" action); a tip under the list says so. Long press checked in the
  browser (pointer events); Remove itself not clicked there.
- Home floating "Riders are ready now" bar: a capsule while closed (`radius.pill`), `radius.xl` when it opens to the
  services (developer: "not rounded enough"; the Book button inside was already a pill). Type-checked, not seen.
- **Chat motion (developer: "enhance chat UI, add motions")** — Rendyll's F5.5 files, presentation only (no data or
  behaviour change): new `src/features/chat/chat-motion.tsx` (`BubbleEnter`, `Appear`, `useSendingPulse`,
  `EnterRegistry`). New messages spring in from their side; history present when the chat opens doesn't; a message
  animates once even when "Sending…" becomes sent (same key). "Sending…" breathes; Seen (double check), Report pill,
  errors and the photo row ease in; Send grows when there's text and its arrow flies off; quick replies dip on
  press; day labels are pills; softer bubbles with tails; pill-shaped input. Messages list rows stagger in; unread
  badge pops on change. All off with reduced motion. Checked in the browser prototype (bubbles, reply spring,
  Seen, day pill); the Send button's grow couldn't be confirmed there (the pane was in the background, so
  animation frames were throttled). Lint 245/0, mobile 310, shared 587, check:tests OK. **Tell Rendyll** (F5.5 owner).
- **`20251216090000_drop_suki_nickname.sql` on hosted (developer's yes):** rolled-back hosted SQL first —
  `customer_sukis` 35/35, `permission_matrix` 11/11 — then `db push`; `migration list` shows local = remote.
  All 47 migrations are on hosted.
- **Committed on `xyp-frontend` (developer asked):** `ceaae65` chat motion, `dbe57c7` ratings + suki + tracker
  fixes + docs. Left out `apps/mobile/app.config.ts` and `apps/mobile/google-services.json` (local EAS/Firebase,
  "don't merge"). Not pushed; no PR yet. Vault refreshed (`graphify update .`, `export obsidian`, 5259 notes).

