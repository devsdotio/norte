# Pilot Safety Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When an order goes wrong, the customer, the rider and ops each have a way out, and the app shows nothing invented.

**Architecture:** Four PRs to `staging`, in order, each shippable alone. PR 1 has no migration. PRs 2–4 have one migration
each. All state changes go through `SECURITY DEFINER` RPCs; the rules the app also needs live in `@norte/shared`.

**Tech Stack:** Supabase (Postgres, RLS, Realtime), Expo Router, Next.js admin, Vitest, pgTAP, HTTP flows, Maestro.

**Spec:** the 2026-12-13 code audit, plus `docs/PAYMENTS.md` ("Over receipt vs estimate"), ADR-028, ADR-031, ADR-033,
ADR-037 and ADR-038. No row in `docs/BLUEPRINT_ALIGNMENT.md` is OPEN.

| PR | Branch | Feature IDs | Migration |
|----|--------|-------------|-----------|
| 1 | `fix/F2.7-no-sample-stores` | F2.7 (cleanup), F7.4 | none |
| 2 | `feat/F5.2-rider-release` | F5.2, F5.5 (part) | `20251213090000_rider_release_and_freshness.sql` |
| 3 | `feat/F6.5-budget-approval` | F6.5 | `20251214090000_goods_budget_requests.sql` |
| 4 | `feat/F7.4-support-contact` | F7.4 | `20251215090000_support_contact.sql` |

## Global Constraints

- Money is integer centavos. Float and commission credit stay separate (ADR-009, ADR-028).
- Every new table has RLS on, no client writes, and grants for `authenticated` / `service_role` only as listed.
- Every new function gets a row in `supabase/tests/permission_matrix.test.sql`, `search_path = ''`, and `public`/`anon` revoked.
- A replaced function starts from its **latest** definition (named per task), not an older one.
- An existing test changes only where the behaviour changed on purpose, with a line in `docs/team/TEST_CHANGES.md`.
- Lint ceilings don't rise (`docs/team/LINT_BASELINE.md`). UI text in plain English; no customer-facing rider names.
- Scripted edits under `supabase/`: function replacement in JS, then check `$$` is balanced.
- Nothing runs against hosted (`pnpm test:db:hosted`, `db push`, `functions deploy`) without the developer's yes each time.
  Order on hosted: migration → `send-push` → admin → app.
- `rls-reviewer` on each migration diff before its PR merges.

## Decisions made here

1. **A rider can give a job back only while nothing is in hand:** `confirmed` or `picking_up`. The errand returns to
   `awaiting_rider` and the customer picks someone else.
   - *Not chosen, use `cancel_active_errand` as is:* the customer would lose the whole order because one rider's motorcycle broke down.
   - During `purchasing` and `in_transit` the rider may hold goods or have spent cash, so the job card points to Norte and
     ops uses the existing Cancel, which opens the "to settle" case. "Item not available" stays with ADR-038's cancel by agreement.
2. **The rider who gave it back can't be picked again for that errand,** and the reason is kept for ops.
3. **A rider is offered only if their location is under 10 minutes old,** the same limit as the customer's Home map.
   The 5-minute limit for rider-distance fees stays.
   - *Cost:* there is no background GPS (F5.3), so a rider with Norte closed for 10 minutes stops getting picked. Rider Home says so.
   - *Not chosen, force them offline by cron:* they would have to tap Online again after every pause. A filter heals itself when the app reopens.
4. **Budget approval is asked before paying, not after.** Up to 110% of the budget passes as today (the amount already reserved,
   and the rule in `PAYMENTS.md`). Above that the rider sends the new total from the store and the customer answers in the app.
   - *Not chosen, approve the receipt afterwards:* the rider has already spent the money by then.
   - No answer: the rider messages the customer or buys within the limit; ops can answer after reaching the customer.
   - The new-customer confirmation (ADR-033) stays as well: it warns the rider, this one asks the customer.
5. **Support contact is ops-editable and readable before sign-in,** because "my code didn't arrive" happens there.
6. **Sample stores stay in prototype builds only.** The real store list is F2.7 and not part of this plan.

## Review Focus

