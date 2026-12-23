# Rider top-ups through Xendit — design

**Date:** 2026-12-23 · **Feature:** F6.3 (rider commission credit, ADR-028) · **Owner:** Rendyll
**Status:** draft, awaiting approval

## Intent

Riders buy commission credit (ADR-028) by sending GCash to Norte's account, typing the amount and the GCash
reference number, and waiting for an admin to approve. The 2026-12-21 audit found the weak point: the credit
added is the amount the **rider typed**. The admin only confirms a reference exists.

This design lets a rider pay through **Xendit** (already Norte's chosen provider, ADR-004). The goals:

- credit arrives without an admin;
- every peso credited is confirmed with Xendit first;
- every payment is credited **exactly once**, whatever Xendit's notifications do;
- a daily check proves Norte's records and Xendit's agree.

## Goals

- A rider picks an amount (same limits as today: ₱100–₱5,000, `payment_settings`), pays in GCash through Xendit,
  and gets that amount as credit, usually within seconds, with no admin step.
- Credit is added only after Norte's server has fetched the payment from Xendit and checked its status, amount,
  currency and reference.
- No double credit from duplicate, late, out-of-order or replayed notifications, or from two workers at once.
- A missed notification is still credited: a sweep re-checks pending payments.
- A daily reconciliation matches Xendit's transactions (with fees) against Norte's ledger and shows mismatches to ops.
- The manual GCash path stays as a **fallback ops can switch on**, and the audit gap is closed there: ops types the
  amount they see in Norte's GCash history.

## Non-goals

- Customer prefund (F6.2), cashless delivery fees, payouts, credit withdrawal, refunds through Xendit.
- Payment methods other than GCash at first. The channel is a setting, so Maya can follow without schema change.
- Automatic handling of a reversed or refunded Xendit payment: reconciliation flags it and ops corrects it with the
  existing `admin_adjust_rider_credit`.

## Anti-goals (failure even if it "works")

- Crediting from the notification body alone, without asking Xendit.
- Any path that can credit the same payment twice.
- Xendit's secret key or notification token in the app bundle, in `app.config.ts` `extra`, or in a table apps can read.
- A rider stuck with money paid and no credit, and nobody told.

## Decisions taken with the developer

| Decision | Choice |
|---|---|
| Scope | Rider top-ups only |
| Xendit fee | **Norte absorbs it.** The rider pays ₱500 and gets ₱500 of credit. The fee is recorded per payment for reconciliation, never deducted from credit |
| Manual GCash path | **Kept as a fallback**, switched by ops in Settings; ops enters the verified amount |
| Architecture | Approach 1 below |

## Approaches considered

1. **Edge Functions + notification inbox + reconciliation (chosen).**
   - `xendit-topup` holds the secret key and creates payments.
   - `xendit-webhook` checks the token, stores each event once, confirms the payment with Xendit, then calls one
     idempotent SECURITY DEFINER function that credits.
   - `xendit-reconcile` (cron) re-checks pending payments and compares the day's transactions.
   - It follows the existing `send-push` / `send-sms` pattern: logic in a tested module, `index.ts` only wiring.
2. **Notifications straight into a database function.**
   - Rejected: the Xendit token would live in the database.
   - The database can't call Xendit inside the crediting transaction (project rule: no HTTP in a transaction).
   - So it would trust the notification's amount.
3. **Polling only.**
   - Rejected as the main path: slower credit and more API calls.
   - Kept as the safety net inside approach 1 (the pending sweep).

## How it works

### Rider (app, `app/(rider)/credit.tsx`, `src/lib/rider-credit.ts`)

1. The Commission credit screen shows **Pay with GCash** when Xendit top-ups are on. The rider picks an amount
   (presets and a field, limits from `payment_settings`).
2. The app calls the `xendit-topup` Edge Function with the rider's session JWT. It returns Xendit's checkout URL,
   and the app opens it (Expo WebBrowser or Linking: builder's call). The rider approves in GCash.
3. Xendit returns the rider to a Norte deep link. The app shows "Waiting for GCash…" and re-reads the top-up's
   status every few seconds, while the screen is open and the app is in the foreground, for up to 2 minutes.
4. On success it shows "₱500 added". The existing `topup_approved` push also fires. If the rider closes the app
   meanwhile, the credit still lands.
5. States the rider can see on their top-ups list: **Waiting for payment**, **Added**, **Expired** (not paid in
   time, nothing charged), **Failed**. A paid-but-flagged payment shows **Being checked by Norte** (see Mismatch).
6. When ops turns the manual fallback on, the current reference-number form shows as well (or instead, when Xendit
   is off).

### Database

Extend `rider_credit_topups` rather than adding a parallel table. The ledger already allows **one `topup` row per
`topup_id`** (unique index `rider_credit_ledger_topup_idx`), so that existing constraint is the exactly-once
guarantee for both paths.

- New columns:
  - `method` (`gcash_manual` | `xendit`, default `gcash_manual` for existing rows)
  - `xendit_payment_request_id` (unique when not null)
  - `xendit_reference_id` (our own id sent to Xendit, unique)
  - `checkout_url`
  - `expires_at`
  - `paid_at`
  - `paid_amount_centavos`
  - `fee_centavos` (filled by reconciliation; Norte's cost)
  - `flag` (null or a mismatch reason)
- `gcash_reference` becomes nullable; it is required when `method = 'gcash_manual'`.
- Statuses:
  - `pending` (both methods)
  - `approved`: credited. Manual has a reviewer; Xendit has `reviewed_by` null and `paid_at` set.
  - `rejected`: manual only.
  - `expired` / `failed`: Xendit only.
- The review-shape check constraint is rewritten for this. Existing rows stay valid.
- New `payment_webhook_events` (append-only inbox):
  - columns: `id`, `provider`, `event`, `dedupe_key`, `payload` jsonb, `received_at`, `processed_at`, `outcome`,
    `error`;
  - unique `(provider, dedupe_key)`;
  - service role writes it through an RPC only; no app access.
- New `xendit_reconciliation_runs` (`id`, period start/end, counts, started/finished) and
  `xendit_reconciliation_items` (`run_id`, kind, Xendit ids, our `topup_id`, amounts, `resolved_by/at`, note).
- `payment_settings` gains:
  - `xendit_topups_enabled` (default false)
  - `manual_topups_enabled` (default true)
  - `xendit_payment_expiry_minutes` (default 30)
- The "at most 3 waiting" rule counts pending top-ups of both methods.

SECURITY DEFINER functions (ADR-016). All are `search_path = ''`, granted only where stated, and in
`permission_matrix`:

- `rider_start_xendit_topup(p_amount_centavos)`, called by `xendit-topup` on the rider's behalf (the function
  passes the rider's JWT, so `auth.uid()` is the rider).
  - Checks: approved rider, Xendit top-ups on, amount within limits, fewer than 3 pending.
  - Inserts the `pending` row with a fresh `xendit_reference_id` and returns it.
- `xendit_attach_payment_request(p_topup_id, p_payment_request_id, p_checkout_url, p_expires_at)`
  - service role only;
  - records what Xendit returned;
  - can be called once per row.
- `xendit_record_webhook(p_dedupe_key, p_event, p_payload)`
  - service role only;
  - inserts into the inbox; on conflict it returns "duplicate" so the function can answer 200 at once.
- `xendit_settle_topup(p_payment_request_id, p_status, p_paid_amount_centavos, p_currency, p_reference_id)`
  - service role only; called only with values **fetched from Xendit**, never copied from the notification.
  - Locks the top-up row `for update` and checks reference, currency `PHP` and amount.
  - **Paid and matching, still pending (or expired):** status `approved`, `paid_at`, and one ledger `topup` row for
    the requested amount (the unique index makes a second call a no-op), then the `topup_approved` push.
  - **Paid but not matching:** no credit, `flag` set, the row stays `pending`, and ops sees it.
  - **Failed/expired at Xendit and still pending:** status `failed` / `expired`.
  - **Already final:** nothing changes, and it returns the current row.
  - A payment Xendit reports paid **after** we marked it expired is still credited: the money was received.
- `admin_review_topup` (manual path): **approve takes `p_verified_amount_centavos`.**
  - It must equal the rider's amount, or it is refused with "That doesn't match the rider's amount. Reject it with a
    reason, or ask the rider."
  - It refuses Xendit rows.
- `admin_resolve_topup_flag(p_topup_id, p_outcome, p_note)` lets ops close a flagged Xendit payment:
  - credit the amount actually paid (as an approved top-up with that amount);
  - or leave it uncredited with a note, after handling a refund outside Norte.
  - Reason ≥ 10 characters; logged.
- `admin_resolve_reconciliation_item(p_item_id, p_note)`.

### Edge Functions (Deno, logic in tested modules like `send-push/push.ts`)

- **`xendit-topup`** (verify JWT on):
  1. calls `rider_start_xendit_topup` as the rider;
  2. calls Xendit `POST /v3/payment_requests`:
     - `reference_id` = our id
     - `type` PAY, country PH, currency PHP
     - `request_amount` in pesos, built from centavos without floating-point error
     - `channel_code` GCASH
     - success and failure return URLs = app deep links
     - an expiry from settings
     - the Xendit idempotency header set to our reference id, so a retried call can't create a second payment
       request;
  3. stores the result with `xendit_attach_payment_request` and returns the checkout URL.

  A Xendit error marks the row `failed` and returns a friendly message.
- **`xendit-webhook`** (`verify_jwt = false`):
  1. Compare `x-callback-token` with the secret in constant time (as `send-push` does); 401 on mismatch.
  2. Record the event in the inbox. A duplicate answers 200 straight away.
  3. Take the payment request id from the payload, `GET /v3/payment_requests/{id}` from Xendit, and pass **those**
     values to `xendit_settle_topup`.
  4. Mark the inbox row processed, with its outcome.
  5. Answer 200 for anything handled, including events for ids we don't know (logged, flagged). Answer 5xx only if
     storing or confirming failed, so Xendit retries.
  6. 10-second timeouts on every outside call.
- **`xendit-reconcile`** (`verify_jwt = false`, shared-secret bearer like `send-push`, called by pg_cron through
  pg_net):
  - **Every 10 minutes (sweep):** each `pending` Xendit top-up older than 5 minutes is re-checked with
    `GET /v3/payment_requests/{id}` and settled through the same `xendit_settle_topup`. This catches missed
    notifications and expiries.
  - **Daily at 03:00 Manila (reconciliation):** list the previous Manila day's Xendit transactions
    (`GET /transactions`, all pages, GCash payments), then compare. It writes items for:
    - a Xendit success with no Norte credit;
    - a Norte credit with no Xendit success;
    - an amount mismatch;
    - a refunded/reversed payment;
    - a flagged top-up still open.

    It also fills `fee_centavos` from each transaction's fee, and records a run row even when nothing is wrong.

Secrets (Supabase secrets, never the app):
- `XENDIT_SECRET_KEY`
- `XENDIT_WEBHOOK_TOKEN`
- `XENDIT_MODE` (`test` | `live`; refuse live keys in test and vice versa)
- `RECONCILE_SECRET`

Log no phones, tokens or full payloads with personal data (security rule).

### Admin (`apps/web-admin`)

- **Top-ups page:**
  - **Xendit payments:** amount, status, paid at, fee, flag; filter by status and day.
  - **Needs attention:** flagged payments and unresolved reconciliation items, each with Resolve and a note.
  - **Manual queue** (as today, plus the verified-amount field).
- **Settings:** the Xendit on/off and manual on/off switches, and the payment expiry.
- **Dashboard:** "Top-ups today: ₱X through Xendit (fees ₱Y), ₱Z manual", and the last reconciliation's result with
  its item count.

### Failure cases and what happens

| Case | Result |
|---|---|
| Same notification twice, or replayed later | Inbox dedupe; settle is a no-op once final |
| Notification never arrives | 10-minute sweep settles it |
| Notification forged (no or wrong token) | 401, nothing stored |
| Forged but with the right token (token leaked) | Xendit is asked directly, so nothing is credited unless Xendit says it's paid |
| Paid after Norte marked it expired | Credited (the money was received) |
| Paid amount differs from requested | Not credited; flagged; ops resolves |
| Webhook and sweep settle at the same moment | Row lock + unique ledger index: one credit |
| Rider taps Pay twice | Each tap is its own payment request (limit 3 pending); an unpaid one expires |
| Xendit down when starting | Row marked failed, friendly error; manual fallback if ops turns it on |
| Xendit refunds or reverses a payment | Reconciliation item; ops corrects with `admin_adjust_rider_credit` |

## Tests (ADR-012, `docs/TESTING.md`)

- **pgTAP:**
  - every new RPC, both success and refusal;
  - settle is idempotent (called twice → one ledger row);
  - mismatched amount/currency/reference → no credit;
  - paid after expired → credited;
  - manual approve with a wrong verified amount refused, and Xendit rows refused;
  - grants (apps can't call service-role functions; riders read only their own rows);
  - `permission_matrix` entries;
  - existing top-up tests stay green.
- **Edge Function tests:**
  - token check is constant-time; 401 on a bad token;
  - a duplicate is a quick 200;
  - credit is based on the **fetched** payment, not the payload;
  - a Xendit 5xx gives a 5xx answer;
  - peso conversion has no float error;
  - the sweep and reconciliation classify each mismatch kind (all against a fake Xendit, like `push.test.ts`).
- **Race (`scripts/e2e/races.mjs`):** the webhook and the sweep settling the same payment at once → one credit.
- **Shared/mobile Vitest:** top-up status mapping and the amount presets.
- **Manual, in Xendit test mode:** a real GCash test payment end to end; a forced expiry; a duplicate notification
  sent from Xendit's dashboard.

## Rollout

1. Ship with `xendit_topups_enabled = false`. The manual path is unchanged except for the verified-amount field.
2. Xendit **test mode** on staging/hosted with test keys; run the manual checks above.
3. Live keys after Xendit approves Norte's business account. Ops turns Xendit on, and turns manual off when they
   choose.
4. New ADR (Xendit top-ups, extends ADR-028 / ADR-004).
5. Update `docs/PAYMENTS.md` (credit table: "Xendit later" becomes this), `docs/PHASE1_LOCKED.md`,
   `docs/COMPLIANCE.md` (the Xendit KYC/webhook checkbox) and `docs/DATABASE.md`.

## Calls made after the builder review

These came out of a reviewer reading this as the builder. Each was settled here without changing what gets built.

1. **Xendit API version.** The design targets the **Payments API v3**: `POST/GET /v3/payment_requests`, channel `GCASH`;
   webhooks `payment.capture`, `payment.failure`, `payment_request.expiry` with `x-callback-token`.
   `GET /transactions` returns `product_data.payment_request_id` and a per-transaction fee, which reconciliation joins
   on. **The first build step is a short check in Xendit test mode** that the account has these: create a GCash payment
   request, receive its webhook, find it in `/transactions`. The Xendit calls sit behind one small client module, so
   if the account is on the older eWallet Charges API, only that module and the id column name change.
2. **A flagged payment gets its own status.** A paid-but-mismatched payment gets status `review` (not `pending`):
   - it is not counted toward the 3-pending cap or the rider's "waiting" credit;
   - the sweep skips it;
   - the rider sees "Being checked by Norte".

   `admin_resolve_topup_flag` either credits the amount actually paid, recorded in `paid_amount_centavos` and as the
   ledger amount (it may exceed the per-request maximum: the money was received), or closes it `rejected` with a
   note. `amount_centavos` keeps what the rider asked for.
3. **Return after paying.** Xendit gets https return URLs on the web-admin host, on a public route
   `/pay/return?status=…&topup=…`. That route is left out of the admin login check and shows no data: it only
   redirects to `norte://credit?topup=…` and shows "Back to Norte" as a fallback link. The app doesn't trust the
   redirect: it re-reads the top-up's status from the server.
4. **Abandoned checkouts don't block a rider.**
   - A rider has **at most one unpaid Xendit payment at a time**. Tapping Pay again with the same amount reopens its
     checkout; another amount ends the old one first (`cancelled`, Norte-side only).
   - Unpaid Xendit payments don't count toward the 3-pending cap or the "waiting" credit. Only manual pending
     top-ups do, as today.
   - If Xendit later reports a `cancelled` or `expired` one as paid, it is still credited.
   - Statuses become: `pending`, `approved`, `rejected`, `expired`, `failed`, `cancelled`, `review`.
5. **Projects and keys.** There is one hosted Supabase project, and `staging` is a git branch, not a second project.
   It uses Xendit **test** keys until Xendit approves Norte's business account, then live keys; `XENDIT_MODE` must
   match the key prefix (`xnd_development_` / `xnd_production_`). The cron's function URL and shared secret live in
   a `payment_settings`-like single row, `xendit_settings` (service role only), filled in by SQL once, as
   `push_settings` is for `send-push`. Cron is a no-op until that row is filled.

## Left to the builder

- How to split it into PRs (suggested order: SQL + manual verified amount → Edge Functions → app → admin).
- Expo WebBrowser vs Linking for the checkout; the exact deep-link path.
- Index choices, cron expressions, page sizes for `/transactions`.
- Copy for the screens and errors, in the existing friendly-error style (mobile `friendly-errors.ts`, admin
  `friendly-error.ts`).
