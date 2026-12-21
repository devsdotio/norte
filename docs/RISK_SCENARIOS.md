# Real-life risk scenarios

What can go wrong in Bogo, what Norte should do, and which test proves it. Written for the test-hardening
work (ADR-034, `docs/superpowers/specs/2026-12-07-test-hardening-design.md`). **Add a row whenever a
feature adds a new way to fail, and update the status when a test lands.**

**Status:** ✅ covered by a test · 🔶 partly covered · ⬜ no test yet · 📋 catalogue only (not tested by design)

**Test layers:**

| Short name | Layer |
|------------|-------|
| SQL | `supabase/tests/*.test.sql` |
| matrix | `supabase/tests/permission_matrix.test.sql` |
| race | `scripts/e2e/races.mjs` (CI `database` job) |
| flow | `scripts/e2e/` HTTP flows: `rider-flow.mjs` and the whole-flow tests in `scripts/e2e/flows/` (CI `database` job). They pick the rider with `customer_select_rider`, the path the app uses for flat and store → drop-off fares; a `customer_select_rider_v2` flow is a follow-up for when a zone uses a rider-basis fare |
| prop | fast-check property tests in shared |
| unit | Vitest |
| maestro / pw | nightly device and admin flows |

## Money

| ID | Scenario | What goes wrong | Expected behaviour | Test | Status |
|----|----------|-----------------|--------------------|------|--------|
| M1 | Fee changed after the customer confirmed it | Customer pays more than agreed; disputes | Fee locked from the quote; ops fare edits never touch existing errands (ADR-026) | SQL `delivery_quotes`, `fares` | ✅ |
| M2 | Client sends its own fee, discount or distance | Underpaid rider, lost commission | Server prices everything; the client sends only pins and budget (ADR-016) | SQL `delivery_quotes`; matrix | 🔶 |
| M3 | Shared fare math and SQL `fare_for_distance()` disagree | App preview ≠ locked fee | Generated cases compared both ways; SQL is correct | `fares` + prop mirror | 🔶 |
| M4 | Pay-the-store Pabili shows goods due at the door | Customer pays twice | `doorGoodsCentavos`: goods only for `pabili` + `rider_fronts_cod` | unit (shared, mobile) | ✅ |
| M5 | Rider fronts more than their declared cash | Rider can't pay the store | Float reserve on accept, tier caps (ADR-009) | SQL `errand_lifecycle` | ✅ |
| M6 | Commission held but never charged or released | Rider credit wrong | Hold → charge on delivery, release on cancel (ADR-028) | SQL `rider_credit` | ✅ |
| M7 | Hold released twice (cancel and settle at once) | Free credit | One wins; ledger sums never go negative | race `cancel and settle at once` | ✅ |
| M8 | New customer orders ₱3,000 COD and disappears | Rider loses cash | ₱300 starter cap until 2 delivered (ADR-033) | SQL `customer_starter_cap` | ✅ |
| M9 | Receipt total over the new-customer cap | Rider fronts beyond the cap unknowingly | Rider must confirm; errand stamped | SQL `customer_over_cap_receipts` | ✅ |
| M10 | Cancelled after the rider bought goods | Rider out of pocket, nothing recorded | "To settle" case, money counted spent | SQL `cancel_goods_cases` | ✅ |
| M11 | Receipt photo from another day or store | Inflated goods total | Camera-only receipt; ops sees photo; mismatch flow F6.5 | — | ⬜ |
| M12 | Same GCash reference used for two top-ups | Credit for nothing | Reference claimable once; admin approves | SQL `rider_credit` | ✅ |
| M13 | Top-up approved twice by a double click | Double credit | One ledger row | race `top-up approved twice` | ✅ |
| M14 | Reward used on two errands (ADR-039) | Budget leak | Reserve on create (guarded update), spend on delivery, release on cancel | SQL `customer_vouchers`; race test planned (needs Docker) | ✅ |
| M15 | Two errands claim the last of the reward budget | Overspend | Budget month locked `for update` on issue; every budget writer locks months before vouchers | SQL `customer_vouchers`; race test planned (needs Docker) | 🔶 |
| M16 | Discount leaves the rider short at the door | Rider earns less | Promo credit equals the discount; commission on the full fee; one `promo` row per errand (unique index) | SQL `customer_vouchers` | ✅ |
| M17 | One voucher used on two orders (double tap, two phones, replayed quote) | Norte pays twice | Reserve is a guarded `update … where status = 'issued'` + unique index per errand; refused with "Your promo changed" | SQL `customer_vouchers` (sequential; race test needs Docker) | 🔶 |
| M18 | Promo code guessed or over-redeemed | Budget drained | Server-made 8-char codes, 5 wrong tries an hour, code row locked, one use per customer, `max_uses` | SQL `customer_vouchers` | ✅ |

## Permissions

