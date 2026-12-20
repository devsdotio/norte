---
date: 2026-12-20
dev: Torresypther
agent: claude-code
branch: xyp/audit-fixes-rider-chat-ui
features: []
---

# Path-scoped Claude rules + full-repo audit (read-only)

## Goal
Give Claude Code short, topic-scoped rules that load only when a matching file is opened, and run a
whole-repo audit (correct, safe, holds under load, tested, lean) without changing code.

## Done
- Commit `5d9d0f2`: eight files in `.claude/rules/`: `database.md`, `api-design.md`, `security.md`, `payments.md`,
  `testing.md`, `scalability.md`, `ui.md`, `docs.md`. Each has `paths:` globs, owns one area, and points at the
  canonical doc in `docs/` (ADR-007). Reworked for tokens: a migration now loads one rule (~410 tokens, was 5 / ~2.4k);
  lines `AGENTS.md` already loads every session were removed. Every glob checked against `git ls-files`.
- `docs/AI_WORKFLOW.md`: lists the rules folder.
- Audit, read-only (three reviewers: SQL, admin + Edge Functions, mobile + shared), each finding re-checked by hand.
  No code changed. Confirmed findings, most important first:
  1. `use-rider-location-sync.ts:26` + `location-fix.ts:68`: with `lastSent = null`, a fix worse than 100 m is held
     forever, so a rider indoors stops sending location after going online, drops out of matching (10 min) and is
     taken offline (30 min). Fix: seed `lastSent` with the go-online fix/time.
  2. `customer_order_gate` (`20251206100000`) checks the new-customer cap per order; `create_errand_v2` has no limit
     on open orders, so a new account can place several `rider_fronts_cod` Pabili at the cap at once.
  3. `customer_match_riders` (`20251219090000:366`) returns `available_float_centavos`; the picker shows "can front ₱X"
     next to a 100 m distance. Known and left in `2026-12-16-rendyll-audit-fixes.md`; still a rider-safety risk.
  4. `send-push/push.ts:247`: a failed `push_finish` is only logged; the row is reclaimed after 2 min and the push
     is sent again (up to 4×). Expo `fetch` has no timeout.
  5. Web admin dates: 12 files call `toLocaleString("en-PH")` without `timeZone` (e.g. `components/credit/money.ts:19`
     `when()`), so a UTC host shows times 8 h early.
  6. `cancel-case-resolve-control.tsx:57` `parseFloat`: "5OO" records ₱5 paid back. `pesoInputToCentavos` exists.
  7. `rider_advance_errand` (`20251129140000:192`) allows `purchasing → in_transit` without a receipt; settle then
     refuses and the errand is stuck. The app hides the button; only a direct RPC call reaches it.
  8. `job_pin_reports_one_per_pin unique (job_kind, job_id, pin)`: a second rider can't report the same wrong pin.
  9. License expiry / age checks use `current_date` (UTC), 8 h off Manila.
  10. `release_errand_float_on_cancel` lowers declared cash by the budget; `nothing_bought` never restores it.
  11. `payments.ts` peso helpers (`computeFloatReservePhp`: `ceil(100*1.1)` = 111, not 110) are wrong and unused
      outside their own test.
  Plus: `request.tsx` `reloadErrand` has no stale-reply guard; `jobs.tsx:119` refetches every job's details on each
  refresh; `safeNextPath` allows `/%09/evil.com` (plausible, untested); admin customers list unbounded, errands list
  newest 50 only; dead `web-admin/src/lib/supabase/client.ts`, `fetchUploadedKycKinds`; 9 admin copies of `peso`/`when`.
- Outside the repo: installed Claude Code plugins ponytail, unslop, egm (Google), claude-code-setup and the
  Agent Reach CLI (uv); disabled the synced frontend-design plugin on this machine.

## Decisions
- Rules only point to docs and don't repeat `AGENTS.md`, so they can't drift from `docs/`.

## Not done / loose ends
- Finding 1 fixed, commit `88af0ba` (handoff docs `62078d9`; branch not pushed): `shouldPushFix` takes an optional `onlineSinceMs`; a vague first fix is sent
  once it is `staleAfterMs` (3 min) old; `use-rider-location-sync.ts` passes the time the rider went online.
  New test in `location-fix.test.ts`; shared 658 + mobile 390 tests pass, both typechecks clean, check-tests OK.
