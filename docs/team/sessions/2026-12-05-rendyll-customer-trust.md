---
date: 2026-12-05
dev: Rendyll
agent: claude-code
branch: feat/F1.2-customer-trust (merged, PR 32); also feat/admin-ui-refresh (PR 30), fix/live-errands-channel (PR 31)
features: [F1.2, F1.11, F2.4, F7.x]
---

# Customer registration and trust

## Goal
Stop fake Pabili orders from costing riders cash, without slowing down honest customers' sign-up. Spec: `docs/superpowers/specs/2026-12-05-customer-registration-trust-design.md`. Plan: `docs/superpowers/plans/2026-12-05-customer-registration-trust.md`. ADR-033.

## Done
- **PR 30** (merged): web-admin visual refresh to match the mobile kit, and dashboard charts on Recharts.
- **PR 31** (merged): fixed the Realtime crash "cannot add postgres_changes callbacks … after subscribe()". `apps/mobile/src/lib/use-live-errands.ts` now gives each subscription its own channel topic (`liveErrandsTopic`).
- **PR 32** (merged to staging): customer trust.
  - **Migrations** (all on hosted 2026-12-05):
    - `20251206090000_customer_profile_trust.sql`:
      - New `profiles` columns: `customer_status`, `customer_privacy_accepted_at`, `customer_privacy_version`.
      - New table `customer_status_events`.
      - New RPCs `customer_complete_profile` and `admin_set_customer_status`.
    - `20251206100000_customer_starter_cap.sql`:
      - New `payment_settings` columns: `new_customer_goods_cap_centavos`, `new_customer_until_delivered`, `wrong_pin_flag_reports`.
      - `customer_order_gate` is called by `create_errand` and `create_errand_v2`. It refuses a suspended customer and a cash-on-delivery Pabili over the cap. It also refuses `customer_prefund_rider` for everyone, until F6.2.
      - `errands.goods_cap_centavos`.
      - New RPC `admin_set_customer_trust_settings`.
    - `20251206110000_customer_over_cap_receipts.sql`: `rider_submit_receipt(..., p_confirm_over_cap)` and `errands.receipt_over_cap_confirmed_at`.
    - `20251206120000_customer_track_record.sql`:
      - `errand_cancel_cases.customer_at_fault`.
      - `admin_resolve_cancel_case` now takes **6 arguments**. The 5-argument version is dropped.
      - New functions `customer_track_record` (internal), `rider_errand_customer` and `admin_customers`.
  - **Shared** (`packages/shared/src/domain/customer-trust.ts`, `payments.ts`): `CUSTOMER_PRIVACY_VERSION`, `newCustomerGoodsLimit`, `isOverGoodsCap`, `defaultPaymentChoice`, `trackRecordLabel`, `validateCustomerName`, `doorGoodsCentavos`. `PHASE1_BOGO.newCustomerGoodsCapPhp` and `newCustomerUntilDelivered`.
  - **Mobile:**
    - New screens: `app/(auth)/name.tsx` (name and privacy consent) and `app/privacy.tsx`.
    - The entry redirect sends customers with no name or no consent to the Name step. `ProfileRetry` has Try again and Sign out.
    - The Account tab has a name edit.
    - The Pabili form has a payment choice, "I'll pay the store myself". It also shows the cap hint.
    - Riders see a `CustomerLine` with the customer's record and confirm an over-limit receipt.
  - **Web-admin:**
    - New Customers page: list, Suspend / Reinstate.
    - Settings → New customers.
    - Resolving a cancel case asks "Was this the customer's fault?".
    - Over-limit badges.
  - **Docs:** ADR-033, F1.11 row, PAYMENTS, PHASE1_LOCKED, DATABASE, COMPLIANCE, PILOT, TEST_CHANGES.

## Decisions
- The starter cap is **per errand**, not a total across open errands. This follows the spec wording and is still an open product question.
- `customer_prefund_rider` is refused for every customer until prefund verification exists (F6.2). The RLS review found it bypassed the cap.
- The admin Customers page leaves out riders who never ordered. `profiles.role` defaults to `customer` for everyone.
- The Name and consent redirect runs in the customer flavor only.
- A pay-the-store Pabili can't attach a seller proof yet: `customer_attach_seller_proof` is Padeliver-only and needs a migration.
- Only cancel cases that ops marks `customer_at_fault = true` count as no-shows.

## Not done / loose ends
- **Web-admin must be redeployed from staging now.** The old admin calls the dropped 5-argument `admin_resolve_cancel_case`, so resolving a cancel case fails until then.
- Ship the mobile build after web-admin. Old builds keep working.
- Nothing has been tried on a phone or in the browser: sign-up Name step, ₱300 refusal, pay-the-store, rider over-limit confirm, admin suspend and no-show.
- **Launch blocker:** the final privacy notice text (`CUSTOMER_PRIVACY_NOTICE` is a draft; see `docs/COMPLIANCE.md`).
- **Open product questions:** a per-customer total cap; seller proof on a pay-the-store Pabili.
- **Deferred minors (from the final review):**
  - The Account name edit sends the consent version without showing the box. Fix this before the first `CUSTOMER_PRIVACY_VERSION` bump.
  - `admin_customers` has no paging.
  - A colluding rider can lift the cap with two tiny delivered errands.

## Verification
- `pnpm typecheck` 3/3.
- `pnpm test`: shared 225, mobile 88, web-admin 23. `pnpm check:tests`: all 239 in place.
- `pnpm test:db:hosted` after the push: every SQL file ok, including `customer_profile_trust` 41/41, `customer_starter_cap` 47/47, `customer_over_cap_receipts` 20/20 and `customer_track_record` 30/30.
- `supabase migration list --linked`: all 40 on hosted.
- PR 32 CI: 2/2 passing.

## For Dev B
- Pull `staging`. The 4 migrations above are already on hosted, so don't push them again.
- `admin_resolve_cancel_case` now takes 6 arguments (`p_customer_at_fault`), and `rider_submit_receipt` has `p_confirm_over_cap` (default `false`).
- `create_errand_v2` refuses `customer_prefund_rider` and suspended customers, and refuses a cash-on-delivery Pabili over ₱300 for customers with fewer than 2 delivered errands. Keep test COD orders at ₱300 or less, or deliver 2 first.
- If `pnpm typecheck` fails on a route under `(auth)/name` or `privacy`, your local `.expo/types/router.d.ts` is stale. Run `expo start` once to regenerate it.
- Switching mobile flavors on web needs `--clear`, or Metro serves the other flavor's cached bundle.
