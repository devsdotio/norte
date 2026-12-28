# 2026-12-28 · Rendyll · F6.3 PayMongo replaces Xendit

**Branch:** `feat/F6.3-paymongo` (from `staging`) · **ADR:** ADR-066 (accepted; ADR-004 provider and ADR-053 provider superseded)

## Decided (Rendyll)
- Riders pay online with **GCash, Maya or QR Ph** through PayMongo checkout. No cards.
- **Norte absorbs the PayMongo fee**: the rider gets credit equal to what they paid; the fee is recorded per payment.
- **Xendit removed fully**: its functions, code, settings and cron are gone. The 4 Xendit test rows stay as history (`method = 'xendit'`).
- No PayMongo account yet: built against PayMongo's docs; one real test-mode payment once the account exists.

## Changed
- Migration `20260111090000_paymongo_topups.sql` (**not on hosted**): provider-neutral names (`provider_payment_id`, `payment_settle_topup`, `payment_reconciliation_runs/_items`, `payment_reconcile_settings`, `online_topups_enabled`, `rider_start/cancel_online_topup`); new `provider_charge_id`, `paid_via`, `provider_closed_at`; `payment_topups_for_daily`; `account_delete` waits for unclosed checkouts; cron `payment-sweep` / `payment-daily`. Online top-ups switched **off** by the migration.
- `payment_settle_topup` statuses: SUCCEEDED (credit), REFUNDED (review, flag `refunded`, close only), EXPIRED, GONE (PayMongo 404 → expired + closed), PENDING.
- Edge Functions `paymongo-topup`, `paymongo-webhook` (`Paymongo-Signature` HMAC, raw body, 300 s window), `paymongo-reconcile` (sweep expires overdue sessions at PayMongo; daily re-fetches credited sessions). Xendit functions deleted from the repo.
- App and admin: "Pay online" wording, provider-neutral queries, `credit-columns.ts` + test pinning the admin's selected columns to the migrations.

## Review (rls-reviewer)
Fixed: the admin still selected the renamed `payment_request_id` (would have broken the Top-ups page); a paid session with an unreadable payment looped silently; a PayMongo 404 looped forever and blocked account deletion; a refund before credit was credited; expire answering "still open" closed the row; `payment_record_fee` could overwrite.
Left (pre-existing, low risk): a `pending` row whose checkout was never attached stays pending until the rider taps again; the webhook inbox keeps full payloads (noted in COMPLIANCE).

## Checks
- Hosted SQL, rolled back, with the migration: all 51 files pass (`payment_topups` 183/183).
- `pnpm verify`: typecheck, lint (0 errors), shared 746, mobile 522, admin 200, functions 146 + 6, admin build, app bundle.

## For Torresypther
- Online top-ups now use PayMongo. RPC names changed (`xendit_*` → `payment_*`, `rider_*_xendit_topup` → `rider_*_online_topup`); `rider_credit_summary` returns `online_enabled`; `admin_set_payment_settings` takes `p_online_*`; `admin_finance_months` returns `provider_fee_centavos` / `provider_fees_missing`; monitoring snapshot key is `payments`.
- `.env.example` still lists Xendit variables (Claude can't open `.env*` files): replace them with `PAYMONGO_SECRET_KEY`, `PAYMONGO_MODE`, `PAYMONGO_WEBHOOK_SECRET`.

## Next
After merge: `db push`, deploy the 3 `paymongo-*` functions, delete the `xendit-*` functions and unset `XENDIT_*` secrets. Rendyll: PayMongo account and test keys, webhook (`checkout_session.payment.paid`), secrets; then one test-mode payment end to end.