| ID | Scenario | What goes wrong | Expected behaviour | Test | Status |
|----|----------|-----------------|--------------------|------|--------|
| P1 | A new RPC ships callable by `anon` or every signed-in user | Anyone changes trust or money state | Every function has an expected grant; missing entry fails CI | SQL `permission_matrix` | ✅ |
| P2 | Customer reads another customer's errand, receipt or drop-off photo | Privacy breach | RLS owner-only; storage policies | SQL `permission_actors` (RLS reads per actor, 10 tables + private buckets) | ✅ |
| P3 | Rider sees a customer's record for a job that isn't theirs | Privacy breach | `rider_errand_customer` answers only the errand's rider | SQL `customer_track_record` | ✅ |
| P4 | Pending, suspended or locked rider accepts a job | Unverified rider carries cash | KYC and status gates in accept RPCs (ADR-018) | SQL `rider_trust_lock` | ✅ |
| P5 | Suspended customer places an order | Repeat fake orders | `customer_order_gate` refuses | SQL `customer_profile_trust`, `customer_starter_cap` | ✅ |
| P6 | Non-admin calls an `admin_*` RPC through service role with someone else's id | Privilege escalation | `assert_admin_actor` / inline check refuses a non-admin `p_admin_id`; web-admin must pass the signed-in admin's own id (the DB cannot tell a forged admin id from service role) | SQL `permission_actors` (every `admin_*`: notadm and signed-in callers refused, state unchanged) | ✅ |
| P7 | Customer writes trust columns on their own profile | Self-unsuspend, fake consent | Column grants + guard trigger | SQL `customer_profile_trust`. **Gap:** the device sign-up screen (name + privacy consent) isn't driven by Maestro; the seed completes the profile | ✅ |
| P8 | Someone outside the errand reads or writes its chat (ADR-038) | Harassment, leaks | `send_errand_message` checks the sender; RLS read and photo bucket for the two people only | SQL `errand_chat`, `permission_matrix` | ✅ |
| P9 | Rider reads customers' phone numbers through chat or job views | Off-app contact, harassment | Phones not exposed in chat; job views minimal | SQL `errand_chat` covers chat; job views planned | 🔶 |

## Phone and network

| ID | Scenario | What goes wrong | Expected behaviour | Test | Status |
|----|----------|-----------------|--------------------|------|--------|
| N1 | No signal at the drop-off | Rider can't settle | Clear retry; nothing half-saved; settle is one RPC | unit (retry) + maestro nightly (`apps/mobile/.maestro/rider-job.yaml`, `padeliver.yaml`: camera photo, then settle; run via `scripts/e2e/maestro-android.sh`; all three flows green on the nightly of commit `7a301b9`, run 48302428624); covered: error classification and wording (unit), the second receipt is refused (race). **Gap:** no test cuts the network mid-errand | 🔶 |
| N2 | App killed during receipt or photo upload | Lost photo or a duplicate receipt | Upload then RPC; RPC idempotent per errand | race `receipt submitted twice` (double-receipt refusal only). **Gap:** a killed app or a lost photo is untested; nothing kills the app between the upload and the RPC | 🔶 |
| N3 | Double tap on Accept, Settle or Submit | Duplicate actions | Busy state in app; server refuses the second call | race `receipt submitted twice`, `two riders confirm one pick`, `one quote used for two errands` + unit; no race yet for the same rider tapping Accept or Settle twice | 🔶 |
| N4 | Quote expires while the form is open | Order refused | App re-quotes on expiry (`quoteIsFresh`) | unit `network-errors.test.ts` (the `quoteIsFresh` predicate at the 30 s margin). **Gap:** nothing re-requests a quote end to end; SQL covers the server refusing an expired quote | 🔶 |
| N5 | Realtime drops or two screens watch the same errands | Stale status, crash | One topic per subscription; refresh on foreground (PR 31) | unit `use-live-errands`, SQL `errands_realtime` | ✅ |
| N6 | Old app version after a migration | Every read fails | Deploy order: migrations → admin → mobile; additive columns; defaults for new RPC args (ADR-033) | flow `scripts/e2e/flows/` (every flow runs against the migrated schema; four-argument `rider_submit_receipt` calls rely on the `p_confirm_over_cap` default); no old-app device run yet | 🔶 |
| N7 | Phone clock set wrong | Expired/valid times shown wrong | Server times decide; app shows relative times from server | — | ⬜ |
| N8 | Profile can't be read at launch | User stuck on a screen | "Try again" + "Sign out" (ProfileRetry) | unit `customer-profile` | ✅ |

## Outside services

