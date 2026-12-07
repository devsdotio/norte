# Rewards, referrals and ratings — design

**Date:** 2026-12-07 · **Features:** new rewards feature (promos pulled from F8.5 into Phase 1), F7.3 ratings · **Phase:** 1 (Bogo)
**Status:** Draft for approval · **Build order:** third (tests → Pabili ordering v2 → this)

## Why

Bogo customers and riders can also use Angkas, Grab or Move It. The developer is equally worried about
losing either side: in a small town, losing customers starves riders, and losing riders leaves
customers waiting. Norte needs reasons to come back that the big apps don't give a small town, at a
cost Norte can carry.

**What a reward costs Norte.** Norte's only income is 12% commission on the delivery fee (ADR-010,
about ₱6.60 on a ₱55 delivery). The customer pays the rider in cash, so a discount for the customer
means Norte pays the rider the difference. A free ₱55 delivery costs as much as about 8 errands of
commission. Rewards therefore run on a budget ops sets, and are mostly small.

**How people will hear about Norte (developer, 2026-12-07):** riders spreading it to the people they
already deliver for, and Facebook pages and groups in Bogo.

## Goals

1. Customers have a reason to order again soon after an order, and to bring friends.
2. Riders have a reason to take Norte jobs over other apps' jobs, and to bring their regular customers.
3. Regulars (*suki*) find their rider easily. This is Norte's difference from apps that only broadcast
   (ADR-027).
4. Riders and customers rate each other, and good riders are visible.
5. Norte never spends more on rewards in a month than ops allowed.

## Non-goals

- Cash payouts to riders (credit only, ADR-028; cash-out stays later).
- Points, tiers or a store for spending points.
- Merchant-funded promos and paid featured placement (stay F8.5, Phase 2).
- Surge pricing or dynamic discounts.

## Anti-goals

- **Rewards earned by fake errands.** A rider and a friend placing errands to collect vouchers or
  bonuses must not pay off.
- **The client deciding or sending a discount** (ADR-016). The server picks and applies it.
- **A rider out of pocket** because the customer used a voucher.
- Spending past the budget because two errands claimed the last of it at the same time.
- Ratings used to punish riders automatically (a person decides, as with suspensions).

## Approaches considered

| Question | Options | Decision |
|----------|---------|----------|
| Funding | **small monthly budget set by ops** · invest to grow (accept losses) · no money rewards | **Budget** (developer, 2026-12-07) |
| Paying the rider for a discount | **add it to the rider's commission credit** · weekly GCash payout · rider shares the cost | **Credit now, withdrawable later** (developer, 2026-12-07): promo and bonus credit is tracked apart so it can be cashed out once payouts exist |
| Referral delivered by the referring rider | **pay, with limits** · only if another rider delivers · pay on the 2nd errand | **Pay, with limits** (developer) |
| Top-rider badge | **build ratings now** · badge later | **Ratings now** (developer) |

## Design

### 1. Customer rewards

All amounts, counts and time windows are **ops-set and versioned**, like fares. The values below are
the pilot defaults.

| Reward | Earned when | Worth |
|--------|-------------|-------|
| Welcome | new account | ₱20 off the delivery fee, first 2 errands |
| Come back | an errand is delivered | ₱10 off the next errand placed within 7 days |
| Every 10th | the 10th, 20th, … delivered errand | free delivery fee, up to ₱60 |
| Refer a friend | the friend's first errand is delivered | ₱20 off for each of them |
| Promo code | ops creates a code (Facebook campaigns) | amount; expiry; max uses; new customers only or anyone |

- **One reward per errand.** At quote time the server picks the customer's best usable reward, and
  the fee screen shows it: "Welcome promo −₱20 · Delivery ₱35". A promo code is typed on the form and,
  if valid, replaces the automatic choice when it's worth more.
- **Discounts come off the delivery fee only**, never the goods. The fee can't go below ₱0.
- **How a reward is bound to the order:**
  - The quote **previews** the reward.
  - `create_errand_v2` **reserves** it. If it's gone by then (used on another errand, or expired),
    creation is refused with "Your promo changed, please check the fee again" and the app re-quotes.
    The fee the customer confirmed never changes silently.
  - The reserved reward is **spent** on delivery, and **released** back to the customer on cancel.
    This is the same lifecycle as the float hold and the commission hold.
  - A re-pick after a decline keeps the same reservation.
