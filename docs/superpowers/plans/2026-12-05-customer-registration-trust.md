# Customer Registration and Trust Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Customers give a name and privacy consent at sign-up; new customers can put at most ₱300 of rider cash at risk until 2 errands are delivered (with "I'll pay the store myself" above that); riders see a customer's track record; ops can suspend customers and mark no-shows.

**Architecture:** Every rule lives in Postgres behind SECURITY DEFINER RPCs (ADR-016), with thresholds in the ops-editable `payment_settings` row. `@norte/shared` holds the defaults, the privacy version and pure helpers the apps use for hints and labels. Mobile and web-admin only call RPCs and render.

**Tech Stack:** Supabase Postgres + pgTAP (`supabase/tests/*.test.sql`), `@norte/shared` (TypeScript + Vitest), Expo Router app (`apps/mobile`), Next.js 15 admin (`apps/web-admin`).

**Spec:** `docs/superpowers/specs/2026-12-05-customer-registration-trust-design.md` (approved 2026-12-05)

## Global Constraints

- Money in **centavos** (`bigint`) in SQL and RPC payloads; pesos only in UI (`docs/DATABASE.md`).
- Trust and money state change only through SECURITY DEFINER RPCs with `set search_path = ''`; no client table writes (ADR-016). `admin_*` RPCs take `p_admin_id uuid`, are granted to `service_role` only, and are called from web-admin server code via `createServiceClient()` (pattern: `admin_resolve_cancel_case`).
- Defaults: starter cap **₱300** (`30000`), until **2** delivered errands, wrong-pin flag **2** reports. No magic numbers in UI: read `payment_settings` or `PHASE1_BOGO`.
- Name: **2–60 characters after trimming**. Suspend reason: **≥ 10 characters**.
- Copy (exact):
  - Name helper: "Riders see this when they deliver to you."
  - Consent: "I agree to the Norte privacy notice"
  - Suspended: "Your account is on hold. Contact Norte support."
  - Cap refusal: "New customers can order up to ₱300 of items with cash on delivery until 2 errands are delivered. Choose 'I'll pay the store myself' to order more." (₱ and count come from settings)
  - Form hint: "Up to ₱300 with cash on delivery for your first 2 errands"
  - Payment choices: "Rider pays, I pay the rider" / "I'll pay the store myself"
  - Rider job card: "New customer: spend up to ₱300"
  - Over-cap receipt confirm: "This is over the ₱300 limit for a new customer. If the customer doesn't pay, Norte can't cover the difference."
  - Admin case question: "Was this the customer's fault? (no-show, fake order)"
  - Track record: "New customer" / "N delivered" / "· N no-shows"
- Existing tests are never edited unless behaviour deliberately changed; log any such edit in `docs/team/TEST_CHANGES.md` (ADR-012). Run `pnpm check:tests` before each commit that touches tests.
- New migrations go after head `20251205090000_padeliver_seller_proof.sql`; one feature per file.
- Work on branch `feat/F1.2-customer-trust` from `origin/staging`; claim it on `docs/team/WORKBOARD.md` first.

## Review Focus

1. **Exactly at the cap:** a budget of exactly ₱300 is allowed; only `> cap` is refused (Task 3 test `cap_allows_exact_cap`).
2. **Cancelled errands aren't "delivered":** a customer with 2 cancelled and 0 delivered errands is still new (Task 3 test `cap_ignores_cancelled_errands`).
3. **Ops changes the cap mid-errand:** an errand keeps the `goods_cap_centavos` it was created with; receipts are checked against that, not the new setting (Task 4 test `receipt_uses_cap_recorded_on_errand`).
4. **Suspended with a live errand:** the rider can still advance and settle an errand that was confirmed before the suspension (Task 2 test `suspended_customer_errand_still_settles`).
5. **Rider account opening the customer app:** consent-only Name step, no redirect loop once consent is saved (Task 6 test `needsProfileStep` cases for a named rider account).

---

### Task 1: Shared customer-trust domain

**Files:**
- Create: `packages/shared/src/domain/customer-trust.ts`
- Create: `packages/shared/src/domain/customer-trust.test.ts`
- Modify: `packages/shared/src/index.ts` (export the new module)
- Modify: `packages/shared/src/config/pilot-bogo.ts` (add defaults next to `wrongPinFlagReports`)
- Modify: `packages/shared/src/domain/proof.ts:63` (optional threshold param)

