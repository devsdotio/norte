# Xendit rider top-ups — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to
> implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Riders buy commission credit by paying GCash through Xendit. Credit is added only after Norte confirms the
payment with Xendit, exactly once. A sweep and a daily reconciliation catch anything missed, and the manual GCash path
stays as an ops-switched fallback in which ops enters the verified amount.

**Architecture:** Three Deno Edge Functions hold every Xendit call and secret:
- `xendit-topup` starts a payment;
- `xendit-webhook` takes Xendit's notifications;
- `xendit-reconcile` runs the sweep and the daily reconciliation.

They hand Postgres only values fetched from Xendit. Postgres changes trust and money state only through SECURITY
DEFINER RPCs (ADR-016). The existing unique index `rider_credit_ledger_topup_idx` (one `topup` ledger row per
`topup_id`) is the exactly-once guarantee. pg_cron + pg_net call the reconcile function, as `push_dispatch` calls
`send-push`.

**Tech Stack:** Supabase Postgres (plpgsql, pgTAP, pg_cron, pg_net), Deno Edge Functions (no dependencies, tested with
`node --test`), Expo React Native (`apps/mobile`), Next.js (`apps/web-admin`), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-23-xendit-topups-design.md` (approved 2026-12-23). Read it with this plan.

## Global Constraints

- Branches start from `origin/staging`, and every PR uses `--base staging` (ADR-052). One PR per task group (see the
  end).
- Money is `bigint` centavos everywhere except the Xendit wire format, which is pesos (`request_amount`).
- The fee is **Norte's cost**: credit = the requested amount; `fee_centavos` is recorded, never deducted.
- Limits come from `payment_settings` (`topup_min_centavos` / `topup_max_centavos`; ₱100–₱5,000 today). The
  "at most 3 waiting" rule counts **manual pending only**, plus one unpaid Xendit payment per rider at a time.
- Statuses: `pending`, `approved`, `rejected`, `expired`, `failed`, `cancelled`, `review`.
- Every SECURITY DEFINER function:
  - has `set search_path = ''`;
  - revokes from `public, anon, authenticated`, then grants explicitly;
  - gets an entry in `supabase/tests/permission_matrix.test.sql`.
- Each new raised message gets friendly copy in `apps/mobile/src/lib/rider-errors.ts` (rider) or
  `apps/web-admin/src/lib/friendly-error.ts` (admin).
- Edge Functions:
  - `index.ts` only wires `Deno.env` and `fetch`;
  - logic lives in a tested module;
  - every outside call uses `AbortSignal.timeout(10_000)`;
  - token comparison is constant-time;
  - log no phone numbers, tokens or payloads.
- Secrets live only in Supabase secrets: `XENDIT_SECRET_KEY`, `XENDIT_WEBHOOK_TOKEN`, `XENDIT_MODE` (`test` | `live`,
  must match the key prefix `xnd_development_` / `xnd_production_`), `RECONCILE_SECRET`.
- Scripted SQL edits: keep `$$` balanced (`grep -c '\$\$'` before committing). In a JS `String.replace`, `$$` turns
  into `$`.
- Before each PR:
  - `pnpm verify`;
  - for SQL: `node scripts/test-db-hosted.mjs --with-migration <file> <tests>`, with the developer's OK for `--yes`;
  - the `rls-reviewer` subagent on each migration.

## Review Focus

1. **Xendit says paid while the row is `cancelled` or `expired`:** credit it anyway (the money was received). Test in
   Task 3.
2. **A notification for an id Norte doesn't know** (another integration on the same Xendit account, or a forged id
   with a leaked token): answer 200, store it, credit nothing. Test in Task 6.
3. **A payment confirmed with a different amount, currency or `reference_id`:** status `review`, no credit, and the
   rider is not blocked. Test in Task 3.
4. **A rider taps Pay again while an unpaid payment is open:**
   - same amount: the same checkout reopens;
   - another amount: the old one ends `cancelled` and a new one is created;
   - there is never a second unpaid row.

   Test in Task 3.
5. **Peso conversion at the edges** (₱100.00, ₱4,999.99, ₱5,000): exact centavos both ways; never `0.1 + 0.2`-style
   drift. Test in Task 4.

---

## File structure

| Path | Responsibility |
|---|---|
| `supabase/migrations/20260104090000_topup_methods.sql` | Top-up columns and statuses, the webhook inbox, reconciliation tables, the `payment_settings` switches, `xendit_settings`, the manual verified-amount change |
| `supabase/migrations/20260104100000_xendit_topup_rpcs.sql` | Xendit RPCs (start, attach, cancel, record webhook, settle, resolve, reconciliation writes) |
| `supabase/migrations/20260104110000_xendit_cron.sql` | `xendit_reconcile_dispatch()` + cron jobs |
| `supabase/functions/_shared/xendit.ts` (+ `.test.ts`) | Xendit HTTP client, peso conversion, key/mode check |
| `supabase/functions/xendit-topup/{index,topup,topup.test}.ts` | Start a payment |
| `supabase/functions/xendit-webhook/{index,webhook,webhook.test}.ts` | Notification inbox + settle |
| `supabase/functions/xendit-reconcile/{index,reconcile,reconcile.test}.ts` | Sweep + daily reconciliation |
| `supabase/tests/xendit_topups.test.sql` | pgTAP for both migrations |
| `apps/mobile/src/lib/rider-credit.ts` | Start/cancel/poll a Xendit top-up |
| `apps/mobile/app/(rider)/credit.tsx` | Pay with GCash UI + statuses |
| `apps/web-admin/src/app/pay/return/page.tsx` | Public bounce back into the app |
| `apps/web-admin/src/app/(admin)/topups/*`, `src/components/credit/*`, `src/lib/admin/credit.ts` | Xendit list, Needs attention, the verified-amount field |
| `docs/DECISIONS.md` (ADR-053), `docs/PAYMENTS.md`, `docs/PHASE1_LOCKED.md`, `docs/DATABASE.md`, `docs/COMPLIANCE.md`, `README.md` | Docs |

---

### Task 1: Confirm the Xendit account and record fixtures

No product code. This is the gate the spec puts first.

**Files:**
- Create: `supabase/functions/_shared/fixtures/xendit/{payment_request_created,payment_request_succeeded,payment_capture_webhook,payment_request_expiry_webhook,transactions_page}.json`

**Interfaces:** Produces the fixture files Tasks 4–7 load in their tests.

- [ ] **Step 1:** In Xendit **test mode**, with a `xnd_development_` key, create one GCash payment request with
  `POST /v3/payment_requests` (body as in the spec), and complete it in Xendit's test checkout.
- [ ] **Step 2:** Capture the webhook that test mode sends (`payment.capture`) and one `payment_request.expiry` (from
  a second request left to expire), then call `GET /v3/payment_requests/{id}` and `GET /transactions?types=PAYMENT`.
- [ ] **Step 3:** Save the five responses as fixtures, with ids kept and any names or phone numbers replaced by
  `"REDACTED"`.
- [ ] **Step 4:** Confirm each of these, and record it in the PR description:
  - the webhook carries `x-callback-token`;
  - the payload's `data` has `payment_request_id` and `reference_id`;
  - the fetched request has `status` (`SUCCEEDED` / `FAILED` / `EXPIRED` / `PENDING`), `request_amount`, `currency`
    and `reference_id`;
  - each transaction has `product_data.payment_request_id`, `amount` and `fee`.

  **If any of these is missing** (the account is on the older eWallet Charges API), stop. Only
  `_shared/xendit.ts` and the column name `xendit_payment_request_id` change, and the developer decides.
- [ ] **Step 5:** Commit: `test(F6.3): Xendit test-mode fixtures`.

---

### Task 2: Top-up methods, statuses and manual verified amount (SQL + admin field)

**Files:**
- Create: `supabase/migrations/20260104090000_topup_methods.sql`
- Create: `supabase/tests/xendit_topups.test.sql` (this task's section)
- Modify: `supabase/tests/permission_matrix.test.sql`
- Modify: `apps/web-admin/src/lib/admin/credit.ts` (`reviewTopup`)
- Modify: `apps/web-admin/src/app/(admin)/topups/actions.ts`
- Modify: `apps/web-admin/src/components/credit/topup-review-control.tsx`
- Modify: `apps/web-admin/src/lib/friendly-error.ts`

**Interfaces — Produces:**
- `rider_credit_topups` new columns:
  - `method text not null default 'gcash_manual' check (method in ('gcash_manual','xendit'))`
  - `xendit_reference_id text unique`
  - `xendit_payment_request_id text unique`
  - `checkout_url text`
  - `expires_at timestamptz`
  - `paid_at timestamptz`
  - `paid_amount_centavos bigint check (> 0)`
  - `paid_currency text`
  - `fee_centavos bigint check (>= 0)`
  - `flag text check (char_length <= 200)`
  - `resolved_note text`
- `gcash_reference` is nullable, and `check ((method = 'gcash_manual') = (gcash_reference is not null))`.
- Status check: the 7 statuses. A rewritten shape constraint `rider_credit_topups_review_shape`:
  - manual: `approved` / `rejected` need a reviewer, as today;
  - xendit: `approved` needs `paid_at`; `review` needs `flag`; `rejected` (closing a review) needs a reviewer and a
    note.
- Partial unique index `rider_credit_topups_one_open_xendit` on `(rider_id) where method = 'xendit' and status = 'pending'`.
- Tables:
  - `payment_webhook_events (id bigint identity, provider text, event text, dedupe_key text, payload jsonb, received_at, processed_at, outcome text, error text, unique (provider, dedupe_key))`;
  - `xendit_reconciliation_runs (id uuid, kind text check in ('sweep','daily'), period_start, period_end, checked int, mismatches int, started_at, finished_at, error text)`;
  - `xendit_reconciliation_items (id uuid, run_id, kind text check in ('xendit_paid_not_credited','credited_not_paid','amount_mismatch','reversed','open_review'), payment_request_id text, topup_id uuid, xendit_amount_centavos bigint, norte_amount_centavos bigint, resolved_by, resolved_at, note)`, unique `(kind, payment_request_id)` where unresolved.

  RLS is on for all three, with no app grants; `service_role` gets select only (writes go through RPCs).
- `payment_settings` new columns:
  - `xendit_topups_enabled boolean not null default false`
  - `manual_topups_enabled boolean not null default true`
  - `xendit_payment_expiry_minutes int not null default 30 check (between 10 and 1440)`

  `admin_set_payment_settings` (latest definition) is extended with these three as **trailing optional** parameters,
  so existing calls keep working.
- `xendit_settings (id boolean primary key default true check (id), function_url text, auth_secret text)`: RLS on and
  revoked from everyone, like `push_settings`.
- `admin_review_topup(p_admin_id uuid, p_topup_id uuid, p_approve boolean, p_note text, p_verified_amount_centavos bigint default null) returns rider_credit_topups`. The old 4-argument signature is **dropped**.
  - Approving needs `p_verified_amount_centavos = amount_centavos`, otherwise:
    `That doesn't match the rider's amount. Reject it with a reason, or ask the rider.` (22023).
  - A row with `method = 'xendit'` is refused: `Xendit top-ups are added automatically.` (22023).
- `rider_request_topup` (latest definition) refuses when `manual_topups_enabled` is false:
  `GCash reference top-ups are off. Use Pay with GCash.` Its 3-pending count gains `and method = 'gcash_manual'`.
- `rider_credit_summary` (latest: `20251217090000`): `pending_topup_centavos` counts `method = 'gcash_manual'` only.
  It also adds `xendit_enabled boolean` and `manual_enabled boolean` to its output (a trailing column, so the app
  keeps parsing it).

- [ ] **Step 1: Write the failing pgTAP section** in `xendit_topups.test.sql`. Use the fixture style of
  `supabase/tests/rider_credit.test.sql` (fixed UUIDs, prefix `00000000-0000-4000-8000-0000000034`, phones
  `6399900034xx`). Assertions:
  - existing manual rows are still valid (`method = 'gcash_manual'`);
  - approve with the wrong verified amount → `throws_ok(..., '22023', 'That doesn''t match the rider''s amount. Reject it with a reason, or ask the rider.')`;
  - approve with the right amount → exactly 1 `topup` ledger row;
  - a xendit row with `gcash_reference` set → check violation;
  - `rider_request_topup` while manual is off → the message above;
  - `rider_credit_summary().pending_topup_centavos` ignores xendit pending rows;
  - two pending xendit rows for one rider → unique violation;
  - `has_table_privilege('authenticated', 'public.payment_webhook_events', 'SELECT')` is false.
- [ ] **Step 2:** Run
  `node scripts/test-db-hosted.mjs --with-migration supabase/migrations/20260104090000_topup_methods.sql supabase/tests/xendit_topups.test.sql`.
  Expected: FAIL (the columns don't exist), or ask the developer to run it with `--yes`.
- [ ] **Step 3:** Write the migration. Copy each changed function from its latest file, change only the marked lines,
  and check the `$$` balance.
- [ ] **Step 4:** Run the same command with `rider_credit.test.sql`, `permission_actors.test.sql` and
  `permission_matrix.test.sql`. Expected: all ok.

  `permission_actors` / `rider_credit` call `admin_review_topup` with 4 arguments, so update those calls to pass
  the verified amount. That is a deliberate behaviour change: log it in `docs/team/TEST_CHANGES.md`.
- [ ] **Step 5:** Admin:
  - `reviewTopup(topupId, approve, note, verifiedAmountCentavos?)` passes `p_verified_amount_centavos`;
  - `TopupReviewControl` approve mode asks "Amount you see in Norte's GCash history" (strict `pesoInputToCentavos`)
    and keeps Approve disabled until it is entered;
  - add both new messages to `friendly-error.ts`.

  Run `pnpm --filter @norte/web-admin typecheck && pnpm --filter @norte/web-admin test`. Expected: PASS.
- [ ] **Step 6:** Commit `feat(F6.3): top-up methods, manual verified amount`.

---

### Task 3: Xendit top-up RPCs

**Files:**
- Create: `supabase/migrations/20260104100000_xendit_topup_rpcs.sql`
- Modify: `supabase/tests/xendit_topups.test.sql`, `supabase/tests/permission_matrix.test.sql`, `scripts/e2e/races.mjs`
- Modify: `apps/mobile/src/lib/rider-errors.ts`

**Interfaces.** Consumes Task 2's columns. Produces the functions below; grants are in brackets.

| Function | Grant | What it does |
|---|---|---|
| `rider_start_xendit_topup(p_amount_centavos bigint) returns rider_credit_topups` | authenticated | See below |
| `rider_cancel_xendit_topup(p_topup_id uuid) returns rider_credit_topups` | authenticated | Own `pending` xendit row → `cancelled`; any other state returns the row unchanged |
| `xendit_attach_payment_request(p_topup_id uuid, p_payment_request_id text, p_checkout_url text, p_expires_at timestamptz) returns void` | service_role | Only when `xendit_payment_request_id is null`; otherwise refuses `already attached` |
| `xendit_mark_start_failed(p_topup_id uuid, p_error text) returns void` | service_role | `pending` → `failed` |
| `xendit_record_webhook(p_dedupe_key text, p_event text, p_payload jsonb) returns boolean` | service_role | True = new, false = duplicate (`on conflict do nothing`) |
| `xendit_finish_webhook(p_dedupe_key text, p_outcome text, p_error text) returns void` | service_role | Records the outcome |
| `xendit_settle_topup(p_payment_request_id text, p_status text, p_amount_centavos bigint, p_currency text, p_reference_id text) returns text` | service_role | Returns the outcome; rules below |
| `admin_resolve_topup_review(p_admin_id uuid, p_topup_id uuid, p_credit boolean, p_note text) returns rider_credit_topups` | service_role | See below |
| `xendit_record_fee(p_payment_request_id text, p_fee_centavos bigint) returns void` | service_role | Fills the fee |
| `xendit_open_reconciliation_run(p_kind text, p_period_start timestamptz, p_period_end timestamptz) returns uuid` | service_role | |
| `xendit_add_reconciliation_item(p_run_id uuid, p_kind text, p_payment_request_id text, p_topup_id uuid, p_xendit_amount_centavos bigint, p_norte_amount_centavos bigint) returns void` | service_role | An already-open item of the same kind and id is not repeated |
| `xendit_close_reconciliation_run(p_run_id uuid, p_checked int, p_mismatches int, p_error text) returns void` | service_role | |
| `xendit_pending_for_sweep(p_older_than interval) returns setof (topup_id uuid, payment_request_id text)` | service_role | Xendit `pending` rows with an attached id |
| `admin_resolve_reconciliation_item(p_admin_id uuid, p_item_id uuid, p_note text) returns void` | service_role | Note ≥ 10 characters |

`rider_start_xendit_topup`:
- checks, in order: an approved rider, `xendit_topups_enabled`, the amount within the limits;
- the same amount with an open pending row and a checkout URL → returns that row;
- another amount → marks the open row `cancelled` and inserts a new one with
  `xendit_reference_id = 'norte-topup-' || id` and `expires_at = now() + xendit_payment_expiry_minutes`;
- takes the advisory lock `hashtextextended('topup:' || rider, 0)`.

`xendit_settle_topup` locks the row `for update` by `xendit_payment_request_id`.

| Case | Outcome |
|---|---|
| Unknown id | `'unknown'`, no change |
| `SUCCEEDED` and `p_reference_id`, `p_currency = 'PHP'` and `p_amount_centavos = amount_centavos` all match, row in `pending` / `expired` / `cancelled` / `failed` | `approved`, `paid_at = now()`, paid amount/currency set; ledger `insert ... (entry 'topup', amount_centavos, topup_id) on conflict do nothing`; `push_enqueue(rider, 'topup_approved', {amountCentavos})`; returns `'credited'` |
| `SUCCEEDED` but a mismatch | `review` with `flag` = which field; returns `'review'` |
| `FAILED` / `EXPIRED` and still `pending` | that status; returns it in lowercase |
| Already `approved`, `review` or `rejected` | Returns `'unchanged'` |

`admin_resolve_topup_review` works on a `review` row:
- `p_credit` true → `approved` and a ledger row of `paid_amount_centavos`;
- false → `rejected`;
- either way: reviewer, `resolved_note` (≥ 10 characters), and an admin self-check as in `admin_review_topup`.

- [ ] **Step 1: Failing pgTAP** (append to `xendit_topups.test.sql`):
  - start with Xendit off → `throws_ok` with `Pay with GCash is off. Ask Norte or use a GCash reference.`;
  - start twice with the same amount → same id;
  - start with a new amount → the old one is `cancelled`, one pending;
  - settle `SUCCEEDED` with a match → `'credited'` and 1 ledger row; settle again → `'unchanged'` and still 1 row;
  - settle on a `cancelled` row → `'credited'` (Review Focus 1);
  - settle with amount 1 centavo off → `'review'`, no ledger row, and the rider can start a new top-up
    (Review Focus 3);
  - wrong `reference_id` → `'review'`;
  - unknown id → `'unknown'`;
  - `xendit_record_webhook` twice → `true`, then `false`;
  - `admin_resolve_topup_review` credit → a ledger row of the paid amount;
  - authenticated callers can't execute any service_role function (`throws_ok ... '42501'`).
- [ ] **Step 2:** Run the hosted test with both migrations. Expected: FAIL (functions missing).
- [ ] **Step 3:** Write the migration. Check `$$` balance and add the `permission_matrix` entries.
- [ ] **Step 4:** Race. In `scripts/e2e/races.mjs`, add `xendit settle twice at once`: two service-role clients call
  `xendit_settle_topup` with the same values in parallel. Assert exactly one `topup` ledger row. Run
  `node scripts/e2e/races.mjs` (local stack) or note it for the developer.
- [ ] **Step 5:** Run the hosted test again with `rider_credit`, `permission_matrix` and `xendit_topups`. Expected:
  all ok.
- [ ] **Step 6:** Rider copy in `rider-errors.ts` for the start/cancel messages, with a Vitest case each. Run
  `pnpm --filter @norte/mobile test`. Expected: PASS.
- [ ] **Step 7:** Run the `rls-reviewer` subagent on both migrations, fix what it finds, then commit
  `feat(F6.3): Xendit top-up RPCs`.

---

### Task 4: Shared Xendit client

**Files:**
- Create: `supabase/functions/_shared/xendit.ts`, `supabase/functions/_shared/xendit.test.ts`

**Interfaces — Produces:**
```ts
export type XenditEnv = { secretKey?: string; mode?: string };
export type XenditDeps = { env: XenditEnv; fetch: typeof fetch };
export type PaymentRequest = { id: string; referenceId: string; status: "PENDING" | "SUCCEEDED" | "FAILED" | "EXPIRED" | string;
  amountCentavos: number; currency: string; checkoutUrl: string | null; expiresAt: string | null };
export type XenditTransaction = { paymentRequestId: string | null; amountCentavos: number; feeCentavos: number;
  status: string; type: string; channelCode: string | null; created: string };
export function pesosFromCentavos(c: number): number;      // 50000 -> 500
export function centavosFromPesos(p: number): number;      // Math.round(p * 100), rejects NaN/negative
export function checkKey(env: XenditEnv): string | null;   // error text or null
export async function createGcashPaymentRequest(deps: XenditDeps, input: { referenceId: string; amountCentavos: number;
  successUrl: string; failureUrl: string; expiresAt: string; description: string }): Promise<PaymentRequest>;
export async function getPaymentRequest(deps: XenditDeps, id: string): Promise<PaymentRequest>;
export async function listPaymentTransactions(deps: XenditDeps, from: string, to: string): Promise<XenditTransaction[]>; // follows links[rel=next]
export class XenditError extends Error { status: number }
```

- [ ] **Step 1: Failing tests** (`node:test`, fake `fetch`, Task 1's fixtures):
  - `pesosFromCentavos(10000) === 100`, `(499999) === 4999.99`, `(500000) === 5000`;
  - the round trip `centavosFromPesos(pesosFromCentavos(x)) === x` for 100–500000 in steps of 1 (Review Focus 5);
  - `checkKey` rejects `xnd_production_` with mode `test` and vice versa, and a missing key;
  - create sends Basic auth with the key, the `Idempotency-key: <referenceId>` header, `channel_code: "GCASH"`,
    `country: "PH"`, `currency: "PHP"`, `capture_method: "AUTOMATIC"` and a signal;
  - `getPaymentRequest` maps the fixture;
  - `listPaymentTransactions` follows two pages;
  - a non-2xx answer throws `XenditError` with its status.
- [ ] **Step 2:** Run `pnpm test:functions`. Expected: FAIL (the module is missing).
- [ ] **Step 3:** Implement. Base URL `https://api.xendit.co`; every request uses `AbortSignal.timeout(10_000)`.
- [ ] **Step 4:** Run `pnpm test:functions`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(F6.3): Xendit client`.

---

### Task 5: `xendit-topup` Edge Function

**Files:**
- Create: `supabase/functions/xendit-topup/{index.ts,topup.ts,topup.test.ts,deno.json}`
- Modify: `supabase/config.toml` (`[functions.xendit-topup] verify_jwt = true`)

**Interfaces:**
- Consumes: Task 3 `rider_start_xendit_topup`, `xendit_attach_payment_request`, `xendit_mark_start_failed`; Task 4
  `createGcashPaymentRequest`, `checkKey`.
- Produces:
  - `handleTopup(request: Request, deps: { env: XenditEnv & { supabaseUrl; serviceRoleKey; returnBaseUrl }, fetch, log }): Promise<Response>`;
  - `POST {amountCentavos:number}` → `200 {topupId, checkoutUrl}` or `4xx {error}`.

- [ ] **Step 1: Failing tests:**
  - the RPC is called with the caller's `Authorization` header, never the service key;
  - a row that already has `checkout_url` is returned without calling Xendit;
  - Xendit is called with `referenceId = xendit_reference_id` and success/failure URLs
    `${returnBaseUrl}/pay/return?topup=<id>&status=success|failure`;
  - attach is called with the service key;
  - a Xendit 5xx → `xendit_mark_start_failed` and `502 {error: "GCash isn't answering. Try again in a minute."}`;
  - an RPC refusal passes its message through with 400;
  - `checkKey` failing → 500 `not configured`.
- [ ] **Step 2:** Run `pnpm test:functions`. Expected: FAIL.
- [ ] **Step 3:** Implement `topup.ts` and wire `index.ts`, with env `XENDIT_SECRET_KEY`, `XENDIT_MODE`,
  `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `TOPUP_RETURN_BASE_URL`.
- [ ] **Step 4:** Run `pnpm test:functions`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(F6.3): xendit-topup function`.

---

### Task 6: `xendit-webhook` Edge Function

**Files:**
- Create: `supabase/functions/xendit-webhook/{index.ts,webhook.ts,webhook.test.ts,deno.json}`
- Modify: `supabase/config.toml` (`verify_jwt = false`)

**Interfaces:**
- Consumes: Task 3 `xendit_record_webhook`, `xendit_finish_webhook`, `xendit_settle_topup`; Task 4 `getPaymentRequest`.
- Produces: `handleWebhook(request: Request, deps): Promise<Response>`.
- `dedupe_key = event + ':' + data.payment_request_id + ':' + (data.payment_id ?? data.status ?? '')`.

- [ ] **Step 1: Failing tests:**
  - a missing or wrong `x-callback-token` → 401 and no RPC call. The comparison is constant-time: the same code path
    for equal-length tokens;
  - a duplicate (`record` returns false) → 200 and no Xendit call;
  - settle receives the **fetched** amount and status even when the payload says another amount (fixture edited to
    ₱1);
  - an unknown payment request id (settle `'unknown'`) → 200, outcome `unknown` (Review Focus 2);
  - the Xendit GET fails → 503, and `finish` records the error so Xendit retries;
  - the record RPC fails → 500;
  - events other than `payment.capture`, `payment.failure` and `payment_request.expiry` → 200, outcome `ignored`.
- [ ] **Step 2:** Run `pnpm test:functions`. Expected: FAIL.
- [ ] **Step 3:** Implement with env `XENDIT_WEBHOOK_TOKEN`, `XENDIT_SECRET_KEY`, `XENDIT_MODE`, `SUPABASE_URL`,
  `SUPABASE_SERVICE_ROLE_KEY`.
- [ ] **Step 4:** Run `pnpm test:functions`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(F6.3): xendit-webhook function`.

---

### Task 7: `xendit-reconcile` function and cron

**Files:**
- Create: `supabase/functions/xendit-reconcile/{index.ts,reconcile.ts,reconcile.test.ts,deno.json}`,
  `supabase/migrations/20260104110000_xendit_cron.sql`
- Modify: `supabase/config.toml`, `supabase/tests/xendit_topups.test.sql`, `README.md` (the Xendit setup section, next
  to Push notifications)

**Interfaces:**
- Consumes: Task 3 sweep / settle / fee / run / item RPCs; Task 4 `getPaymentRequest`, `listPaymentTransactions`.
- Produces: `handleReconcile(request, deps)`.
  - Body `{kind:"sweep"}` or `{kind:"daily", day?: "YYYY-MM-DD"}`, where `day` defaults to yesterday in Manila.
  - Bearer is `RECONCILE_SECRET`, checked in constant time.
- SQL: `xendit_reconcile_dispatch(p_kind text) returns void` (internal, revoked from all) posts through `net.http_post`
  using `xendit_settings`, and is a no-op when the row is empty. Cron jobs:
  - `xendit-sweep` every 10 minutes (`*/10 * * * *`);
  - `xendit-daily` at `0 19 * * *` UTC (03:00 Manila).

  Both are scheduled only if `pg_cron` exists, as in `20251211090000`.

- [ ] **Step 1: Failing tests:**
  - the sweep settles each row from `xendit_pending_for_sweep('5 minutes')` with fetched values;
  - one Xendit failure doesn't stop the others, and the run records the error count;
  - daily, for a Manila day `D`, asks Xendit for `D 00:00+08:00` to `D+1 00:00+08:00`;
  - daily writes one item per kind:
    - a Xendit success with no approved row → `xendit_paid_not_credited`;
    - an approved xendit row with no Xendit success → `credited_not_paid`;
    - differing amounts → `amount_mismatch`;
    - a transaction `status` `REVERSED` → `reversed`;
    - an open `review` row → `open_review`;
  - daily calls `xendit_record_fee` for each matched payment;
  - a run row is always opened and closed;
  - a bad bearer → 401.
- [ ] **Step 2:** Run `pnpm test:functions`. Expected: FAIL.
- [ ] **Step 3:** Implement the function and the cron migration. Add a pgTAP check: `xendit_reconcile_dispatch` is
  not executable by `authenticated`, and is a no-op with empty settings.
- [ ] **Step 4:** Run `pnpm test:functions`, and the hosted SQL with all three migrations. Expected: PASS / ok.
- [ ] **Step 5:** Commit `feat(F6.3): reconciliation sweep and daily check`.

---

### Task 8: Rider app — Pay with GCash

**Files:**
- Modify: `apps/mobile/src/lib/rider-credit.ts` (+ `rider-credit.test.ts` if absent), `apps/mobile/app/(rider)/credit.tsx`, `apps/mobile/src/prototype/backend.ts`
- Modify: `packages/shared/src/domain/` (a new `topup-status.ts` + test)

**Interfaces:**
- Consumes: the Task 5 function; Task 3 `rider_cancel_xendit_topup`; `rider_credit_summary` (the `xendit_enabled` and
  `manual_enabled` columns from Task 2).
- Produces:
  - `startXenditTopup(amountCentavos): Promise<{ topupId?: string; checkoutUrl?: string; error?: string }>`;
  - `cancelXenditTopup(topupId)`;
  - `fetchTopup(topupId): Promise<{ row?: TopupRequestRow; error?: string }>`;
  - shared `topupStatusLabel(status, method): "Waiting for payment" | "Added" | "Expired" | "Failed" | "Cancelled" | "Being checked by Norte" | "Waiting for approval" | "Not approved"`.

- [ ] **Step 1: Failing Vitest:**
  - `topupStatusLabel` for every status and method pair;
  - `startXenditTopup` calls `supabase.functions.invoke("xendit-topup", {body:{amountCentavos}})` and maps the error
    through `friendlyError`;
  - a `PROTOTYPE_MODE` branch returns a fake checkout.
- [ ] **Step 2:** Run `pnpm --filter @norte/shared test && pnpm --filter @norte/mobile test`. Expected: FAIL.
- [ ] **Step 3:** Implement the lib and the screen. Pay with GCash shows only when `xendit_enabled`, the reference
  form only when `manual_enabled`. Open the checkout with `expo-web-browser` `openAuthSessionAsync(checkoutUrl, "norte://credit")`.
  Then poll `fetchTopup` every 3 s, only while the screen is focused and `AppState` is active, up to 2 minutes, with
  an in-flight guard. The Pay button is disabled while a request is in flight.
- [ ] **Step 4:** Run the tests again, plus `pnpm --filter @norte/mobile typecheck` and lint. Expected: PASS, with
  lint at or under the ratchet.
- [ ] **Step 5:** Commit `feat(F6.3): rider Pay with GCash`.

---

### Task 9: Admin — return page, Xendit list, Needs attention, settings

**Files:**
- Create: `apps/web-admin/src/app/pay/return/page.tsx`, `apps/web-admin/src/lib/pay-return.ts` (+ `.test.ts`)
- Modify:
  - `apps/web-admin/src/lib/supabase/middleware.ts` (`PUBLIC_PATHS` adds `/pay/return`)
  - `src/lib/admin/credit.ts`
  - `src/app/(admin)/topups/{page,actions}.ts(x)`
  - `src/components/credit/*`
  - the Settings page that already edits `payment_settings`
  - `src/lib/admin/dashboard.ts` + `(admin)/page.tsx`

**Interfaces:**
- Consumes: Task 3 `admin_resolve_topup_review`, `admin_resolve_reconciliation_item`; Task 2 `admin_set_payment_settings`.
- Produces: `appReturnUrl(params: URLSearchParams): string`, which returns `norte://credit?topup=<uuid>` only for a
  valid UUID, otherwise `norte://credit`.

- [ ] **Step 1: Failing Vitest:**
  - `appReturnUrl` keeps a valid UUID and drops anything else (`javascript:`, extra params, a non-UUID);
  - `safeNextPath` behaviour is unchanged.
- [ ] **Step 2:** Run `pnpm --filter @norte/web-admin test`. Expected: FAIL.
- [ ] **Step 3:** Implement:
  - **return page:** no data reads; a meta refresh plus a "Back to Norte" link to `appReturnUrl`;
  - **Top-ups page:**
    - an **Xendit payments** table (amount, status, paid at, fee, flag);
    - **Needs attention**: `review` rows with Credit / Close (note ≥ 10), and unresolved reconciliation items with
      Resolve (note);
    - the existing manual queue;
  - **Settings:** the three new fields;
  - **Dashboard:** a tile "Top-ups today: ₱X Xendit (fees ₱Y), ₱Z manual", and the last daily run's result. All
    dates use `timeZone: "Asia/Manila"` (enforced by `dates-timezone.test.ts`).
- [ ] **Step 4:** Run `pnpm --filter @norte/web-admin typecheck && pnpm --filter @norte/web-admin test`. Expected:
  PASS.
- [ ] **Step 5:** Commit `feat(F6.3): admin Xendit top-ups`.

---

### Task 10: Docs and end-to-end check in test mode

**Files:**
- Modify:
  - `docs/DECISIONS.md` (ADR-053: Xendit top-ups; extends ADR-004 / ADR-028)
  - `docs/PAYMENTS.md` (the credit table: "Xendit later" becomes the new flow, plus fee and reconciliation)
  - `docs/PHASE1_LOCKED.md`
  - `docs/DATABASE.md` (the migrations table, head)
  - `docs/COMPLIANCE.md` (the Xendit webhook checkbox)
  - `AGENTS.md` (the head, the Edge Functions line)
  - `docs/PHASE1_STATUS.md` / `docs/FEATURES.md` (the F6.3 row)
  - `docs/team/WORKBOARD.md`

- [ ] **Step 1:** Write the docs.
- [ ] **Step 2:** Run `pnpm verify`. Expected: all steps pass.
- [ ] **Step 3: Manual, in Xendit test mode, with the developer's OK for secrets and `db push`:**
  1. set the secrets and fill `xendit_settings`;
  2. turn Xendit on in Settings;
  3. a rider pays ₱100 → credit within seconds, and one ledger row;
  4. resend the same webhook from the Xendit dashboard → still one row;
  5. leave a payment unpaid past expiry → `Expired`;
  6. run `{kind:"daily"}` by hand → a run row, no items, fees filled.

  Record the results in the session log.
- [ ] **Step 4:** Commit `docs(F6.3): Xendit top-ups`.

## PRs (all `--base staging`)

1. Tasks 1–3: SQL + manual verified amount (it can ship alone; Xendit stays off).
2. Tasks 4–7: Edge Functions + cron.
3. Tasks 8–9: app + admin.
4. Task 10: docs. It can ride with PR 3.

`db push` of `20260104090000`–`20260104110000` needs the developer's OK. It still comes after the earlier
`xyp/customer-vouchers` dependency and the audit migrations (`20260103090000`–`20260103110000`) are on hosted.