- A second rider accepts, delivers and is charged on an errand another rider gave back: each rider's credit and float end right. (Task 3)
- The second rider must not see anything the first rider and the customer wrote, the last-message preview included. (Task 4)
- The customer answers a budget request just as the rider replaces it, or after ops cancelled the errand. (Task 8)
- A rider online with a location that went stale between the list and the tap gets a clear message, not a dead pick. (Task 5)
- A budget of ₱100.00 allows exactly ₱110.00 in both TypeScript and SQL: `10000 * 1.1` rounds up to 11001 in JavaScript. (Task 7)

---

## PR 1: Nothing invented on screen; receipts in admin

### Task 1: Sample stores only in prototype builds

**Files:**
- Modify: `apps/mobile/src/features/stores/data.ts`, `apps/mobile/app/(customer)/(tabs)/index.tsx`,
  `apps/mobile/app/(customer)/store/[id].tsx`, `apps/mobile/app/(customer)/request.tsx`
- Create: `apps/mobile/src/features/stores/category-link.ts`
- Test: `apps/mobile/src/features/stores/category-link.test.ts`

**Interfaces:**
- Produces: `storesFor` and `findStore` give nothing outside prototype builds (the gate is in `data.ts`);
  `categoryRequestPath(value: PabiliCategory | "palengke"): string`;
  `parseCategoryParam(value: unknown): PabiliCategory | null`

- [ ] **Step 1: Write the failing tests**

```ts
expect(storesFor(null)).toEqual([]); // Vitest runs as a live build
expect(findStore("bogo-fresh-mart")).toBeUndefined();
expect(categoryRequestPath("pharmacy")).toBe("/request?category=pharmacy");
expect(categoryRequestPath("palengke")).toBe("/request?category=other"); // filed as "other", like its stores
expect(parseCategoryParam("food")).toBe("food");
expect(parseCategoryParam("palengke")).toBeNull();
expect(parseCategoryParam(undefined)).toBeNull();
```

