---
date: 2026-12-21
dev: Torresypther
agent: claude-code
branch: xyp/customer-vouchers (pushed up to `a9f9281`; build commits `c46dd61`..`6f40d1b` not pushed)
features: [F9.1]
---

# Customer vouchers — plan and build (F9.1)

## Goal
Plan customer-side vouchers (F9.1, ADR-039) so they can't be duplicated, cloned, replayed, raced or farmed.

## Done
- `docs/superpowers/plans/2026-12-21-customer-vouchers.md`: threat model (attack → layer that stops it), Review Focus, 9 tasks:
  shared `vouchers.ts` → schema/RLS (`customer_vouchers`, `promo_codes`, `promo_code_uses`, `promo_code_attempts`,
  `voucher_identity_claims`, `reward_rules`, `reward_budget_months`, ledger entry `promo`) → issuing
  (`voucher_issue`, `customer_claim_welcome`, `customer_apply_promo_code`) → lifecycle (`quote_delivery` /
  `create_errand_v2` changes, `errands` status trigger for spend/release) → expiry cron + `admin_*` RPCs →
  customer app → rider split display → web-admin Promos → docs.
- Web research (vendor-heavy) added two threat rows: sorry-voucher complaint scams (none exist in Norte) and
  SIM-farm welcome abuse (ops report flags shared drop-off pins).

## Decisions
- Spend/release through one trigger on `errands.status` instead of editing each of the 7 settle/cancel RPCs.
- Phone hash with a Vault pepper (`voucher_phone_pepper`) blocks repeat welcome/new-customer promos per phone.
- No device fingerprinting, no signed voucher tokens, no ops-issued compensation vouchers (reasons in the plan).
- Scope: customer referrals, rider rewards (F9.2) and ratings (F7.3) are separate plans.

- Later in the session: admin gets voucher search, void with a reason, and holiday campaigns (percent-off codes, at most 50%).
- **Decided (developer):** Norte pays the full discount on every voucher, holiday ones included; riders never share
  the cost (Grab PH and Shopee co-funding were looked at and rejected). Added as a dated line under ADR-039 in `docs/DECISIONS.md`.

## Not done / loose ends
- No code. Pilot reward numbers still the spec defaults — confirm before Task 2.
- Door-total computation site not located; Task 4 tells the builder to find it.

## Verification
- Markdown only; typecheck/tests not run.

## For Rendyll
- F9.1 sits in your "Rewards and ratings" claim. This plan covers its customer half; OK to hand F9.1 to Dev B,
  or would you rather build it from this plan?

## Build (later the same day)

The developer said to proceed (Rendyll not asked yet). Built inline from the plan, TDD per task:

- `c46dd61` shared `domain/vouchers.ts` (+ property tests), `PHASE1_BOGO.rewards`
- `4221c22` `20260101090000_customer_vouchers_schema.sql` — tables, RLS, ledger `promo`, helpers
- `a047193` `20260101100000_customer_vouchers_issue.sql` — budget-locked issue, welcome, promo codes, counted rewards
- `f128528` `20260101110000_customer_vouchers_lifecycle.sql` — quote preview / reserve / spend / release triggers, `settle_errand_at_door` subtracts the discount, `rider_errand_discount`
- `fd48046` `20260101120000_customer_vouchers_admin.sql` — expiry cron, `admin_*`
- `381b37a` app: Vouchers screen, promo field, discount lines, welcome claim after the Name step
- `df91a76` rider door screen: "Customer voucher −₱20 · You still earn ₱55: ₱35 cash + ₱20 Norte credit"; shared `CreditEntry.promo`
- `040f87d`, `012f9a7` admin Promos page (budget, campaigns, codes, voucher search/void, abuse signals); unslop polish
- `4368f6a` docs (status, DATABASE, PAYMENTS, PHASE1_LOCKED, RISK_SCENARIOS, COMPLIANCE, README Vault secret)
- `6f40d1b` fixes from the `rls-reviewer`: per-customer lock on the counted check, one welcome per account, campaign percent recheck

### Decisions (build)
- Triggers on `delivery_quotes` / `errands` instead of copying `quote_delivery` / `create_errand_v2`
- `customer_apply_promo_code` returns `error` text (a raise would roll back the failed-try row the rate limit counts)
- Admin RPCs take `p_admin_id` and are service-role only, like the other `admin_*`

### Verification
- SQL on hosted, rolled back (`--yes`, developer allowed): full suite 42 files green; `customer_vouchers` 90/90; `permission_matrix` 11/11
- `pnpm verify` exit 0 (typecheck, lint, shared 707, mobile 408, web-admin 31, both builds); `check-tests` OK

### Not done
- Race tests in `scripts/e2e/races.mjs` and the Playwright smoke (need the local Docker stack)
- Reward-rules form in admin (RPC exists); customer referrals; phone check
- Decided (developer): non-holiday vouchers capped at 40% of the delivery fee (every 10th becomes "40% off, up to ₱60"); holiday codes up to 50%
- Deferred minors from the review: budget clamps hide drift; cron/settle deadlock at month change (retryable); 5 tries/hour hardcoded in SQL

## For Rendyll
- F9.1 was built on `xyp/customer-vouchers` before your reply: please say if that's a problem
- The 4 migrations are **on hosted** (pushed 2026-12-21 after the developer set Vault `voucher_phone_pepper`; pg_cron `expire-customer-vouchers` every 15 min, `reward_rules` seeded). The app and admin code is still only on the branch: an old app build ignores the new quote fields, so nothing breaks before merge
- `settle_errand_at_door` is redefined (discount off the amount due); `errand_settlements` and `delivery_quotes` gain columns
