# Pilot checklist (Bogo)

The pass/fail checks that must all pass before real riders and customers use Norte. Each row says
what "pass" means, how it is checked, and which feature delivers it. Feature status lives in
`PHASE1_STATUS.md`; this file only answers **"can we run the pilot yet?"**

**State:** ✅ passes, checked the way the row says · 🧪 built and server-tested, waits for the hand check ·
⚠️ partly built, or a setting is wrong · ❌ blocked.

**Last checked 2026-12-28** (repo + feature audit `team/AUDIT-2026-12-28.md` + read-only queries on hosted).
**Nothing has been checked by hand on a phone yet.** Every 🧪 row turns ✅ only after the run below.

**How checked:** **SQL** = pgTAP on hosted (`pnpm test:db:hosted`) · **E2E** = `scripts/e2e/*` ·
**Phone** = by hand in the app on a real Android phone (preview or production build, hosted backend) ·
**Admin** = by hand in the live web-admin.

## Before the phone run

These have to be true first, or the run tests the wrong thing.
What must be filed or written before paid orders and the public launch (permits, BIR by 2027-01-20, terms, Play Store): [`LAUNCH_REQUIREMENTS.md`](LAUNCH_REQUIREMENTS.md).

| # | Ready when… | State (hosted, 2026-12-28) |
|---|---|---|
| P1 | Real SMS on: Semaphore credits + an approved sender name, Send SMS Hook switched on (README → Real SMS) | ❌ waits on credits and the sender name |
| P2 | `staging` → `main` released, so the live admin has problem reports, stores and rider tracking (#148, #149, #151, #153, #156) | ❌ `main` is 24+ commits behind |
| P3 | A preview or production Android build with the EAS env vars (hosted URL/keys, Sentry, push); OTA updates configured | ⚠️ development build made 2026-12-26; no production profile checked |
| P4 | Settings → payment: minimum credit to go online **₱200** (`PHASE1_LOCKED.md`) and Norte's real GCash name and number | ⚠️ minimum is **₱10**; GCash number is a placeholder |
| P5 | Settings → support contact: Norte's real phone and/or Facebook link | ⚠️ phone is a placeholder (`09123456789`) |
| P6 | Stores: ops lists the first Bogo stores | ⚠️ 0 listed |
| P7 | Promos: the reward budget is set for **every month the pilot runs** (no budget = no vouchers issued) | ⚠️ December only (₱1,000); January not set |
| P8 | Final privacy notice text in the app, consent version bumped (`COMPLIANCE.md`; F9.5 suki line for riders) | ❌ draft |
| P9 | Service-fee bands stay at ₱0 until the pay-the-store fee is decided (audit §2 #2) | ✅ none set |
| P10 | Test accounts: 1 rider phone, 1 customer phone, 1 admin login; the rider is approved and has ₱200+ credit | — set up for the run |

## Rider

| # | Check — passes when… | State | How checked | Feature |
|---|---|---|---|---|
| R1 | A new rider signs up with their own phone number and a real SMS code | ❌ needs P1 (test codes only until then) | Phone | F1.1 |
| R1a | The rider sets a PIN right after sign-up; reopening the app asks for the PIN or fingerprint, not a new code; 5 wrong PINs signs out | 🧪 F1.12, Vitest for the rules | Phone | F1.12 |
| R2 | Registers: picks tier, profile, in-app document photos (camera only), unit photo, consent, submits; one account per person enforced | 🧪 E2E `rider-flow.mjs`, SQL `kyc_review`, `rider_trust_lock`; camera capture and the 1280 px upload not yet on a device | E2E + Phone | F1.3, F1.4, F1.7, F1.8 |
| R3 | Admin reviews each document with remarks; approves, **sends back** or rejects; the rider sees why | 🧪 SQL `admin_send_back`; not yet clicked through in admin | Admin + Phone | F1.10 |
| R3a | A rider switches to ordering in Account and back; an online rider goes offline first, a rider with an active job is refused | 🧪 F1.13, Vitest | Phone | F1.13 |
| R3b | A new rider picks "Ride and earn" on the first open and lands on registration after the code and PIN; quitting at the PIN and reopening carries on | 🧪 F1.14, Vitest | Phone | F1.14 |
| R4 | Tops up commission credit (amount + GCash reference number); admin approves; balance shows on the rider side | 🧪 SQL `rider_credit`, `payment_topups`; needs P4. Online PayMongo top-ups are off (not needed for the pilot) | SQL + Admin + Phone | F6.3, F7.6 |
| R5 | Goes online only when approved **and** credit ≥ ₱200; declares cash on hand | 🧪 SQL `rider_credit`; the GO button says what is missing (F5.7); **hosted minimum is ₱10 until P4** | SQL + Phone | F5.1, F6.1, F6.3 |
| R5a | With "Allow all the time", stays matchable with the screen locked (Android background location while online) | 🧪 F5.3 (ADR-056), needs a build with the foreground service | Phone | F5.3 |
| R6 | Is alerted at once (push) when picked or offered a job — "Pick my rider" and "Fastest rider" — with Norte open and closed | 🧪 `send-push` (`job_picked`, `job_offer`), SQL `push_notifications`, `fastest_rider`; no push seen on a phone yet | Phone | F5.6, F2.8 |
| R7 | Accepts or declines within the window (pick and Fastest-rider offer); can't hold two active jobs; accept checks float **and** credit | 🧪 SQL `errand_lifecycle`, `rider_credit`, `fastest_rider` | SQL + Phone | F2.3, F2.8, F6.3 |
| R8 | Pabili: buys, takes the receipt photo in the app (camera only) + actual total; over 110% of the budget asks the customer first | 🧪 SQL `goods_budget`; fast receipt sheet + swipe not yet on a device | SQL + Phone | F2.5, F6.5 |
| R9 | Takes a drop-off photo (or the door handoff code), collects cash, settles; commission is deducted from credit | 🧪 SQL `proof_of_delivery`, `handoff_code`, `rider_credit` | SQL + Phone | F2.6, F3.4, F6.3 |
| R9a | Home shows today's earnings; Jobs → Past lists each delivered job and what the rider earned; totals = fees less commission | 🧪 F5.7, F6.4, Vitest | Phone | F5.7, F6.4 |
| R9b | GO, location sharing and the new-job alert keep working on every rider tab and while Commission credit is open | 🧪 F5.7, browser prototype only | Phone | F5.7 |
| R9c | Writes to the customer from the job (quick reply, photo), sees the answer and the unread count; the chat closes after delivery | 🧪 SQL `errand_chat` | SQL + Phone | F5.5 |
| R10 | Padeliver: picks up (no purchase step, no float), drop-off photo, settles for the delivery fee only | 🧪 SQL `padeliver` | SQL + Phone | F3.1–F3.4 |
| R11 | Deletes the account from Account (type DELETE); refused with a job, a pending top-up or credit left | 🧪 SQL `account_deletion`, `delete-account` tests | Phone | F1.15 |

## Customer

| # | Check — passes when… | State | How checked | Feature |
|---|---|---|---|---|
| C1 | Signs up with their own phone number and a real SMS code; name, consent, saves a place | ❌ needs P1; name + consent built (SQL `customer_profile_trust`), notice text needs P8 | Phone | F1.1, F1.2 |
| C1a | Is offered "Protect your account" once after sign-up; can skip, or set a PIN and turn it off later | 🧪 F1.12 | Phone | F1.12 |
| C2 | Sets drop-off and store by map pin or saved place | 🧪 OpenFreeMap map in a WebView; the native Google map needs `GOOGLE_MAPS_ANDROID_API_KEY` + a new build (optional) | Phone | F3.1 |
| C2a | Picks a store from the directory (usual stores first, Popular on Home) or adds one ops then reviews | 🧪 SQL `stores`, `store_ranking`; needs P6 | Phone + Admin | F2.7 |
| C3 | Sees the delivery fee (and service fee) quoted by the server and locked before ordering; can't order without a quote | 🧪 SQL `delivery_quotes`, `fares`, `fare_guards_service_fee`; on the phone, note whether moving the pin and editing the budget ever shows "Too many fee checks in the last hour" (30 quotes / hour / customer, SCALABILITY.md) | SQL + Phone | F3.3, F2.9 |
| C4 | Chooses **Pick my rider** (list or map, each rider's fee) or **Fastest rider** | 🧪 SQL `fastest_rider`; Fastest rider built (#90) | SQL + Phone | F2.2, F2.8 |
| C5 | Follows the errand live without refreshing, sees their rider on the map while on the way, and finds it later in Activity | 🧪 live updates on private Broadcast (ADR-067, SQL `realtime_broadcast`), SQL `customer_rider_position` | Phone | F5.6, F5.3 |
| C6 | Cancels before shopping starts; the server refuses later | 🧪 SQL `errands_realtime` | SQL + Phone | F5.6 |
| C7 | Sees the receipt photo and the door total (goods + delivery fee + service fee, less any voucher); tips are not recorded | 🧪 F2.5, F2.6, F2.9 | Phone | F2.5, F2.6, F2.9 |
| C7a | Approves or refuses a rider's request for a bigger budget | 🧪 SQL `goods_budget` | Phone | F6.5 |
| C8 | Books a Padeliver: pickup + drop-off pins, item details, quoted fee | 🧪 SQL `padeliver`; not yet clicked through in the app | Phone | F3.1, F3.3 |
| C9 | Writes to the rider once they accept, gets a push for the answer with Norte closed, and can report a message | 🧪 SQL `errand_chat` | SQL + Phone | F5.5 |
| C10 | A new customer gets the welcome vouchers (gift box), one applies to the fee at the rider picker and the door | 🧪 SQL `customer_vouchers`; needs P7 | Phone | F9.1 |
| C11 | Reports a problem within 48 hours of delivery (note, photos); sees the outcome and gets a push when ops close it | 🧪 SQL `problem_reports`; admin side needs P2 | Phone + Admin | F7.4 |
| C12 | Deletes the account from Account; refused with an open order, or while ops have the account on hold ("Contact Norte support") | 🧪 SQL `account_deletion`, `account_delete_reward_budget`, `account_delete_suspended` | Phone | F1.15 |

## Ops

| # | Check — passes when… | State | How checked | Feature |
|---|---|---|---|---|
| O1 | Changes the zone fare (**Change fare** → reason → review old → new → type the zone name); new quotes use it, old errands keep theirs | ✅ 2026-12-24 in local admin against hosted (₱2 → ₱3 per km and back; both versions in History) | Admin + SQL `fares`, `fare_change_confirmation` | F7.5 |
| O2 | Approves top-ups and adjusts credit with a reason; every change is logged | ⚠️ pages work (one top-up approved 2026-12-04); settings wrong until P4 | Admin + SQL | F7.6 |
| O3 | Sees wrong-pin reports and proof photos for a disputed errand, including a Padeliver's seller-paid proof | 🧪 drop-off photo links seen 2026-12-10; the wrong-pin review action untried; seller-paid proof in the errand sheet ("Paid the shop") and Problems list, built 2026-12-28, live admin after the next release | Admin | F3.4 |
| O4 | Cancels a stuck errand with a reason; the rider's float is released, the customer sees the reason | 🧪 SQL `admin_cancel_errand` | Admin + SQL | F7.4 |
| O5 | A Pabili cancelled after the rider paid shows under **To settle**; ops records the outcome | 🧪 SQL `cancel_goods_cases` | Admin + SQL | F7.4 |
| O6 | Sees a reported chat message, reads that errand's chat with its photos, marks the report reviewed | 🧪 SQL `errand_chat` | Admin + SQL | F5.5 |
| O7 | Sets the support contact; the app's **Call Norte** / **Message on Facebook** buttons work, also before sign-in | ⚠️ placeholder phone until P5 | Admin + Phone | F7.4 |
| O8 | Closes a problem report on **Errands → Problems** (what happened, refund recorded, rider fault, reason the customer sees) | 🧪 SQL `problem_reports`; needs P2 | Admin | F7.4 |
| O9 | Lists, merges or hides customer-added stores | 🧪 SQL `stores`; needs P2 | Admin | F2.7 |
| O10 | Suspends and reinstates a customer; a suspended customer can't order, and their orders still waiting for a rider are cancelled | 🧪 SQL `customer_starter_cap`, `customer_suspend_waiting_orders` (`20260118090000`, on hosted 2026-12-28); an order a rider already accepted carries on | Admin + Phone | F1.11 |
| O11 | **Monitoring** shows background jobs, push, payment checks and app problems (Sentry) without errors | 🧪 SQL `admin_monitoring`; `SENTRY_API_TOKEN` in Vercel unconfirmed; `payment-sweep` shows failing until the PayMongo secrets are set | Admin | F7.8 |
| O12 | Sets next month's reward budget in **Promos** before the month starts | ⚠️ January not set (P7) | Admin | F9.4 |

## Phone run (order)

Two Android phones (rider, customer) and the live admin, after P1–P10. Mark each row ✅ or write what broke.

1. **Rider sign-up:** R3b → R1 → R1a → R2 → admin R3 (send back once, then approve) → R4 + O2 (top up, approve) → R5, R5a.
2. **Customer sign-up:** C1 → C1a → C10 (gift box) → O7 (Call Norte from the code screen).
3. **Pabili, Pick my rider:** C2, C2a, C3 → C4 (pick) → R6 (screen off), R7 → R9c / C9 chat → R8 with an over-budget receipt → C7a → R9 → C5, C7 throughout → R9a, C11 → O8.
4. **Pabili, Fastest rider:** C4 (Fastest) → R6, R7 (offer) → C6 on a second order before shopping.
5. **Padeliver:** C8 → R10.
6. **Ops edge cases:** O4 (cancel an open errand), O5 (cancel after shopping), O3, O6, O9, O10, O11, O12.
7. **Rider tabs and sides:** R9b, R3a.
8. **Leaving:** R11, C12 (with throwaway accounts).