- [ ] **Step 2:** Run `pnpm --filter @norte/mobile exec vitest run src/features/stores/category-link.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement them.
- [ ] **Step 4:** Home, live build: no "Popular near you" section. Category circles stay and open `categoryRequestPath(value)`.
  "Describe any errand" keeps its exact label (Maestro taps it).
  The Maestro flows wait for "Categories" instead of "Popular near you". Prototype build: unchanged.
- [ ] **Step 5:** `store/[id]` in a live build shows the existing "Store not found" state for every id. With the page gone from
  live builds, its wrong "Delivery from ₱55" and the unsaved heart go too.
- [ ] **Step 6:** `request.tsx` reads `category` with `parseCategoryParam`, sets it and marks it as picked (`categoryPicked`), so typing doesn't change it.
- [ ] **Step 7:** Run `pnpm --filter @norte/mobile test` and `pnpm typecheck`. Expected: PASS. Commit.

### Task 2: Receipts in admin

**Files:**
- Modify: `apps/web-admin/src/lib/admin/errands.ts`, `apps/web-admin/src/components/errands/errands-table.tsx`,
  `apps/web-admin/src/components/errands/cancel-cases-table.tsx`, `apps/web-admin/src/app/(admin)/errands/page.tsx`
- Create: `apps/web-admin/src/lib/admin/receipt-row.ts`; Test: `apps/web-admin/src/lib/admin/receipt-row.test.ts`
- Modify: `apps/web-admin/e2e/admin.spec.ts`

**Interfaces:**
- Produces: `type ReceiptView = { goodsCentavos: number; overBudgetCentavos: number; url: string | null }`;
  `receiptView(goodsCentavos: number, budgetCentavos: number, url: string | null): ReceiptView`;
  `fetchReceipts(errandIds: string[]): Promise<Map<string, ReceiptView>>`, built like `fetchDropoffPhotoUrls`
  (bucket `errand-receipts`, links last an hour, `assertAdmin()` first)

- [ ] **Step 1: Write the failing test:** `receiptView(65000, 50000, null).overBudgetCentavos` is `15000`; `receiptView(48000, 50000, "u").overBudgetCentavos` is `0`.
- [ ] **Step 2:** Run `pnpm --filter @norte/web-admin test`. Expected: FAIL.
- [ ] **Step 3:** Implement. First check that `service_role` can select `errand_receipts` on the local stack; `20251202090000` revoked
  only client roles. A photo whose link fails still shows its amount.
- [ ] **Step 4:** Errands and "To settle" tables show "Receipt ₱650 · ₱150 over budget", linked to the photo.
- [ ] **Step 5:** Playwright: the Errands page shows a receipt link for a seeded delivered Pabili. Run unit tests and typecheck. Commit, open PR 1.

---

## PR 2: Riders can give a job back; quiet riders aren't offered

### Task 3: `rider_release_errand`

**Files:**
- Create: `supabase/migrations/20251213090000_rider_release_and_freshness.sql`
- Test: `supabase/tests/rider_release.test.sql`
- Modify: `supabase/tests/{permission_matrix,permission_actors}.test.sql`

**Interfaces:**
- Produces: `public.rider_release_errand(p_errand_id uuid, p_reason text) returns public.errands` (client);
  table `public.errand_rider_releases (errand_id, rider_id, reason, from_status, created_at, primary key (errand_id, rider_id))`
- `p_reason` is one of `vehicle`, `emergency`, `too_far`, `other`.

The credit ledger allows **one hold per job ever** (`rider_credit_ledger_job_entry_idx`; its comment says to add `rider_id` if a
confirmed job can change rider). Without that change the second rider's accept fails.

- [ ] **Step 1: Write the failing test.** Customer c, riders A and B, ₱1,000 credit each, COD Pabili, budget ₱200:
  - A accepts, then releases with `vehicle`: errand `awaiting_rider`, `rider_id` null, `reserved_float_centavos` 0;
    A's reserved float and available credit are back to their starting values; one release row; one status event whose note is `vehicle`.
  - Customer picks A again: refused, `This rider gave this errand back. Pick another one.`
  - B is picked, accepts, delivers and settles: B has hold, release and commission; A's balance is unchanged.
  - `rider_credit_summary()` as B shows the hold as held while B's job is active, even though A's was released.
  - Padeliver at `picking_up` can be released. `purchasing` and `in_transit` are refused; the errand is unchanged.
  - Another rider, the customer and `anon` are refused. An unknown reason is refused.
  - On release the customer gets one `rider_unavailable` push; the rider gets none.
- [ ] **Step 2:** Run `npx supabase test db` (local stack or CI). Expected: FAIL, function does not exist.
- [ ] **Step 3: Implement the migration:**
  - Replace the ledger index with a unique one on `(job_kind, job_id, rider_id, entry)`, same `where`.
  - `credit_release_job_hold` (from `20251204170000`, same signature): take the job's hold that has no release **by the same rider**.
  - `rider_credit_summary` and `admin_rider_credit_balances`: match a hold to its release by `rider_id` too.
  - `rider_release_errand`: lock the errand, check rider and status, `release_errand_float`, `credit_release_job_hold`,
    insert the release row, then set `awaiting_rider` and write the status event with the reason.
  - `customer_select_rider` (from `20251204170000`): refuse a rider with a release row for that errand.
  - `push_on_errand_change` (from `20251211090000`): `rider_unavailable` also for `confirmed` or `picking_up` → `awaiting_rider`.
  - Release table: RLS on; its rider can select their own rows; `service_role` can select; no client writes.
- [ ] **Step 4:** Run the SQL tests. Expected: PASS, `rider_credit`, `push_notifications` and `cancel_goods_cases` included. Commit.

### Task 4: Chat after a change of rider

**Files:** Modify the same migration; Test: `supabase/tests/rider_release.test.sql`

Message rows are already limited to sender and recipient, but `errand_threads` picks the **last message of the errand** for its
preview, so rider B would see the last line between A and the customer.

- [ ] **Step 1: Write the failing test.** A and the customer exchange messages, A releases, B accepts. As B, `errand_threads('rider')`
  returns the thread with `last_body` null and `unread` 0. As the customer, the thread still shows the last message. B can't select A's messages.
- [ ] **Step 2:** Run. Expected: FAIL on `last_body`.
- [ ] **Step 3:** In `errand_threads` (from `20251212090000`), limit the last-message lookup to rows where the caller is sender or recipient.
- [ ] **Step 4:** Run the SQL tests. Expected: PASS, `errand_chat` unchanged. Commit.

### Task 5: Only riders with a recent location

**Files:**
- Modify: the same migration; `packages/shared/src/config/pilot-bogo.ts`; `apps/mobile/src/lib/friendly-errors.ts` + test;
  `scripts/e2e/seed-devices.mjs`, `scripts/e2e/maestro-android.sh`
- Test: `supabase/tests/rider_freshness.test.sql`

**Interfaces:**
- Produces: `PHASE1_BOGO.riderLocationMaxAgeMinutes = 10`; `public.rider_location_is_fresh(p_at timestamptz) returns boolean` (internal)

- [ ] **Step 1: Write the failing tests.** Location 9 minutes old: listed by `match_riders_nearby` and can be picked.
  11 minutes old, or none: not listed, and `customer_select_rider` raises `rider location is out of date`. After `rider_update_location` the rider is listed again.
  Vitest: that error reads "That rider hasn't been active for a while. Please pick another one."
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Use the helper in `match_riders_nearby` (from `20251204170000`), `customer_select_rider` and `nearby_riders_preview`
  (same 10 minutes, now in one place). Leave `quote_rider_fees` at 5.
- [ ] **Step 4:** The nightly seeds the device rider before the emulator starts, so their location can pass 10 minutes before the
  first pick. Refresh it from the script just before each customer flow.
- [ ] **Step 5:** Run SQL tests, Vitest and `node scripts/e2e/flows/run.mjs`. Expected: PASS. Commit.

### Task 6: Rider and customer screens

**Files:**
- Modify: `packages/shared/src/domain/errand-transitions.ts` + test; `apps/mobile/src/lib/errands.ts`;
  `apps/mobile/src/features/rider/{ActiveJobCard,RiderJobsView,RiderHomeView}.tsx`; `apps/mobile/app/(rider)/(tabs)/jobs.tsx`
- Create: `apps/mobile/src/features/rider/ReleaseJobDialog.tsx` (modelled on `PinReportDialog.tsx`); `scripts/e2e/flows/rider-release.mjs`
- Modify: `apps/mobile/app/(customer)/request.tsx`; `apps/mobile/src/prototype/backend.ts`

**Interfaces:**
- Produces: `riderReleasable(status: ErrandStatus): boolean`; `RIDER_RELEASE_REASONS`;
  `releaseErrand(errandId: string, reason: RiderReleaseReason): Promise<{ error?: string }>`

- [ ] **Step 1: Failing tests:** `riderReleasable` is true only for `Confirmed` and `PickingUp`, checked over every `ErrandStatus`.
- [ ] **Step 2:** Implement. Job card: quiet button "Can't do this job?" → reason → confirm. While shopping or delivering the same spot
  reads "Problem with this job? Contact Norte" as plain text (Task 11 makes it a link).
- [ ] **Step 3:** Customer: on return to `awaiting_rider` the rider list reloads by itself with the notice "Your rider can't do this errand. Pick another one."
- [ ] **Step 4:** Rider Home while online: "Keep Norte open. After 10 minutes closed, customers can't pick you." The number comes from `PHASE1_BOGO`.
- [ ] **Step 5:** HTTP flow: A accepts and releases, B is picked and delivers, both riders' float and credit checked.
- [ ] **Step 6:** Run `pnpm test`, `pnpm typecheck`, `pnpm lint` and the flows. Run `rls-reviewer` on the migration. Commit, open PR 2.

---

## PR 3: The customer approves going over budget

### Task 7: The rule

**Files:** Create `packages/shared/src/domain/goods-budget.ts` + `goods-budget.test.ts`; export from the package index

**Interfaces:**
- Produces: `goodsLimitCentavos(budgetCentavos: number, approvedCentavos: number | null): number`;
  `needsBudgetApproval(input: { kind; settlementMode; totalCentavos; budgetCentavos; approvedCentavos }): boolean`

- [ ] **Step 1: Failing tests:** limit of `10000` is `11000`, of `10001` is `11002`, of `10000` with `15000` approved is `15000`, and of `10000`
  with `10500` approved is `11000`. Approval is needed at 11001, not at 11000. Never for Padeliver or `customer_paid_seller`.
- [ ] **Step 2:** Run, see FAIL. Implement with integer math (`Math.ceil(c * 110 / 100)`, taken from `floatReserveMultiplier`). PASS. Commit.

### Task 8: Requests in the database

**Files:**
- Create: `supabase/migrations/20251214090000_goods_budget_requests.sql`; Test: `supabase/tests/goods_budget.test.sql`
- Modify: `packages/shared/src/domain/push.ts` + test; `supabase/functions/send-push/push.ts` + test; permission tests

**Interfaces:**
- Table `errand_budget_requests`: `id, errand_id, rider_id, customer_id, requested_goods_centavos, budget_goods_centavos,
  service_fee_centavos, note (≤ 200), status ('pending' | 'approved' | 'declined' | 'replaced'), decided_by, decided_at, decision_note, created_at`;
  one `pending` per errand (partial unique index). RLS: its rider and its customer can select.
- `rider_request_budget(p_errand_id uuid, p_goods_centavos bigint, p_note text default null)` (client)
- `customer_answer_budget(p_request_id uuid, p_approve boolean)` (client)
- `admin_answer_budget(p_admin_id uuid, p_request_id uuid, p_approve boolean, p_note text)` (service; note of at least 10 characters)
- `errand_goods_limit_centavos(p_errand_id uuid) returns bigint` (internal)
- Push kinds `budget_request` (customer) and `budget_answer` (rider). No amounts in the push text.

- [ ] **Step 1: Write the failing tests:**
  - Budget 10000: receipt 11000 passes; 11001 raises `over_budget_needs_approval` and stores nothing.
  - Request 15000, approve: receipt 15000 passes, 15001 is refused. The door total uses the receipt.
  - Decline: the limit stays 11000 and a new request is allowed.
  - A second request marks the first `replaced`; answering the replaced one is refused.
  - Refused: a request outside `purchasing`, at or under the current limit, for Padeliver or `customer_paid_seller`, by another rider;
    a sixth request on one errand; an answer by another customer or after the errand left `purchasing`.
  - `service_fee_centavos` on the request equals the fee `rider_submit_receipt` then charges for that total.
  - New customer over ₱300: `over_new_customer_cap` is still raised first, then the budget check.
  - Each request and answer updates `errands.updated_at`, so the open screens on both sides refresh through the Realtime they already use.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. `rider_submit_receipt` starts from `20251206110000`, same five arguments. The request and answer functions lock
  the errand first, then the request. Extend `push_outbox_kind_check`, and point the `send-push` test at this migration.
- [ ] **Step 4:** Deliberate changes: receipts above 110% in `customer_over_cap_receipts`, `fare_guards_service_fee` and
  `scripts/e2e/flows/over-cap-receipt.mjs` now need an approved request first. Add that step, keep every assertion, log each in `TEST_CHANGES.md`.
- [ ] **Step 5:** Run the SQL tests and `pnpm test:functions`. Expected: PASS. Run `rls-reviewer`. Commit.

### Task 9: Screens for both sides and ops

**Files:**
- Create: `apps/mobile/src/lib/budget-requests.ts` + test; `apps/mobile/src/features/customer/BudgetRequestCard.tsx`;
  `apps/mobile/src/features/rider/BudgetRequestForm.tsx`; `apps/web-admin/src/lib/admin/budget-requests.ts`;
  `apps/web-admin/src/components/errands/budget-requests-table.tsx`; `scripts/e2e/flows/over-budget.mjs`
- Modify: `apps/mobile/app/(customer)/request.tsx`, `ErrandTracker.tsx`, `apps/mobile/app/(rider)/(tabs)/jobs.tsx`, `ActiveJobCard.tsx`,
  `apps/mobile/src/lib/rider-errors.ts`, `apps/mobile/src/prototype/backend.ts`, admin `errands/page.tsx` and `actions.ts`

- [ ] **Step 1: Failing tests:** `riderErrorKind("over_budget_needs_approval")` is `"over_budget"`; a request row maps to the view both sides use.
- [ ] **Step 2:** Rider, while shopping: "Costs more than the budget?" → new total → "Ask the customer". The card shows waiting, approved up to ₱X, or declined.
  The hint reads "Ask before you pay." Entering a receipt over the limit opens this form with the amount filled in, and keeps the photo.
- [ ] **Step 3:** Customer: a card above the tracker: "Your rider needs a bigger budget. Items: ₱650 (you set ₱500). Pay at the door: about ₱X."
  Buttons "Approve ₱650" and "Keep my budget". The door total uses `doorSettlementDueCentavos` with the request's service fee.
- [ ] **Step 4:** Admin Errands lists pending requests with both phone numbers, Approve / Decline and a required note.
- [ ] **Step 5:** HTTP flow: over-budget receipt refused → request → approve → receipt → settle. Run all checks. Commit, open PR 3.

---

## PR 4: A real way to reach Norte

### Task 10: Setting and admin form

**Files:** Create `supabase/migrations/20251215090000_support_contact.sql`, `supabase/tests/support_contact.test.sql`,
`apps/web-admin/src/components/settings/support-contact-form.tsx`; Modify admin `lib/admin/credit.ts`, settings `page.tsx` and `actions.ts`, permission tests

**Interfaces:**
- `payment_settings` gains `support_phone text`, `support_facebook_url text` (both nullable)
- `admin_set_support_contact(p_admin_id uuid, p_phone text, p_facebook_url text)` (service)
- `support_contact() returns table (phone text, facebook_url text)`: **the first function `anon` may call**; it returns these two values only

- [ ] **Step 1: Failing tests:** `anon` can call `support_contact()` and still can't read `payment_settings`; a phone must match `^09[0-9]{9}$`;
  a link must start with `https://www.facebook.com/`, `https://facebook.com/` or `https://m.me/`; blank clears a value; non-admins are refused.