- **Promo codes:**
  - Applied on the form (`customer_apply_promo_code`), which issues a voucher for that customer and
    commits its budget.
  - The voucher then follows the same reserve/spend/release lifecycle.
  - A code is used once per customer.
- **Customer referral:**
  - Every customer has a referral code and share link in Account.
  - A code can be entered on the Name step at sign-up, or in Account until the customer's first
    errand is created.
  - A customer can have one referrer only (a rider or a customer), and gets one welcome promo
    whichever code they used.

### 2. Rider rewards

| Reward | Earned when | Worth |
|--------|-------------|-------|
| Milestone | every 20 delivered jobs | the next 3 jobs carry no commission |
| Weekly goal | 15 delivered jobs Mon–Sun (Asia/Manila) | ₱50 credit |
| Rider referral | a customer who signed up with the rider's code gets their first **counted** errand delivered, by any rider, including the referrer | ₱20 credit; at most 10 paid referrals per rider per month |
| Suki priority | a customer has 3+ delivered errands with the rider | the rider is listed first in that customer's picker (free) |
| Top rider badge | rating and record thresholds (§4) | badge in the picker (free) |

- **Rider referral code/QR:** each verified rider gets a short code and a QR in the app. A customer who
  signs up with it gets the welcome promo and starts as that rider's suki: the rider shows first for
  them, before reaching 3 errands.
- **Commission-free jobs:**
  - One is used when the rider **accepts**: the commission hold is ₱0, and the waived amount is
    recorded so ops sees the cost.
  - If the job is cancelled, the free job goes back to the rider.
  - Free jobs still count toward the next milestone and the weekly goal.
  - Milestones stack: free jobs earned add up.
- **Counting:** milestones, the weekly goal and suki count only **counted** errands (§6).

### 3. How the rider is paid for a customer discount

On delivery, when the errand used a customer reward, the rider collects the discounted fee at the door.
Norte adds the discount to the rider's credit as a new ledger kind, **`promo`**, with the errand
reference (append-only, ADR-028). The rider's commission is still 12% of the **full** locked fee, so
their earnings don't fall because a customer used a voucher. - **Withdrawable later:** promo and bonus credit is kept as its own total, apart from GCash top-ups,
  so it can be cashed out once rider payouts exist (a later F6 item). Until then it offsets
  commission like any credit.
- **Credit counts as available credit**, including toward the ₱200 online minimum (ADR-028).
- **Before accepting**, the rider sees what they'll earn, for example "You earn ₱55: ₱35 cash + ₱20
  credit". The job offer and the picker show the full fee.
- The earnings screen shows "₱20 promo added to your credit".

### 4. Ratings (F7.3)

- After delivery, the customer and the rider can each rate the other 1–5 stars, with an optional short
  comment. Each side rates once per errand, within 7 days.
- Customers see a rider's average and count in the picker once the rider has 5 or more ratings.
  Riders see the customer's average next to the track record (ADR-033).
- **Top rider badge:** average ≥ 4.7 over the last 30 ratings, at least 20 ratings, and no
  rider-at-fault cancels in the last 30 days. All thresholds are ops-set.
- **Rider fault on cancels:** ops already answers "Was this the customer's fault?" when resolving a
  cancel case (ADR-033). It gains "Was this the rider's fault?", stored as
  `errand_cancel_cases.rider_at_fault`. Cases resolved before this change count as not at fault.
- **Blind ratings:** neither side sees the other's rating of them for a single errand. Riders and
  customers see only averages. Comments are seen by ops only.
- **Which errands can be rated:** delivered errands only, not cancelled ones.
- **Low rating:** 2 stars or below goes to the ops list (threshold ops-set).
- Low ratings go to an ops list. Ops decides any action; nothing is automatic.
- Ratings are written through an RPC that checks the rater was on that delivered errand.

### 5. Budget

- Ops sets a **monthly reward budget** (₱, Asia/Manila calendar month) in Settings.
- Every cost is recorded against it when it is incurred: promo credit to riders, commission waived,
  rider bonuses.
