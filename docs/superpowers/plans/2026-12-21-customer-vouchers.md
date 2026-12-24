# Customer vouchers (F9.1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Customers get delivery-fee vouchers (welcome, come back, every 10th, ops promo codes) that cannot be duplicated, cloned, replayed, raced, farmed or forged, and the rider is never out of pocket.

**Architecture:** A voucher is a database row owned by one customer, never a token the client holds. Its state changes only inside `SECURITY DEFINER` functions: `quote_delivery` previews it, `create_errand_v2` reserves it under a row lock, and one trigger on `errands.status` spends it (on delivery) or releases it (on any cancel), so no settle or cancel path can be missed. Spending writes a `promo` entry to the append-only rider credit ledger, keyed so it can happen only once per errand. Issuing commits budget under a lock on the month's row.

**Tech Stack:** Supabase Postgres (RLS, plpgsql, pgTAP, pg_cron), `@norte/shared` (TypeScript + Vitest), Expo RN (`apps/mobile`), Next.js (`apps/web-admin`).

**Spec:** `docs/superpowers/specs/2026-12-07-rewards-ratings-design.md` §1, §3, §5, §6 (ADR-039). This plan builds the customer half of F9.1. Customer referrals (needs referral codes), rider rewards (F9.2) and ratings (F7.3) are other plans.

## Decided — Norte pays the full discount (developer, 2026-12-21)