- [ ] **Step 2:** Implement, with a `public` row in the permission matrix. Run SQL and admin tests. Run `rls-reviewer`. Commit.

### Task 11: In the app

**Files:** Create `apps/mobile/src/lib/support-contact.ts` + test, `apps/mobile/src/features/shared/ContactNorte.tsx`;
Modify `AccountCard.tsx`, `app/(auth)/verify.tsx`, `app/privacy.tsx`, `app/(rider)/onboarding/review.tsx`, `app/(rider)/credit.tsx`, `ActiveJobCard.tsx`, `ErrandTracker.tsx`

- [ ] **Step 1: Failing tests:** `supportActions({ phone: "09171234567", facebookUrl: null })` gives one action, `tel:+639171234567`;
  with both values it gives two, phone first; with neither it gives none.
- [ ] **Step 2:** Implement. With nothing set, no button shows. The last value is kept on the phone, so it works offline.
- [ ] **Step 3:** Show it on both Account screens, the code screen, the privacy notice, a suspended rider's review screen, Commission credit,
  and on the job and errand cards once the job can't be cancelled in the app.
- [ ] **Step 4:** Run all checks. Commit, open PR 4.

---

## Task 12: Prove it on two phones

- [ ] With the developer's yes: apply the three migrations to hosted, deploy `send-push`, redeploy admin, make a `preview` build.
- [ ] Two phones, two accounts, hosted:
  - Pabili from order to cash, with one over-budget approval and the receipt opened in admin.
  - Padeliver from order to cash (never run on hosted so far).
  - A rider gives a job back and a second rider finishes it. This needs a third account.
  - A rider closes Norte for 11 minutes and disappears from the list.
  - A push arrives on each side with the app closed. No phone is registered on hosted today, so sign in on both first.
- [ ] Update `PHASE1_STATUS.md`, `FEATURES.md`, `PAYMENTS.md`, `PHASE1_LOCKED.md`, `RISK_SCENARIOS.md`, `PILOT_CHECKLIST.md`, an ADR for decisions 1–4, and the WORKBOARD. Run `/handoff`.

## Only the developer can do these

- SMS: Semaphore credits and an approved sender name (F1.1). Until then real numbers can't sign in.
- Hosted settings: minimum online credit is ₱10 but locked at ₱200. Check the GCash account is Norte's own.
- Confirm the fares. ₱5 + ₱2/km is locked, but a 2.5 km trip costs ₱6, and "any nearby store" costs ₱55.
- A support phone number or Facebook page for Task 10, and the final privacy notice text.

## Not in this plan

Fastest rider (F2.8), background GPS (F5.3), ratings (F7.3), online payment, the real store list (F2.7), cancel by agreement (ADR-038),
account deletion, ID-photo cleanup, a store build profile and crash reporting.