**Interfaces:**
- Produces:
  - `CUSTOMER_PRIVACY_VERSION = "2026-12-05"`
  - `CUSTOMER_PRIVACY_NOTICE: string` — a short draft (what is collected: phone, name, places, errands; why; who sees it: picked riders and ops; how to ask for deletion) marked as a draft in a code comment; the final text is a launch blocker in `COMPLIANCE.md`
  - `PHASE1_BOGO.newCustomerGoodsCapPhp = 300`, `PHASE1_BOGO.newCustomerUntilDelivered = 2`
  - `type CustomerTrustSettings = { goodsCapCentavos: number; untilDelivered: number }`
  - `newCustomerGoodsLimit(deliveredCount: number, s: CustomerTrustSettings): number | null` — cap in centavos while `deliveredCount < s.untilDelivered`, else `null`
  - `type CustomerTrackRecord = { deliveredCount: number; atFaultCancelCount: number; wrongPinReports: number }`
  - `trackRecordLabel(r: CustomerTrackRecord): { text: string; warning: string | null }`
  - `validateCustomerName(raw: string): { ok: true; name: string } | { ok: false; error: string }`
  - `customerNeedsPinReview(reportCount: number, threshold = PHASE1_BOGO.wrongPinFlagReports): boolean`

- [ ] **Step 1: Write the failing tests** in `customer-trust.test.ts`:
  - `newCustomerGoodsLimit(0, {goodsCapCentavos: 30000, untilDelivered: 2})` → `30000`; `(1, …)` → `30000`; `(2, …)` → `null`; `untilDelivered: 0` → `null` for 0 delivered.
  - `trackRecordLabel({deliveredCount: 0, atFaultCancelCount: 0, wrongPinReports: 0})` → `{text: "New customer", warning: null}`; `deliveredCount: 5` → `"5 delivered"`; `deliveredCount: 1` → `"1 delivered"`; `atFaultCancelCount: 2` → `warning: "· 2 no-shows"`, `1` → `"· 1 no-show"`.
  - `validateCustomerName("  Ana  ")` → `{ok: true, name: "Ana"}`; `"A"` → not ok; `"   "` → not ok; 61 chars → not ok; 60 chars → ok.
  - `PHASE1_BOGO.newCustomerGoodsCapPhp` is `300`, `newCustomerUntilDelivered` is `2`.
  - `customerNeedsPinReview(3, 4)` → `false`; `customerNeedsPinReview(2)` → `true` (existing default unchanged).
- [ ] **Step 2: Run** `pnpm --filter @norte/shared test customer-trust` — expect FAIL (module not found).
- [ ] **Step 3: Implement** the module and config entries with the signatures above.
- [ ] **Step 4: Run** `pnpm --filter @norte/shared test` and `pnpm check:tests` — expect all PASS, existing `proof.test.ts` untouched.
- [ ] **Step 5: Commit** `feat(shared): customer trust defaults, limits and labels (F1.2)`

### Task 2: Migration — customer profile, consent, status

**Files:**
- Create: `supabase/migrations/20251206090000_customer_profile_trust.sql`
- Create: `supabase/tests/customer_profile_trust.test.sql`

**Interfaces:**
- Consumes: `CUSTOMER_PRIVACY_VERSION` value `'2026-12-05'` (mirrored as a SQL literal, comment pointing at the shared constant, as `KYC_CONSENT_VERSION` is mirrored).
- Produces:
  - `profiles.customer_status text not null default 'active' check (customer_status in ('active','suspended'))`, `profiles.customer_privacy_accepted_at timestamptz`, `profiles.customer_privacy_version text`; these columns are **not** in the `grant update (...)` list.
  - `public.customer_complete_profile(p_display_name text, p_privacy_version text) returns public.profiles` — authenticated; `p_display_name` null = keep current name; trims and requires 2–60 chars when given; refuses a version ≠ `'2026-12-05'` with "Please accept the latest privacy notice."; sets accepted-at/version.
  - `public.customer_status_events (id, customer_id, from_status, to_status, reason, admin_id, created_at)` — RLS on, no client policies.
  - `public.admin_set_customer_status(p_admin_id uuid, p_customer_id uuid, p_status text, p_reason text) returns public.profiles` — service_role only; reason ≥ 10 chars for `suspended`; logs an event.