Riders never share the cost of any voucher, holiday campaigns included: `promo` credit always equals `applied_centavos` (ADR-039, confirmed). Do not add a rider-share column. Holiday campaigns change only the discount size (up to 50% off the fee, with a peso cap), never who pays. Research considered:
- **Grab PH:** paid 100% of mandated discounts at first, split 50/50 with drivers from July 2023, and drivers carried 64% from June 2024; drivers complained publicly ([PCIJ](https://pcij.org/2025/01/19/grab-joyride-get-express-admit-making-drivers-absorb-passenger-discounts/)).
- **Shopee:** platform vouchers cost sellers nothing. In big campaigns (11.11, 12.12) sellers are enrolled in "co-fund" vouchers split 50:50 unless they opt out ([BigSeller](https://bigseller.com/blog/articleDetails/4358/shopee-free-trial-co-fund-voucher.htm), [Prosperna](https://www.prosperna.com/blog/shopee-lazada-seller-funded-vouchers-margins)).
- **Foodpanda PH:** its terms say a voucher waives the delivery fee but don't say who pays ([terms](https://www.foodpanda.ph/contents/terms-and-conditions.htm)). No public source on rider pay.

Why: Norte competes with Grab and Move It for the same Bogo riders, and making drivers absorb discounts is what Grab PH was publicly criticised for. The monthly budget caps Norte's cost instead.

## Before Task 1 (not code)

- **F9.1 is claimed by Rendyll** (WORKBOARD → Dev A → "Design round … 3. Rewards and ratings"). Get their OK and move the claim before starting. Branch `xyp/customer-vouchers`.
- Ask the developer for the pilot numbers if they differ from the spec defaults below, and add them to `docs/PHASE1_LOCKED.md` in Task 9.

## Global Constraints

- Money is `bigint` centavos in SQL and `*Centavos: number` in TS. No floats.
- The client never sends an amount, a voucher id or a discount. It sends only a promo code string (on apply) and a `quote_id` (on create). (ADR-016)
- Discount comes off the **delivery fee only**, never goods or service fee; the fee after discount is `>= 0`.
- **One voucher per errand.** The server picks the best usable one; a typed code wins only if it is worth more.
- **Commission stays 12% of the full locked fee.** The rider gets `promo` credit equal to the discount. (ADR-028, ADR-039)
- Pilot defaults (ops-set, versioned in `reward_rules`): welcome ₱20 × 2 errands, 30 days; come back ₱10, 7 days; every 10th counted errand 40% off up to ₱60, 30 days; every non-holiday voucher at most 40% of the fee (developer, 2026-12-21); counted errand = drop-off photo, Pabili goods ≥ ₱50, ≤ 2 counted a day per customer–rider pair, neither side suspended.
- Budget: Asia/Manila calendar month. Over budget → no new vouchers, promo codes answer "This promo has ended"; vouchers already issued still work.
- User-facing errors (exact copy): `Your promo changed, please check the fee again` · `This promo has ended` · `That code doesn't work` · `You already used this code` · `Too many tries. Try again in an hour.` · `This promo is for new customers`.
- Every new table: RLS on, no client `insert/update/delete` policy. Every new function: in `supabase/tests/permission_matrix.test.sql`; internal helpers and trigger functions have `EXECUTE` revoked from `anon, authenticated`.

## Threat model — what each layer stops

| Attack | Stopped by |
|--------|-----------|
| Edit the request to send a bigger discount or someone's voucher id | Client sends neither. Discount is computed in SQL from the voucher row and the locked fee. |
| Write to `customer_vouchers` directly | RLS: select own rows only; no write policies; table grants revoked. |
| Use one voucher on two errands at once (two phones, double tap, replay) | `create_errand_v2` locks the voucher row `for update` and requires `status = 'issued'`; plus unique index `(errand_id) where status in ('reserved','spent')` and `(id)` can only be reserved once. Race test in `scripts/e2e/races.mjs`. |
| Reuse a quote after its voucher was spent | Quote stores `voucher_id`; create re-checks the voucher, refuses with `Your promo changed…`. Quotes are already single-use (`used_at`). |
| Rider credited twice (settle retried, two settle RPCs) | Ledger unique index `(job_kind, job_id, entry)` widened to include `promo`; trigger fires only on the transition into `delivered`. |
| Cancel after delivery to get the voucher back | Release only on transition into a cancelled status from a non-final status; a `spent` voucher never changes again (check in `voucher_release_for_errand`). |
| Redeem one promo code twice | Unique `(promo_code_id, customer_id)` on `promo_code_uses`. |
| Over-redeem a capped code with many accounts at once | `customer_apply_promo_code` locks the `promo_codes` row `for update` and checks `uses_count < max_uses`. |
| Guess codes | Codes are 8 chars from `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (no 0/O/1/I/L), generated server-side; 5 failed tries per customer per hour, logged in `promo_code_attempts`. |
| Clone accounts for repeated welcome / new-customer promos | Phone OTP is the identity. `voucher_identity_claims(phone_hash, kind)` is unique, and the hash survives account changes; a phone that ever claimed a welcome never gets another. "New customers only" codes require no prior claim on that phone and 0 delivered errands. |
| Farm come-back / every-10th with a friend acting as rider | Only **counted** errands (`errands.reward_counted`, set once in the settle trigger) issue vouchers; pair limit 2/day; suspended accounts never count. |
| Spend past the month's budget with parallel issues | `voucher_issue` locks the `reward_budget_months` row `for update`, commits face value, refuses past the limit. |
| Expired voucher still used | `quote_delivery` and `create_errand_v2` both require `expires_at > now()`; cron expires and releases budget. |
| False "item missing" complaints to get a sorry voucher (reported on Foodpanda PH) | No compensation vouchers exist; ops cannot issue a voucher to a named customer. Refunds stay in the cancel-case flow. |
| SIM farm: many fresh accounts, each spending its welcome voucher at the same address | Phone hash stops repeats per SIM only, so `admin_reward_report` flags drop-off pins within 30 m where welcome or new-customer vouchers from 3+ customers were spent in 30 days. Ops decides; nothing is automatic. |
| Ops insider abuse | `admin_*` RPCs check `profiles.role = 'admin'`; every promo code and void stores `created_by`; ops cannot issue vouchers to a named customer in this plan. |

Not built (on purpose): device fingerprinting (spoofable, privacy cost, phone OTP already binds identity); per-voucher signed tokens (nothing leaves the server to sign).

Background (vendor-heavy; no Bogo data): multi-accounting is the main way promos get abused, and generous new-user promos are the main target ([Incognia](https://www.incognia.com/blog/promo-code-abuse), [Stripe](https://stripe.com/en-cn/resources/more/account-and-promotion-abuse)). In the Philippines, Grab has banned accounts for multi-accounting ([Inquirer](https://newsinfo.inquirer.net/1240010/grab-philippines-on-suspended-accounts/amp)), and its merchant code bans self-ordering ([Grab](https://grab.com/ph/terms-policies/code-of-conduct-merchant)). Riders have reported sorry-voucher scams ([Daily Guardian](https://www.dailyguardian.com.ph/blog/food-panda-riders-appeal-for-help-against-scams)). Keeping the welcome voucher small (₱20) limits what a farmed account is worth.

## Review Focus

1. **Settle and cancel at the same moment** — exactly one of spend/release happens; voucher ends `spent` or `issued`, never both, rider credit only if `spent`. Test in Task 4 (races).
2. **Fee smaller than the voucher** (short trip, ₱20 voucher on a ₱15 fee) — discount = fee, door fee ₱0, rider credit = discount actually applied, not face value. Test in Tasks 1 and 4.
3. **Fee changes after the quote** (rider-basis fee, Fastest rider re-pick, decline + re-pick) — discount is recomputed from the fee locked at accept; reservation stays on the same errand. Test in Task 4.
4. **Voucher expires while reserved** — a reserved voucher is honoured (it was promised); cron expires only `issued` rows. Test in Task 5.
5. **Budget runs out while vouchers are reserved** — those still spend; only new issues stop. Test in Task 3.

## File Structure

| File | Responsibility |
|------|----------------|
| `packages/shared/src/domain/vouchers.ts` (+ `.test.ts`, `.property.test.ts`) | Discount math, best-voucher pick, door total, counted-errand rule, code normalise/format — the single source the apps import |
| `supabase/migrations/20260101090000_customer_vouchers_schema.sql` | Tables, RLS, rules, budget, identity claims, ledger `promo` entry |
| `supabase/migrations/20260101100000_customer_vouchers_issue.sql` | `voucher_issue`, welcome, `customer_apply_promo_code`, counted-errand + come back / every 10th |
| `supabase/migrations/20260101110000_customer_vouchers_lifecycle.sql` | `quote_delivery` / `create_errand_v2` changes, status trigger (reserve → spend/release), rider `promo` credit |
| `supabase/migrations/20260101120000_customer_vouchers_admin.sql` | Expiry cron, `admin_*` RPCs |
| `supabase/tests/customer_vouchers.test.sql` | pgTAP: RLS, issue, apply, lifecycle, budget, expiry |
| `scripts/e2e/races.mjs` | Add voucher races |
| `apps/mobile/src/lib/vouchers.ts`, `apps/mobile/app/(customer)/request.tsx`, `apps/mobile/app/(customer)/vouchers.tsx` | Customer UI |
| rider job offer / earnings components (find with `graphify explain "earnings.ts"`) | "₱35 cash + ₱20 credit" |
| `apps/web-admin/src/app/promos/` | Ops: rules, budget, codes, report |

---

### Task 1: Shared voucher domain

**Files:**
- Create: `packages/shared/src/domain/vouchers.ts`, `vouchers.test.ts`, `vouchers.property.test.ts`
- Modify: `packages/shared/src/index.ts` (export), `packages/shared/src/config/pilot-bogo.ts` (reward defaults under `PHASE1_BOGO.rewards`)

**Interfaces — Produces:**
```ts
export type VoucherKind = 'welcome' | 'come_back' | 'every_tenth' | 'promo_code';
export type VoucherStatus = 'issued' | 'reserved' | 'spent' | 'released' | 'expired' | 'void';
export interface UsableVoucher { id: string; kind: VoucherKind; faceCentavos: number; expiresAt: string }
export function discountCentavos(feeCentavos: number, faceCentavos: number, percentOff?: number): number; // min(fee, face, percentOff ? floor(fee*pct/100) : ∞), >= 0; percentOff 1..50 else throws
export function pickBestVoucher(vouchers: UsableVoucher[], feeCentavos: number, now: Date): UsableVoucher | null; // max discount, then earliest expiry
export function riderSplit(feeCentavos: number, discount: number): { cashCentavos: number; creditCentavos: number };
export function isCountedErrand(e: { hasDropoffPhoto: boolean; kind: 'pabili' | 'padeliver'; goodsCentavos: number; pairCountedToday: number; anySuspended: boolean }, rules: { minGoodsCentavos: number; pairDailyLimit: number }): boolean;
export function normalizePromoCode(input: string): string;   // trim, uppercase, strip spaces/dashes
export const PROMO_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
```

- [ ] **Step 1: Write failing tests** — `discountCentavos(1500, 2000) === 1500`; `discountCentavos(5500, 2000) === 2000`; `discountCentavos(0, 2000) === 0`; `discountCentavos(5500, 6000, 50) === 2750`; `discountCentavos(5500, 2000, 50) === 2000`; `discountCentavos(5500, 2000, 51)` throws; `pickBestVoucher` ignores `expiresAt <= now`, prefers ₱20 over ₱10, ties → earlier expiry, empty → `null`; `riderSplit(5500, 2000)` → `{cash: 3500, credit: 2000}`; `isCountedErrand` false for each single failing condition (no photo; Pabili goods 4999; pair 2; suspended) and true for Padeliver with goods 0; `normalizePromoCode(' bogo-2026 ')` → `'BOGO2026'`. Property test: for any non-negative ints, `0 <= discount <= fee` and `cash + credit === fee`.
- [ ] **Step 2:** `pnpm --filter @norte/shared test vouchers` → FAIL (module not found).
- [ ] **Step 3:** Implement. Rule values in SQL mirror `PHASE1_BOGO.rewards`; add one test that the SQL defaults in Task 2's `reward_rules` seed equal these (follow the `fare-cases.generated.json` pattern if a generated fixture is simpler).
- [ ] **Step 4:** `pnpm --filter @norte/shared test` → PASS; `pnpm typecheck` → PASS.
- [ ] **Step 5:** Commit `F9.1: shared voucher domain`.

### Task 2: Schema, RLS, budget, identity claims

**Files:** Create `supabase/migrations/20260101090000_customer_vouchers_schema.sql`, `supabase/tests/customer_vouchers.test.sql`; Modify `supabase/tests/permission_matrix.test.sql`. Use the `new-migration` skill.

**Interfaces — Produces (tables):**
- `reward_rules` (versioned like `zone_fare_config`: `id, zone_id, welcome_face_centavos, welcome_count, welcome_days, come_back_face_centavos, come_back_days, every_tenth_cap_centavos, every_tenth_days, min_goods_centavos, pair_daily_limit, active_from, created_by`); seed Bogo with the Global Constraints defaults.
- `reward_budget_months (month date pk, limit_centavos bigint, committed_centavos bigint default 0, spent_centavos bigint default 0, check committed_centavos >= 0)`.
- `customer_vouchers (id uuid pk, customer_id → profiles, kind, face_centavos bigint check > 0, status, errand_id uuid null, applied_centavos bigint null, budget_month date, issued_at, expires_at, reserved_at, spent_at, released_at, source_promo_code_id null, source_errand_id null, created_by null)`; unique `(errand_id) where status in ('reserved','spent')`; unique `(customer_id, kind, source_errand_id) where source_errand_id is not null` (one come back / every 10th per source errand); check `status in ('reserved','spent') = (errand_id is not null)`.
- `customer_vouchers` also gets `percent_off smallint null check (percent_off between 1 and 50)` (holiday vouchers: discount = `least(fee * percent_off / 100, face_centavos)`, where face is the peso cap) and `void_reason text`, `voided_by uuid`, `voided_at`.
- `reward_campaigns (id, name, starts_at, ends_at, max_percent_off smallint check (max_percent_off between 1 and 50), created_by, check ends_at > starts_at)`. Only codes linked to a campaign may use `percent_off`, and only while the campaign runs.
- `promo_codes (id, campaign_id null → reward_campaigns, percent_off null, code text unique check code ~ '^[A-Z2-9]{6,12}$', face_centavos, max_uses, uses_count default 0, new_customers_only bool, starts_at, ends_at, voucher_days, created_by, disabled_at)`.
- `promo_code_uses (promo_code_id, customer_id, voucher_id, used_at, primary key (promo_code_id, customer_id))`.
- `promo_code_attempts (customer_id, attempted_at, ok bool)` + index `(customer_id, attempted_at desc)`.
- `voucher_identity_claims (phone_hash text, kind text, customer_id, claimed_at, primary key (phone_hash, kind))` — `phone_hash = encode(extensions.digest(phone || pepper, 'sha256'), 'hex')`, pepper read from Vault secret `voucher_phone_pepper` inside a definer helper `voucher_phone_hash(p_user uuid) returns text`.
- `errands.reward_counted boolean null` (set once at delivery).
- `rider_credit_ledger.entry` check widens to add `'promo'`; recreate `rider_credit_ledger_job_entry_idx` with `entry in ('hold','release','commission','promo')`.

- [ ] **Step 1: Failing pgTAP** — as an authenticated customer: `select` sees only own vouchers; `insert`/`update`/`delete` on `customer_vouchers`, `promo_codes`, `promo_code_uses`, `voucher_identity_claims`, `reward_budget_months` all throw 42501; anon sees nothing; `promo_codes` is not readable by customers (codes are checked only through the RPC); two `promo` ledger rows for the same errand throw 23505.
- [ ] **Step 2:** `pnpm test:db:hosted` (or `npx supabase test db`) → FAIL.
- [ ] **Step 3:** Write the migration. Revoke all table grants from `anon, authenticated` and grant only `select` on `customer_vouchers`.
- [ ] **Step 4:** Tests PASS, including `permission_matrix`.
- [ ] **Step 5:** Commit `F9.1: voucher schema and RLS`.

### Task 3: Issuing — welcome, promo codes, come back, every 10th

**Files:** Create `supabase/migrations/20260101100000_customer_vouchers_issue.sql`; extend `customer_vouchers.test.sql`.

**Interfaces — Produces:**
- `voucher_issue(p_customer uuid, p_kind text, p_face bigint, p_days int, p_source_errand uuid, p_promo uuid) returns uuid` — internal (EXECUTE revoked). Locks `reward_budget_months` row for the Manila month (`insert … on conflict do nothing` then `select … for update`), returns `null` without issuing when `committed + p_face > limit`; else commits and inserts.
- `customer_claim_welcome() returns int` — authenticated, `auth.uid()` must be a customer with a name set; inserts `voucher_identity_claims(voucher_phone_hash(auth.uid()), 'welcome')` — on conflict returns 0; else issues `welcome_count` vouchers, returns count. Called by the app after the Name step (idempotent, safe to call twice).
- `customer_apply_promo_code(p_code text) returns table(voucher_id uuid, face_centavos bigint, expires_at timestamptz)` — order of checks: attempt limit (5 failed in the last hour → `Too many tries…`), normalise, lookup (miss → log failed attempt, `That code doesn't work`), lock code row `for update`, disabled / outside window / `uses_count >= max_uses` → `This promo has ended`, `new_customers_only` and (phone has a welcome-or-promo-new claim by another profile or any delivered errand) → `This promo is for new customers`, existing use → `You already used this code`, `voucher_issue` null → `This promo has ended`; insert use, bump `uses_count`, log ok attempt.
- `voucher_on_counted_delivery(p_errand uuid)` — internal; called by Task 4's trigger after `reward_counted` is set true: issue come back (`source_errand_id = p_errand`); if this is the customer's 10th/20th/… counted errand, issue every 10th.

- [ ] **Step 1: Failing pgTAP** — welcome: second call returns 0; a second profile with the same phone hash (simulate by inserting the claim) gets 0. Promo: same customer twice → `You already used this code`; `max_uses = 1` and two customers → second gets `This promo has ended`; 6th wrong code within an hour → `Too many tries…`; lowercase with dash works; new-customers-only code refused for a customer with 1 delivered errand. Budget: limit ₱30, issue ₱20 then ₱20 → second returns null and `committed = 2000`. Come back: calling `voucher_on_counted_delivery` twice for one errand issues one voucher.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS. Add a race to `scripts/e2e/races.mjs`: two customers apply a `max_uses = 1` code at once → exactly one voucher, `uses_count = 1`.
- [ ] **Step 5:** Commit `F9.1: voucher issuing and promo codes`.

### Task 4: Quote, reserve, spend, release, rider credit

**Files:** Create `supabase/migrations/20260101110000_customer_vouchers_lifecycle.sql` (redefines `quote_delivery` from `20251204180000_fare_guards_service_fee.sql` and `create_errand_v2` from `20251206100000_customer_starter_cap.sql` — copy the latest bodies, change only what is listed); extend tests and `races.mjs`.

**Interfaces:**
- Consumes: Task 2 tables, `voucher_on_counted_delivery`.
- Produces: `delivery_quotes.voucher_id uuid null`, `delivery_quotes.discount_centavos bigint not null default 0`; `quote_delivery(...)` returns the two extra fields (best usable `issued` voucher, `expires_at > now()`, via the same rule as `pickBestVoucher`); `create_errand_v2(...)` unchanged signature; `errands_voucher_lifecycle()` trigger `after update of status on errands`.

- [ ] **Step 1: Failing pgTAP** —
  - quote picks the ₱20 over the ₱10; quote on a ₱15 fee shows discount 1500;
  - create with that quote → voucher `reserved`, `errand_id` set; a second create with another quote naming the same voucher → `Your promo changed, please check the fee again`;
  - delivered (through `settle_errand_at_door`, `rider_settle_errand` and `rider_settle_without_code`, one test each) → voucher `spent`, `applied_centavos = least(face, delivery_fee_centavos)`, one `promo` ledger row for the rider with that amount, commission row equals 12% of the **full** fee, budget `committed -= face`, `spent += applied`;
  - each cancel path (`cancel_active_errand`, `admin_cancel_errand`, `expire_stale_jobs`, `admin_resolve_cancel_case`) → voucher back to `issued`, `errand_id` null;
  - an update from `delivered` to anything never touches a `spent` voucher;
  - `reward_counted` is set once, true only when `isCountedErrand` rules hold, and only then is `voucher_on_counted_delivery` called;
  - the errand's rider is the same profile as its customer (one account has both sides, ADR-043) → not counted and no `promo` credit (a person must not pay themselves a discount).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. Trigger rules: `old.status <> 'delivered' and new.status = 'delivered'` → spend + counted check; `new.status` in the cancelled statuses and `old.status` not final → release. Spend/release `select … for update` the voucher and act only from `reserved`. The door total the rider collects subtracts `applied_centavos` — find where the settle RPCs and the rider app compute the door total and use `discountCentavos` / the stored `applied_centavos`; never recompute from the client.
- [ ] **Step 4:** Run → PASS. Races in `races.mjs`: (a) two creates with the same voucher at once → one errand reserves it, the other gets the promo error; (b) settle vs cancel at once → voucher `spent` xor `issued`, rider `promo` credit only if spent; (c) double settle → one `promo` row.
- [ ] **Step 5:** Commit `F9.1: voucher reserve/spend/release and rider promo credit`. Run the `rls-reviewer` subagent on Tasks 2–4 migrations before moving on.

### Task 5: Expiry and ops RPCs

**Files:** Create `supabase/migrations/20260101120000_customer_vouchers_admin.sql`; extend tests.

**Interfaces — Produces:**
- `expire_customer_vouchers()` — internal, `cron.schedule` every 15 min (follow `20251221090000_job_timeouts.sql`): `issued` and `expires_at <= now()` → `expired`, release `face` from its `budget_month` commit. Never touches `reserved`.
- `admin_set_reward_rules(...)` (new version row), `admin_set_reward_budget(p_month date, p_limit_centavos bigint)` (refuse below `committed + spent`), `admin_create_promo_code(p_face bigint, p_max_uses int, p_new_customers_only bool, p_starts timestamptz, p_ends timestamptz, p_voucher_days int) returns text` (server-generated code, retried on collision), `admin_disable_promo_code(p_id uuid)`, `admin_void_voucher(p_id uuid, p_reason text)` (only `issued`; reason required, at least 5 chars; releases its budget commit; stores `voided_by`),
  `admin_search_vouchers(p_query text, p_status text, p_limit int default 50)` (matches customer phone/name, promo code or errand id; returns each voucher with its timestamps: issued, reserved on errand X, spent / released / expired / voided by Y),
  `admin_upsert_campaign(p_id uuid, p_name text, p_starts timestamptz, p_ends timestamptz, p_max_percent_off smallint)` (refuses > 50 and overlapping campaigns); `admin_create_promo_code` gains `p_campaign_id uuid, p_percent_off smallint` (percent only with a running-or-future campaign and ≤ its `max_percent_off`), `admin_reward_report(p_month date)` (totals by kind, remaining budget, top 20 customers by vouchers, customer–rider pairs at the daily limit, drop-off pins within 30 m with welcome/new-customer vouchers from 3+ customers in 30 days).
- [ ] **Step 1: Failing pgTAP** — expiry: issued-past-expiry → expired and budget released; reserved-past-expiry untouched and still spends on delivery. Non-admin calling any `admin_*` → 42501. Budget below committed refused. Void of a reserved voucher refused; void without a reason refused; void releases budget. Search by code returns every voucher it issued. Campaign with 51% refused; percent code without a campaign refused; percent code applied after the campaign ends → `This promo has ended`.
- [ ] **Step 2–4:** Run FAIL → implement → PASS.
- [ ] **Step 5:** Commit `F9.1: voucher expiry and ops RPCs`.

### Task 6: Customer app

Run `ui-consistency:finding-patterns` first (fee screen in `request.tsx`, Account list rows, `Section`/`ListRow`/`TextField` from `src/components/kit`).

**Files:** Create `apps/mobile/src/lib/vouchers.ts` (wraps `customer_claim_welcome`, `customer_apply_promo_code`, select own vouchers — no other writes), `apps/mobile/app/(customer)/vouchers.tsx`; Modify `apps/mobile/app/(customer)/request.tsx` (fee breakdown + promo code field), the Name step (call `customer_claim_welcome` after save), Account tab (row "Your vouchers"), prototype fake backend (same functions).

- [ ] Fee screen shows `Welcome promo −₱20 · Delivery ₱35` from the quote's `discount_centavos` (format with `pesoFromCentavos`), never computed client-side.
- [ ] Promo field: apply → re-quote; shows the exact server error copy; disables the button while pending.
- [ ] On `Your promo changed…` from create: re-quote and show the new fee before the customer can confirm again.
- [ ] "Your vouchers": issued (with expiry), reserved ("On your current order"), last 10 spent/expired.
- [ ] `pnpm --filter @norte/mobile typecheck` and lint ratchet pass; check in the prototype (`pnpm --filter @norte/mobile dev`); run `unslop:unslop` on the new screens (no "🎉 New!" badges, gradient text or glow on the discount line), then `ui-consistency:verifying`.
- [ ] Commit `F9.1: customer voucher UI`.

### Task 7: Rider sees the split

**Files:** the job offer and earnings components (`graphify explain "earnings.ts"` to locate); `packages/shared/src/domain/earnings.ts` + test if earnings math lives there.

- [ ] Test: earnings for an errand with `applied_centavos = 2000` on a ₱55 fee → `You earn ₱55: ₱35 cash + ₱20 credit`; earnings history shows `₱20 promo added to your credit`.
- [ ] Rider job offer / picker show the full fee; collect-at-door amount uses `riderSplit`.
- [ ] Commit `F9.1: rider promo credit display`.

### Task 8: Web-admin Promos page

**Files:** `apps/web-admin/src/app/promos/` (page + server actions calling the Task 5 RPCs with the user's session, not the service role); sidebar entry.

- [ ] Budget card (limit, committed, spent, remaining), rules form (new version), codes table (create, disable, uses/max), report tables.
- [ ] **Vouchers** tab: search box (phone, name, code, errand id) + status filter → table with each voucher's history; "Void" on issued rows opens a dialog with a required reason.
- [ ] **Holiday campaigns** tab: list + create/edit (name, dates, max % off capped at 50); creating a code inside a campaign offers "% off (max N%) up to ₱cap".
- [ ] Run `ui-consistency:finding-patterns` first, and `unslop:unslop` + `ui-consistency:verifying` once the page is built.
- [ ] Playwright smoke in `apps/web-admin/e2e/`: create code → appears with 0 uses; disable → shows disabled; search a seeded customer's phone → their voucher listed; void it with a reason → status `void`; create a campaign at 60% → refused.
- [ ] Commit `F9.1: admin promos page`.

### Task 9: Docs and review

- [ ] `docs/DATABASE.md` (new tables, ledger `promo`), `docs/PAYMENTS.md` (mark ADR-039 discount parts built), `docs/PHASE1_LOCKED.md` (reward defaults), `docs/RISK_SCENARIOS.md` (M16, U7 → tested; add rows from the threat model), `docs/FEATURES.md` + `docs/PHASE1_STATUS.md` (F9.1 partial: referrals pending), `docs/COMPLIANCE.md` (phone hash kept for vouchers), README (Vault secret `voucher_phone_pepper` setup).
- [ ] `pnpm verify`, `pnpm test:e2e:races`, `pnpm check:tests` → all pass.
- [ ] `rls-reviewer` on the full migration diff; fix findings.
- [ ] `/handoff`.