| ID | Scenario | What goes wrong | Expected behaviour | Test | Status |
|----|----------|-----------------|--------------------|------|--------|
| O1 | Google Routes slow or erroring (planned, ADR-036) | Can't order | Keep the estimate, mark the quote | Edge Function tests (planned) | ⬜ |
| O2 | Google monthly limit reached (planned) | Surprise bill, or ordering stops | Estimate + OpenFreeMap map; Google search off | Edge + unit (planned) | ⬜ |
| O3 | Places search abused by one user (planned) | Limit exhausted for everyone | 20 a day per customer | Edge (planned) | ⬜ |
| O4 | SMS code doesn't arrive (F1.1) | Can't sign in | Resend with cooldown; support contact | — | ⬜ |
| O5 | Supabase or the network is down | App errors | Friendly error, retry; no local money state | unit `friendly-errors` | ✅ |
| O6 | OpenFreeMap is down | Map blank | Pins still enterable as landmarks; Google is the main map once ADR-035 ships | — | 📋 |

## Misuse and collusion

| ID | Scenario | What goes wrong | Expected behaviour | Test | Status |
|----|----------|-----------------|--------------------|------|--------|
| U1 | Fake order and no-show | Rider loses time and cash | Starter cap; ops marks customer fault; suspend (ADR-033) | SQL `customer_track_record` | ✅ |
| U2 | Rider and friend run 2 tiny errands to lift the starter cap | Cap bypassed | Counted-errand rules (ADR-039) will also apply to the cap threshold; ops watches pairs | SQL (planned) | ⬜ |
| U3 | Rider and friend farm rewards (planned) | Budget drained | Counted errands only: photo, goods ≥ ₱50, ≤ 2 a day per pair; referral cap 10/month | SQL (planned) | ⬜ |
| U4 | Wrong pin on purpose to lower the fee | Rider underpaid | 150 m rule, max distance, "Pin was wrong" report, flag after 2 (ADR-031) | SQL `fare_guards_service_fee`, `proof_of_delivery` | ✅ |
| U5 | Rider claims "item not available" to drop a job (planned) | Customer left waiting | Customer must confirm cancel by agreement; recorded on the rider (ADR-038) | SQL (planned) | ⬜ |
| U6 | Harassment in chat | Safety | Report → ops queue in admin with the chat; suspend the rider or customer | SQL `errand_chat`; the admin screen not yet clicked through | 🔶 |
| U7 | One person, two customer accounts (new phone) | Starter cap and welcome promo twice | Phone OTP; welcome and new-customer codes once per peppered phone hash (`voucher_identity_claims`); ops report flags drop-off spots shared by 3+ welcome users (SIM farms) | SQL `customer_vouchers` | 🔶 |
| U8 | Rider shares an account or KYC photos | Unverified rider | One account per person, duplicate flags (ADR-018) | SQL `rider_trust_lock`, `kyc_review` | ✅ |
| U9 | Retaliation ratings (planned) | Unfair badges | Blind ratings; ops decides on low ratings (ADR-040) | SQL (planned) | ⬜ |

## Ops mistakes

| ID | Scenario | What goes wrong | Expected behaviour | Test | Status |
|----|----------|-----------------|--------------------|------|--------|
| A1 | Fare typo (₱5,500 instead of ₱55) | Huge fees | Ranges checked in the admin RPC; new version, old errands untouched | SQL `fares` | 🔶 |
| A2 | Starter cap set to 0 or the delivered threshold to 0 | Everyone blocked or nobody capped | Ranges in `admin_set_customer_trust_settings` | SQL `customer_starter_cap` | ✅ |
| A3 | Suspending the wrong customer | Honest user blocked | Reason required, event log, reinstate | SQL `customer_profile_trust`; flow `suspend` (suspend → order refused, confirmed errand still settles, reinstate → orders again); pw nightly `apps/web-admin/e2e/admin.spec.ts` (suspend with a reason, then reinstate, status label checked after reload) | ✅ |
| A4 | Cancel case resolved with the wrong fault answer | Unfair record | Answer logged with who/when; ops can see history | SQL `customer_track_record`; flow `cancel-to-settle` (answer saved with who/when, counted in `customer_track_record`, `admin_customers` and the rider view) | 🔶 |
| A5 | Reward budget set too high or too low (planned) | Overspend or no rewards | Budget report; issued rewards still honoured | SQL (planned) | ⬜ |

## Growth

| ID | Scenario | What goes wrong | Expected behaviour | Test | Status |
|----|----------|-----------------|--------------------|------|--------|
| G1 | A second zone (another municipality) | Bogo-only assumptions | Zone config, not constants (non-negotiable 3) | — | 📋 |
| G2 | Merchants added later | Store data duplicated | `stores` is the merchant seed (ADR-037, `MODULES.md`) | — | 📋 |
| G3 | 10× riders online | Slow matching, Realtime limits | `SCALABILITY.md` tiers | — | 📋 |
| G4 | Rides (Sakay) added | Ledger/rewards assume errands | `job_kind` + `job_id` everywhere | — | 📋 |