- [ ] **Step 1: Write failing pgTAP tests** (file header like `supabase/tests/cancel_goods_cases.test.sql`): `complete_profile_sets_name_and_consent`, `complete_profile_rejects_short_name` (`' A '`), `complete_profile_rejects_old_version`, `complete_profile_keeps_name_when_null`, `client_cannot_update_customer_status` (direct `update profiles` as authenticated fails), `admin_set_status_requires_reason`, `admin_set_status_logs_event`, `admin_set_status_not_callable_by_authenticated`.
- [ ] **Step 2: Run** `pnpm test:db:hosted` (or `npx supabase test db`) — expect the new file to FAIL.
- [ ] **Step 3: Write the migration.**
- [ ] **Step 4: Run** the DB tests — all PASS, other files unchanged.
- [ ] **Step 5: Commit** `feat(db): customer name, privacy consent and status (F1.2)`

(Task 3 adds `suspended_customer_errand_still_settles` once errand creation checks status.)

### Task 3: Migration — starter cap, suspension gate, settings

**Files:**
- Create: `supabase/migrations/20251206100000_customer_starter_cap.sql`
- Create: `supabase/tests/customer_starter_cap.test.sql`

**Interfaces:**
- Consumes: Task 2 columns.
- Produces:
  - `payment_settings.new_customer_goods_cap_centavos bigint not null default 30000 check (>= 0)`, `payment_settings.new_customer_until_delivered int not null default 2 check (between 0 and 50)`, `payment_settings.wrong_pin_flag_reports int not null default 2 check (between 1 and 50)`.
  - `public.admin_set_customer_trust_settings(p_admin_id uuid, p_goods_cap_centavos bigint, p_until_delivered int, p_wrong_pin_flag_reports int) returns public.payment_settings` — service_role only (separate from `admin_set_payment_settings` so its signature and callers stay unchanged).
  - `errands.goods_cap_centavos bigint` (null = no cap applied).
  - Internal `public.customer_order_gate(p_customer_id uuid, p_kind text, p_settlement_mode text, p_goods_centavos bigint) returns bigint` — raises the suspended or cap message; returns the cap to record (or null). `revoke all … from public, anon, authenticated`.
  - `create_errand` and `create_errand_v2` (re-created with **unchanged signatures**) call the gate before insert and store `goods_cap_centavos`.
  - Cap counted as: `count(*) from errands where customer_id = p and status = 'delivered'`.

