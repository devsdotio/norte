---
date: 2026-12-21
dev: Torresypther
agent: claude-code
branch: xyp/audit-fixes-rider-chat-ui (plan file untracked; build branch will be xyp/customer-vouchers)
features: [F9.1]
---

# Customer vouchers — implementation plan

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