- **Committing the cost:** issuing a reward **commits its face value** to the month it is issued in,
  under a lock, so two issues can't overspend it. This covers welcome, come back, every 10th,
  referral, rider bonuses, milestone free jobs (3 × the zone's commission on the base fee) and each
  promo code use.
  - When the reward is spent, the actual cost replaces the commitment.
  - When it **expires** unused, the commitment is released.
  - **Expiry defaults:** welcome and referral vouchers 30 days, come back 7 days, every 10th 30 days,
    free jobs 60 days.
- When the budget is used up:
  - no new rewards are issued, and ops sees "budget used";
  - **rewards already issued still work** (they were promised, and their face value was already
    committed);
  - promo codes stop working too, with "This promo has ended".
- Ops sees the month's total by reward type and the remaining budget.

### 6. Anti-abuse rules

A delivered errand is **counted** when all of these hold (thresholds ops-set). The check runs once,
in the settle RPC, and is stored on the errand (`reward_counted`). Only counted errands earn
rewards and advance milestones, the weekly goal, every 10th and suki. A discount already reserved on a
non-counted errand is still honoured, because it was promised.

- it has a **drop-off photo** (ADR-031);
- **goods are at least a minimum** for Pabili (default ₱50). Padeliver counts by fee only;
- the customer–rider pair is **under a daily limit** of counted errands (default 2 a day);
- neither account is suspended at delivery.

Also:

- **Referral:**
  - The friend's account must be new: its phone has never belonged to another Norte profile,
    including deleted ones, so phone hashes are kept on deletion.
  - Rider referrals pay at most 10 times per rider per month.
- **Promo codes:** one use per customer; codes are case-insensitive and can't be guessed in sequence.
- Ops gets a list of pairs at the daily limit and riders with unusual bonus earnings.

## Data and RPC summary (for the builder)

- **Tables:**
  - `reward_rules` (versioned settings);
  - `customer_rewards` (issued, reserved, spent, released, expired);
  - `promo_codes`, `promo_code_uses`;
  - `referral_codes` and the referral link on `profiles`;
  - `rider_reward_progress` (milestones, weeks);
  - `ratings`;
  - `reward_budget_months`.
- **Ledger:** `rider_credit_ledger` gets entries `promo`, `bonus` and `commission_waived`. The ledger
  column is `entry`; its check constraint widens.
- **Cancel cases:** `errand_cancel_cases.rider_at_fault`.
- **RPCs:**
  - reward choice inside `quote_delivery` and `create_errand_v2`;
  - reserve/spend/release inside the existing errand status RPCs;
  - `customer_apply_promo_code`;
  - `rate_errand`;
  - `admin_set_reward_rules`, `admin_create_promo_code`, `admin_reward_report`;
  - the rider's referral code read.
- Every new function and table is added to the permission matrix.

## Tests (ADR-012)

- **Shared:** best-reward choice, discount math (never below ₱0, fee only), milestone and week counting
  (Asia/Manila), badge thresholds. Property tests for discount math.
- **SQL:**
  - reward reserved → spent / released on each errand outcome;
  - rider promo credit equals the discount;
  - commission on the full fee;
  - budget lock under concurrent issue;
  - anti-abuse filters (no photo, low goods, pair limit, suspended);
  - promo code one-per-customer;
  - referral rules;
  - rating only by the errand's own customer or rider, once.
- **Races:** two errands claiming the last of the budget; the same reward applied twice.
- **E2E:** welcome promo on the first order, every-10th, a promo code, a rider referral, rating after
  delivery.

## Docs to update

- `docs/DECISIONS.md`: ADR "Rewards and budget" (amends ADR-028 ledger kinds) and ADR "Ratings".
- `docs/FEATURES.md` + `docs/PHASE1_STATUS.md`: the new rewards feature in Phase 1 (F8.5 keeps
  merchant placement); F7.3 planned.
- `docs/PHASE1_LOCKED.md`: reward defaults, anti-abuse defaults, badge thresholds.
- `docs/PAYMENTS.md`: door total with a discount, promo credit to the rider, commission on the full
  fee, commission-free jobs, budget.
- `docs/DATABASE.md`: the planned tables.
- `docs/COMPLIANCE.md`: ratings and comments (moderation, who sees them).
- `docs/RISK_SCENARIOS.md`: reward abuse rows.

## Left to the builder

- Promo code format and length.
- Screen layout of rewards on the fee screen, the rider's rewards/progress screen and the QR.
- How the rider referral link reaches sign-up (deep link vs typed code; both acceptable).