- Finding 2 (new customers stacking COD orders), committed `dc5ed4f` (not pushed): migration `20251228090000_customer_one_open_cod_pabili.sql`
  redefines `customer_order_gate` (now volatile): while new, a second open `rider_fronts_cod` Pabili is refused, after
  the amount check, under a per-customer `pg_advisory_xact_lock`. Developer chose "one open at a time" over a total
  cap; ADR-033 amended, `PHASE1_LOCKED.md` row updated. pgTAP added to `customer_starter_cap.test.sql` (§5, §6b);
  prototype mirror in `apps/mobile/src/prototype/backend.ts`. Head/count updated in `AGENTS.md`, `DATABASE.md`,
  `PHASE1_STATUS.md` (59 files). Mobile typecheck clean. **SQL not run yet:** no Docker; the hosted runner needs the
  developer's `--yes` (production consent). `rls-reviewer` result: **blocked** — 9 existing SQL tests
  open a second COD Pabili for a customer with no deliveries (admin_cancel_errand, errands_realtime, customer_sukis,
  goods_budget, job_timeouts, rider_cancel, rider_decline_reason, rider_freshness + 1); fix = seed 2 delivered errands
  per `errand_lifecycle.test.sql:61-66`, log in `TEST_CHANGES.md`. Also count `disputed` as open
  (`status not in ('delivered','cancelled','draft')`). Waiting on the developer's go-ahead. Do not `db push`.
- Rider UI + chat polish, committed `cfbdf91` (not pushed): removed the tab-bar Online button (`OnlineButton.tsx` and the kit's unused `CenterAction`
  deleted); going offline = tap the status chip in Home's header (confirms; with a job, rider-work's own confirm).
  Cash on hand moved into `features/rider/CashOnHandCard.tsx`, shown on Home (under the job/request) and Account.
  Rider map pin (own GPS spot on rider Home, rider badges on customer Home) graphite → coral (`map/pin-colors.ts`).
  Mobile typecheck clean, 390 tests pass; not tried in the browser/phone. F5.7 rows in FEATURES/PHASE1_STATUS updated.
  Then: cash save button coral; on Home the card collapses to "Cash on hand: ₱X · change it in Account" once set.
  Chat bubbles (`features/chat/ChatBubble.tsx`): time (and Sending…/Not sent) moved under the bubble in regular
  weight; incoming bubble's lower-left and own bubbles' lower-right corner square (the tail side). Typing indicator: none exists; developer said skip.
  Messages list: Current / Past tabs (`Segmented`, like Jobs) instead of stacked sections; rows two lines
  (name + time; errand · last message), smaller avatar.
  Checked in the web prototype (Playwright screenshot, rider Home: coral pin OK); chat not rendered. 390 tests pass.
- Messages caching + loading, committed `125b367` (not pushed): `src/lib/chat-threads-cache.ts` (+ test) keeps the last Messages list per
  account and side in `createEncryptedStorage()` (phones only; web keeps none), shown at once on a cold start, then
  refreshed. Loading spinner replaced by pulsing skeleton rows (static with reduced motion). Customer Home "Book"
  button coral with graphite text instead of graphite. 393 mobile tests pass; not seen on a phone.
- No spinners in chat, committed `125b367`: `usePulse` (was `useSendingPulse`) drives skeleton rows on Messages, skeleton
  bubbles when a thread opens, a pulsing photo placeholder; `LoadingDots` for older pages. Same screens on both sides.
  Customer Home flash icon circle blue. Admin: header (+ skeleton), sidebar pilot card, login brand panel and the
  rider's chat bubble are Electric Blue (`bg-info bg-sheen-blue shadow-header-blue`) instead of graphite; primary
  buttons and the KYC photo viewer stay dark.
  Skeletons now copy the real shapes: Messages rows use ThreadRow's sizes (label/caption line heights) and sit under
  the real Current/Past tabs (shown while loading); thread placeholders are bottom-anchored bubbles with
  MessageBubble's padding, radius, square tail, one bar per body line and the time line under each. Admin typecheck + 28 tests, mobile 393 tests pass; not seen on screen.
- The other audit findings are not fixed; nothing claimed. Each needs its own branch (several are migrations).
- Not read: most KYC SQL, fare function bodies, policy `USING` clauses, admin RPC bodies, most UI components.
- `AGENTS.md` head migration is stale: says `20251226090000` (57), newest is `20251227090000_rider_decline_reason.sql`.
- Branch not pushed.

## Verification
- Markdown/config only: `pnpm typecheck` / `pnpm test` not run. Audit was read-only.

## For Rendyll
- Please confirm the ADR-033 amendment (one open COD Pabili while new) — it touches your `customer_order_gate`.
  Apply `20251228090000` only after `pnpm test:db:hosted` passes with it.
- `.claude/rules/*.md` now auto-load in Claude Code for matching paths. If a rule disagrees with a doc, the doc wins.
- Findings 2, 3, 7, 8, 9, 10 are in SQL you wrote; 3 was knowingly left on 2026-12-16. Say which you'll take
  before either of us starts, so we don't both write a migration.