- [ ] **Step 1: Write failing pgTAP tests:** `cap_refuses_over_cap_cod_pabili` (₱301 budget, 0 delivered → error text contains "up to ₱300"), `cap_allows_exact_cap`, `cap_records_goods_cap_on_errand`, `cap_ignores_cancelled_errands`, `cap_lifted_after_two_delivered`, `cap_skips_customer_paid_seller`, `cap_skips_padeliver`, `cap_follows_settings_change`, `suspended_customer_cannot_create`, `suspended_customer_errand_still_settles` (errand confirmed before suspension advances to delivered and settles), `trust_settings_admin_only`.
- [ ] **Step 2: Run** DB tests — new file FAILS.
- [ ] **Step 3: Write the migration** (copy the current bodies of `create_errand` from `20251127160000_errands_core.sql` as amended by later migrations, and `create_errand_v2` from `20251204180000_fare_guards_service_fee.sql:355`; add only the gate call and the column).
- [ ] **Step 4: Run** all DB tests — PASS, including the existing `errand_lifecycle`, `fare_guards_service_fee` and `padeliver` files (their customers order under ₱300 or not COD; if one fails, raise its fixture customer's delivered count in that test via a fixture insert and log it in `TEST_CHANGES.md`).
- [ ] **Step 5: Commit** `feat(db): starter cap on rider-fronted Pabili and customer suspension gate`

### Task 4: Migration — over-cap receipts

**Files:**
- Create: `supabase/migrations/20251206110000_customer_over_cap_receipts.sql`
- Create: `supabase/tests/customer_over_cap_receipts.test.sql`
- Modify: `apps/mobile/src/lib/errand-receipts.ts:122` (pass the new flag)

**Interfaces:**
- Consumes: `errands.goods_cap_centavos` (Task 3).
- Produces:
  - `errands.receipt_over_cap_confirmed_at timestamptz`.
  - `public.rider_submit_receipt(p_errand_id uuid, p_storage_path text, p_mime_type text, p_goods_total_centavos bigint, p_confirm_over_cap boolean default false) returns public.errands` — drop the 4-arg version first; when `goods_cap_centavos is not null and p_goods_total_centavos > goods_cap_centavos`: without the flag raise `'over_new_customer_cap'` (errcode `P0001`, message starts with that token so the app can match it); with the flag store `receipt_over_cap_confirmed_at = now()`.
  - Mobile: `submitReceipt(…, { confirmOverCap?: boolean })` passes `p_confirm_over_cap`.

- [ ] **Step 1: Write failing pgTAP tests:** `receipt_under_cap_ok`, `receipt_over_cap_needs_confirm`, `receipt_over_cap_confirmed_is_stamped`, `receipt_no_cap_errand_unchanged`, `receipt_uses_cap_recorded_on_errand` (raise the setting after creation; check still uses the recorded cap).
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Write the migration**; update the mobile call.
- [ ] **Step 4: Run** DB tests + `pnpm --filter @norte/mobile typecheck` — PASS.
- [ ] **Step 5: Commit** `feat(db): riders confirm receipts over a new customer's limit`

### Task 5: Migration — no-shows and rider-visible track record

**Files:**
- Create: `supabase/migrations/20251206120000_customer_track_record.sql`
- Create: `supabase/tests/customer_track_record.test.sql`

**Interfaces:**
- Produces:
  - `errand_cancel_cases.customer_at_fault boolean` (null until resolved).
  - `public.admin_resolve_cancel_case(p_admin_id uuid, p_case_id uuid, p_outcome text, p_paid_back_centavos bigint, p_note text, p_customer_at_fault boolean)` — drop the 5-arg version; `p_customer_at_fault` required (not null) when resolving.
  - `public.customer_track_record(p_customer_id uuid) returns table (delivered_count int, at_fault_cancel_count int, wrong_pin_reports int)` — internal, revoked from clients.
  - `public.rider_errand_customer(p_errand_id uuid) returns table (display_name text, delivered_count int, at_fault_cancel_count int)` — authenticated; returns a row only when `auth.uid()` is the errand's `rider_id` (picked or confirmed); empty otherwise. Comment: extend to live `job_offers` when F2.8 lands.
  - `public.admin_customers(p_admin_id uuid) returns table (id uuid, display_name text, phone text, created_at timestamptz, customer_status text, delivered_count int, at_fault_cancel_count int, wrong_pin_reports int)` — service_role only; customers = profiles with at least one errand or role `customer`.

- [ ] **Step 1: Write failing pgTAP tests:** `only_at_fault_cases_count`, `rider_drop_not_counted_by_default` (case resolved with `false`), `resolve_requires_fault_answer`, `rider_sees_customer_when_picked`, `other_rider_sees_nothing`, `customer_cannot_call_track_record`, `admin_customers_lists_counts`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Write the migration.** The existing `cancel_goods_cases.test.sql` calls the 5-arg resolve: update those calls to pass `false`, and log the edit in `docs/team/TEST_CHANGES.md` (behaviour deliberately changed).
- [ ] **Step 4: Run** all DB tests — PASS.
- [ ] **Step 5: Commit** `feat(db): no-show marking and the customer track record for riders and ops`

### Task 6: Mobile — Name step, consent, Account edit

**Files:**
- Create: `apps/mobile/src/lib/customer-profile.ts`, `apps/mobile/src/lib/customer-profile.test.ts`
- Create: `apps/mobile/app/(auth)/name.tsx`, `apps/mobile/app/privacy.tsx`
- Modify: `apps/mobile/app/(auth)/verify.tsx` (go to `/(auth)/name` instead of `/(auth)/location`), `apps/mobile/app/index.tsx` (profile-step redirect before the place check), `apps/mobile/app/(customer)/(tabs)/account.tsx` (name + Edit), `apps/mobile/src/lib/auth-context.tsx` (expose `display_name`, `customer_privacy_version`)

**Interfaces:**
- Consumes: `validateCustomerName`, `CUSTOMER_PRIVACY_VERSION` (Task 1); `customer_complete_profile` (Task 2).
- Produces:
  - `needsProfileStep(p: { displayName: string; privacyVersion: string | null }): { name: boolean; consent: boolean }` — `name` when `displayName.trim() === ""`, `consent` when `privacyVersion !== CUSTOMER_PRIVACY_VERSION`.
  - `completeCustomerProfile(input: { displayName: string | null }): Promise<void>` — always sends `CUSTOMER_PRIVACY_VERSION`.

- [ ] **Step 1: Write failing Vitest cases** for `needsProfileStep`: new customer → both true; named rider account with no consent → `{name: false, consent: true}`; after consent → both false; old version → consent true.
- [ ] **Step 2: Run** `pnpm --filter @norte/mobile test customer-profile` — FAIL.
- [ ] **Step 3: Implement** the helper, the screen (name field hidden when `name` is false; Continue disabled until the box is ticked and the name validates; consent link opens the in-app screen `app/privacy.tsx`, which renders `CUSTOMER_PRIVACY_NOTICE` from Task 1), the redirect and the Account edit (edit sends only the name, no consent re-ask).
- [ ] **Step 4: Run** mobile tests + typecheck; then `live:customer` with a fresh phone: Phone → Code → Name → Place; reopen the app — no Name step.
- [ ] **Step 5: Commit** `feat(mobile): customer name and privacy consent at sign-up (F1.2)`

### Task 7: Mobile — payment choice and cap hint on Pabili

**Files:**
- Create: `apps/mobile/src/lib/customer-trust.ts`
- Modify: `apps/mobile/app/(customer)/request.tsx:427` (replace the fixed `resolveSettlementMode` call), `apps/mobile/src/lib/errands.ts:159` (`createPabiliErrand` takes `settlementMode`)
- Test: `apps/mobile/src/lib/customer-trust.test.ts`

**Interfaces:**
- Consumes: `newCustomerGoodsLimit` (Task 1); `payment_settings` columns (Task 3).
- Produces:
  - `fetchCustomerTrust(customerId: string): Promise<{ settings: CustomerTrustSettings; deliveredCount: number }>` — selects `payment_settings` and counts own delivered errands (RLS already allows reading own errands).
  - `defaultPaymentChoice(budgetCentavos: number, limit: number | null): "rider_fronts_cod" | "customer_paid_seller"` — `customer_paid_seller` only when `limit !== null && budgetCentavos > limit`.

- [ ] **Step 1: Failing tests** for `defaultPaymentChoice`: at limit → COD, limit+1 → seller, `null` limit → COD.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement**; the form shows the two choices (exact copy above), the hint under the budget when `limit !== null`, pre-selects via `defaultPaymentChoice` when the budget changes (the customer can switch back; the server refusal is shown through `friendly-errors.ts`). The seller-proof upload already shows for `customer_paid_seller`.
- [ ] **Step 4: Run** mobile tests + typecheck; on `live:customer` as a new customer: ₱301 budget pre-selects "I'll pay the store myself"; switching to COD and ordering shows the server message.
- [ ] **Step 5: Commit** `feat(mobile): pay-the-store choice and new-customer limit on Pabili (F2.4 partial)`

### Task 8: Mobile — rider sees the customer, over-cap receipt confirm

**Files:**
- Create: `apps/mobile/src/features/rider/CustomerLine.tsx`
- Modify: `apps/mobile/src/features/rider/IncomingJobCard.tsx`, `ActiveJobCard.tsx`, the receipt submit flow that calls `submitReceipt` (`apps/mobile/src/lib/errand-receipts.ts` caller), `apps/mobile/src/lib/rider-errors.ts` (map `over_new_customer_cap`)
- Test: `apps/mobile/src/lib/rider-errors.test.ts` (new case only)

**Interfaces:**
- Consumes: `rider_errand_customer` (Task 5), `trackRecordLabel` (Task 1), `errands.goods_cap_centavos` (Task 3), `submitReceipt(..., { confirmOverCap })` (Task 4).
- Produces: `fetchErrandCustomer(errandId: string): Promise<{ displayName: string; record: CustomerTrackRecord } | null>` in `apps/mobile/src/lib/errands.ts`; `goodsCapCentavos: number | null` on `ErrandRow` via `mapErrand`.

- [ ] **Step 1: Failing test:** `rider-errors` maps `over_new_customer_cap` to an "over limit" kind.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** `CustomerLine` (name + label, warning in the warning text token), show it on both cards, the "New customer: spend up to ₱N" line when `goodsCapCentavos` is set, and on receipt submit: if the total is over the cap, show the confirm dialog (`confirm.ts`) before sending with `confirmOverCap: true`.
- [ ] **Step 4: Run** tests + typecheck; on `live:rider` with a new customer's ₱300 errand, a ₱350 receipt asks to confirm, then goes through.
- [ ] **Step 5: Commit** `feat(mobile): riders see the customer's record and confirm over-limit receipts`

### Task 9: Web-admin — Customers page, suspend, settings, no-show question

**Files:**
- Create: `apps/web-admin/src/app/(admin)/customers/page.tsx`, `loading.tsx`, `actions.ts`
- Create: `apps/web-admin/src/lib/admin/customers.ts`, `apps/web-admin/src/components/customers/customer-status-control.tsx`
- Modify: `apps/web-admin/src/components/admin/sidebar.tsx` (nav item under Operations), `apps/web-admin/src/components/admin/route-skeletons.tsx` (skeleton), `apps/web-admin/src/lib/admin/errands.ts:160` + its form (customer-fault question, required), `apps/web-admin/src/lib/admin/pin-reports.ts:107` (threshold from settings), `apps/web-admin/src/app/(admin)/settings/page.tsx` + `apps/web-admin/src/lib/admin/credit.ts` (three trust numbers via `admin_set_customer_trust_settings`)
- Test: `apps/web-admin/src/lib/admin/customers.test.ts`

**Interfaces:**
- Consumes: `admin_customers`, `admin_set_customer_status` (Tasks 2, 5), `admin_set_customer_trust_settings` (Task 3), new `admin_resolve_cancel_case` signature (Task 5), `customerNeedsPinReview(count, threshold)` (Task 1).
- Produces: `fetchCustomers(): Promise<CustomerRow[]>`, `setCustomerStatus(customerId, status, reason)`; `CustomerRow = { id; name; phone; joinedAt; status; delivered; noShows; wrongPins; flagged }`; pure `mapCustomerRow(raw, threshold): CustomerRow`.

- [ ] **Step 1: Failing test** for `mapCustomerRow`: `flagged` true at `wrongPins >= threshold`, empty name shown as "No name yet".
- [ ] **Step 2: Run** `pnpm --filter @norte/web-admin test` — FAIL.
- [ ] **Step 3: Implement** the page with the graphite `AdminHeader` and stats (Customers, Suspended, No-shows), the table, Suspend/Reinstate (reason ≥ 10 chars, mirrors `rider-status-control.tsx`), the settings fields and the required fault question on resolving a case; links from cases and pin rows to `/customers?highlight=<id>`; an "Over new-customer limit" badge on errands and cases whose errand has `receipt_over_cap_confirmed_at` (select the column in `fetchRecentErrands` / `fetchOpenCancelCases`).
- [ ] **Step 4: Run** web-admin tests + `pnpm typecheck`; in the browser pane: suspend a test customer with a reason, see the event; resolve a case with the fault answer.
- [ ] **Step 5: Commit** `feat(admin): customers page, suspend, trust settings and no-show marking`

### Task 10: Docs and push to hosted

**Files:**
- Modify: `docs/DECISIONS.md` (ADR-033 customer trust), `docs/PHASE1_LOCKED.md`, `docs/PAYMENTS.md`, `docs/DATABASE.md`, `docs/PHASE1_STATUS.md`, `docs/FEATURES.md` (F1.2, F2.4 partial, new row F1.11 "Customer trust: starter cap, track record, suspend"), `docs/COMPLIANCE.md` (consent captured; privacy notice text = launch blocker), `AGENTS.md` repo-map migration head and count, `docs/team/WORKBOARD.md`.

- [ ] **Step 1:** Update the docs to match what was built (run `/doc-sync` or the `doc-drift-auditor` agent to check).
- [ ] **Step 2:** Run the `rls-reviewer` agent on the four migrations; fix findings.
- [ ] **Step 3:** `pnpm typecheck && pnpm test && pnpm check:tests && pnpm test:db:hosted` — all PASS.
- [ ] **Step 4:** Commit `docs: customer trust (ADR-033), status and locked numbers`; open the PR to `staging`. Apply migrations to hosted (`npx supabase db push --linked`) only after the PR is approved.
