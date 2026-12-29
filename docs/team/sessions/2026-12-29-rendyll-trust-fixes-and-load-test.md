---
date: 2026-12-29
dev: Rendyll
agent: claude-code
branch: several, one PR each (#161–#169), all merged to staging
features: [F1.11, F1.15, F3.4, F9.1]
---

# Trust fixes from the audit, seller proof in admin, load test on Broadcast

Continues `2026-12-28-rendyll-feature-audit.md` (audit, docs drift, reward-budget fix, checklist refresh, PRs #155–#160).

## Goal
Work through the audit's follow-ups that didn't need a product decision, release to `main` once, then answer
"what backend optimisation do we need": rate limits and a re-run of the live-updates load test.

## Done
- **Release #161** `staging` → `main` (PRs #144–#160); Vercel deployed the admin. `main` has been held since, on
  Rendyll's call: everything below is on `staging` only.
- **F1.11 suspension cancels waiting orders (#162, #163).** Migration `20260118090000_suspend_releases_waiting_orders.sql`,
  on hosted 2026-12-28:
  - `admin_set_customer_status` locks the profile `for no key update` (the reviewer caught a deadlock with
    `for update`) and cancels the customer's `awaiting_rider` / `awaiting_confirm` errands through
    `admin_cancel_errand`. The customer sees "your account is on hold. Contact Norte support.", and the
    admin's reason stays in the suspension log.
  - New trigger `errands_guard_suspended_customer`: nobody can pick or accept a rider for a suspended
    customer's order. Riders see "This job is no longer available."
  - The suspend dialog copy is in `customer-status-control.tsx`.
  - Test `customer_suspend_waiting_orders.test.sql` (20).
- **F1.15 a customer on hold can't delete their account (#164, #165).** Migration
  `20260119090000_account_delete_refuses_on_hold.sql`, on hosted 2026-12-28, with `delete-account` redeployed first:
  - `account_delete` answers `customer_on_hold`. A rider's own KYC suspension doesn't block deletion.
  - `ACCOUNT_DELETION_BLOCKS` in `@norte/shared` gains the code. The function also sends the message as
    `error`, so app builds that predate the code still show it.
  - Test `account_delete_suspended.test.sql` (7). ADR-054 has a note.
- **F3.4 seller-paid proof in admin (#166).** `fetchSellerProofs` (`lib/admin/errands.ts`) and `sellerProofView`
  (`lib/admin/seller-proof-row.ts`, Vitest 4):
  - The errand sheet has a "Paid the shop" section, and the Problems list links the screenshot and quotes the note.
  - A screenshot removed after 90 days is shown as such.
  - No database change.
- **Docs cleanup (#167).**
  - Two stale Known lapses removed: background location is built, and the KYC purge runs.
  - The README's Xendit removal steps are gone.
  - The `vouchers.ts` header comment now names `errands_voucher_lifecycle`; the function it named never existed.
- **Rate limits (#168), docs only.** They already existed:
  - `assert_quote_rate` allows 30 quotes an hour per customer, and every order needs a fresh quote.
  - `rider_update_location` stores at most one position every 5 s, and the app sends every 15 s.
  - The `SCALABILITY.md` checklist is ticked. `PILOT_CHECKLIST.md` C3 watches for the quote message.
- **Load test on Broadcast (#169).** `scripts/loadtest/realtime.mjs` now joins the app's private
  `user:<uid>` channel; `LT_MODE=postgres_changes` keeps the old channel for comparison.
  - On hosted, capped at 150 connections: Broadcast joined 150 of 150 and all got the test event.
    postgres_changes joined 85 of 150 (65 refused with "Too many database timeouts").
  - Results and the cleanup steps are in `scripts/loadtest/README.md`.

## Decisions
- **Suspension:** waiting orders are cancelled. Orders a rider already accepted carry on, and ops cancel
  those by hand (Rendyll).
- **Account deletion:** refused while the customer is on hold, "contact Norte support". Not "let them
  delete and carry the hold over to the number" (Rendyll).
- **No architecture rework** (DDD layers, dependency injection, a Redis-style cache) before the pilot:
  - Business rules already live in `@norte/shared`, and money and trust changes in single-transaction RPCs.
  - The 2026-12-28 load test showed the database fast (2–50 ms per hot call).
  - Phone-side caching waits until after the phone run (Rendyll agreed).
- **No separate order rate limit** for now. The quote limit caps orders at about 30 an hour. Add a daily cap
  only if fake orders show up, since it would also block real customers (Rendyll).
- **`main` stays where it is** until Rendyll asks for the next release.

## Not done / loose ends
- **Load test:** anything past 200 connections (needs Supabase Pro), from a cloud machine, with riders and
  orders running.
- **Supabase quota warning:** the 2026-12-28 test at 300 connections put the organisation over Free's 200
  Realtime connections (peak 288). The grace period runs to 28 Jan 2027, and the cycle resets 27 Jan.
  Stay under 200 until then.
- **Flaky test:** `packages/shared/src/domain/commission-rate.test.ts` "rounds like the database" failed once
  in a full `pnpm test` run and passed on the re-run and alone (536 ms; a 28,600-step loop). Likely Vitest's
  5 s limit when all three packages run at once. It predates this session (`1d9065d`) and is untouched; fixing
  it means a `TEST_CHANGES.md` entry.
- **Root `.env.example`** may still list `XENDIT_*`. It can't be read from Claude Code; check it by hand.
- **Not tried on a phone or in the browser:** the seller-proof admin view (hosted has no seller proofs yet),
  the suspend and delete messages, and quote-limit behaviour while editing an order.
- **Rendyll's decisions still open** (`AUDIT-2026-12-28.md` §4): the F6.2 prefund plan, what the pay-the-store
  service fee is based on, and the pilot scope of F1.5, cargo size and SOS.
- **Pilot setup** `PILOT_CHECKLIST.md` P1, P3–P10:
  - Semaphore credits and the final privacy notice text.
  - Admin settings: go-online minimum ₱10 → ₱200, the real GCash number and support contact.
  - The first stores, January's reward budget and a preview build.

## Verification
- `pnpm typecheck`: exit 0.
- `pnpm test`, first run: 1 failure (the commission-rate test above). Re-run: shared 781, mobile 602, admin 214,
  all passed.
- `pnpm test:functions`: 148 passed.
- SQL, per PR, on hosted with the migration applied and rolled back: 58 files for #162, 59 files for #164,
  all OK.
- After each push, checked on hosted that the migration is recorded, the function bodies are new and the
  grants are service role only.
- Admin `next build` passed for #166.
- Load test #169 as above. Afterwards hosted has 0 test users, 0 test events and 4 accounts.

## For Dev B
- **Two migrations are on hosted.** If you work on `admin_set_customer_status` or `account_delete`, start from
  these files:
  - `20260118090000`: suspend cancels waiting orders, plus the `errands_guard_suspended_customer` trigger.
    Any code that sets `rider_id` on a suspended customer's order is now refused.
  - `20260119090000`: `account_delete` returns the new code `customer_on_hold`.
- **`delete-account` was redeployed** with the new code. Deploy it before any later migration that changes the
  answers `account_delete` gives.
- **Avoid lock statements on their own in migrations.** `db push` doesn't wrap a migration in a transaction, so
  `lock table` / `set local` outside a DO block fail on push. The test script does wrap them, so it won't catch
  this.
- **`realtime.mjs` defaults to Broadcast now.** On Free, keep runs under about 150 connections: the limit is 200
  for the whole organisation, and the organisation is already over it this cycle.
