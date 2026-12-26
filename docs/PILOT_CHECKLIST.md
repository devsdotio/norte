# Pilot checklist (Bogo)

The pass/fail checks that must all pass before real riders and customers use Norte. Each row says
what "pass" means, how it is checked, and which feature delivers it. Feature status lives in
`PHASE1_STATUS.md`; this file only answers **"can we run the pilot yet?"**

**State:** ✅ passes today · ⚠️ partly · ❌ not yet. Last checked **2026-12-10** (code + hosted DB; nothing yet checked by hand on a phone or in hosted admin).

**How checked:** **SQL** = pgTAP on hosted (`pnpm test:db:hosted`) · **E2E** = `scripts/e2e/*` ·
**Phone** = by hand in the app (`live`) · **Admin** = by hand in web-admin.

## Rider

| # | Check — passes when… | State | How checked | Feature |
|---|---|---|---|---|
| R1 | A new rider signs up with their own phone number and a real SMS code | ⚠️ Semaphore hook built and tested in CI (ADR-041); off on hosted until credits + an approved sender name, so test codes only | Phone | F1.1 |
| R1a | The rider sets a PIN right after sign-up; reopening the app asks for the PIN or fingerprint, not a new code; 5 wrong PINs signs out | ⚠️ built (F1.12, ADR-042), Vitest for the rules; not yet tried on a phone | Phone | F1.12 |
| R2 | Registers: picks tier, profile, in-app document photos, unit photo, consent, submits; one account per person enforced | ✅ | E2E `rider-flow.mjs`, SQL `kyc_review`, `rider_trust_lock` | F1.3, F1.4, F1.7, F1.8 |
| R3 | Admin reviews each document with remarks; approves, **sends back** or rejects; the rider sees why | ⚠️ Send back built and on hosted (F1.10, SQL `admin_send_back`); not yet clicked through in admin (2026-12-10: hosted KYC queue empty, so nothing to send back; needs a test rider who submits) | Admin + Phone | F1.10 |
| R3a | A rider switches to ordering in Account and back; a rider with an online status goes offline first, and a rider with an active job is refused | ⚠️ built (F1.13, ADR-043), Vitest for the side rules; not yet tried on a phone | Phone | F1.13 |
| R3b | A new rider picks "Ride and earn" on the first open and lands on registration after the code and PIN; quitting at the PIN and reopening carries on | ⚠️ built (F1.14, ADR-044), Vitest; not yet tried on a phone | Phone | F1.14 |
| R4 | Tops up commission credit (amount + GCash reference number); admin approves; balance shows on the rider side | ✅ built (SQL `rider_credit`, prototype checked); not yet on a phone with hosted | SQL + Admin + Phone | F6.3, F7.6 |
| R5 | Goes online only when approved **and** credit ≥ ₱200; location shared while online; declares cash on hand | ✅ server refuses under ₱200 (SQL `rider_credit`); the Online button says what is missing and opens the fix (F5.7); Account shows the balance | SQL + Phone | F5.1, F6.1, F6.3 |
| R6 | Is alerted at once (push) when picked or offered a job — both "Pick my rider" and "Fastest rider" | ⚠️ push with Norte closed built (F5.6 part 2, SQL `push_notifications`, `send-push` tests), on in hosted 2026-12-11, not yet seen on a phone; with Norte open: a pick buzzes and opens Jobs (F5.6 part 1); no push with the app closed yet; no Fastest rider | Phone | F5.6, F2.8 |
| R7 | Accepts or declines within the window; can't hold two active jobs; accept checks float **and** credit | ✅ window, one-job, float and credit checks; accept is refused without credit for the commission (SQL `rider_credit`). Not yet checked on a phone | SQL `errand_lifecycle`, `rider_credit` | F2.3, F6.3 |
| R8 | Pabili: buys, takes the receipt photo in the app (camera only, no gallery) + actual total; customer sees the door amount | ✅ | SQL + Phone | F2.5 |
| R9 | Takes a drop-off photo, collects cash, settles; commission is deducted from credit | ✅ drop-off photo required before settling (SQL `proof_of_delivery`); commission held at accept and charged at delivery (SQL `rider_credit`). Not yet checked on a phone | SQL + Phone | F2.6, F3.4, F6.3 |
| R9a | Home shows today's earnings; Jobs → Past lists each delivered job with what the rider earned, and the totals match the fees less commission | ⚠️ built (F5.7, F6.4), Vitest for the totals; not yet tried on a phone | Phone | F5.7, F6.4 |
| R9b | The Online button, the location sharing and the new-job alert keep working on every rider tab and while Commission credit is open | ⚠️ built (F5.7), checked in the browser prototype; not yet tried on a phone | Phone | F5.7 |
| R9c | Writes to the customer from the job (quick reply, photo), sees the answer and the unread count; the chat closes after delivery | ⚠️ built (F5.5, SQL `errand_chat`), checked in the browser prototype; on hosted 2026-12-12, not yet tried on a phone | SQL + Phone | F5.5 |

## Customer

| # | Check — passes when… | State | How checked | Feature |
|---|---|---|---|---|
| C1 | Signs up with their own phone number and a real SMS code; saves a place | ⚠️ works with test codes only; real SMS waits on the same Semaphore go-live as R1 | Phone | F1.1, F1.2 |
| C1a | Is offered "Protect your account" once after sign-up; can skip, or set a PIN and turn it off later in Account | ⚠️ built (F1.12); not yet tried on a phone | Phone | F1.12 |
| C2 | Sets drop-off (and store) by map pin or saved place | ⚠️ built for Pabili (PR 18), checked in a browser; not yet tried on a phone | Phone | F3.1 |
| C3 | Sees the delivery fee (and service fee) quoted by the server and locked before ordering; can't order without a quote | ✅ quote + lock + zone/max-distance/no-store guards, 150 m rule, service fee by budget band; no-quote path closed (SQL `fare_guards_service_fee`). Not yet checked on a phone | SQL `delivery_quotes`, `fares`, `fare_guards_service_fee` | F3.3, F2.9 |
| C4 | Chooses **Pick my rider** (list with each rider's fee) or **Fastest rider** | ⚠️ pick list only | SQL + Phone | F2.2, F2.8 |
| C5 | Follows the errand live (status updates without refreshing) and finds it later in Activity | ⚠️ built (Realtime + Activity list, F5.6 part 1, SQL `errands_realtime`); not yet tried on a phone | Phone | F5.6 |
| C6 | Cancels before pickup | ⚠️ Cancel button until the rider starts shopping (F5.6); the server refuses a customer cancel once shopping starts (`20251204130000`, SQL `errands_realtime`); not yet tried on a phone | SQL + Phone | F5.6 |
| C7 | Sees the receipt and the door total (goods + delivery fee + service fee + tip) | ⚠️ built: quote and tracker show the service fee and door total (P6); not yet checked on a phone | Phone | F2.5, F2.6, F2.9 |
| C8 | Books a Padeliver: pickup + drop-off pins, item details, quoted fee | ⚠️ built (P8, SQL `padeliver`); not yet clicked through in the app or tried on a phone | Phone | F3.1, F3.3 |
| C9 | Writes to the rider once they accept, gets a push for the answer with Norte closed, and can report a message | ⚠️ built (F5.5, SQL `errand_chat`), checked in the browser prototype; on hosted 2026-12-12, not yet tried on a phone | SQL + Phone | F5.5 |

## Ops

| # | Check — passes when… | State | How checked | Feature |
|---|---|---|---|---|
| O1 | Changes the zone fare (**Change fare** → reason → review old → new → type the zone name); new quotes use it, old errands keep theirs | ✅ 2026-12-24 in local admin against hosted: test save ₱2 → ₱3 per km (reason, review table, typed "Bogo City"; wrong-case name blocks Save), then reverted to ₱2; both versions in History with their reasons. History credits each save ("An admin" when the admin has no display name; "Set by migration" only for the seed). Earlier: (the 2026-12-10 check was of the old save-with-preview form: Bogo ₱5 first 2 km + ₱2/km to 20 km). **No Pabili service-fee bands set on hosted**, so no service fee is charged until ops adds them | Admin + SQL `fares`, `fare_change_confirmation` | F7.5 |
| O2 | Approves top-ups and adjusts credit with a reason; every change is logged | ✅ Top-ups page, Riders → Adjust, Settings (SQL `rider_credit`). Hosted pages load (2026-12-10; one top-up approved 2026-12-04). **Hosted Settings differ from `PHASE1_LOCKED.md`:** minimum credit to go online is ₱10 (locked ₱200), and the Norte GCash account looks like a test entry | Admin + SQL | F7.6 |
| O3 | Sees wrong-pin reports and proof photos for a disputed errand | ⚠️ web-admin Errands lists open wrong-pin reports (pin vs rider location, customer flag, mark reviewed) and links drop-off photos (SQL `proof_of_delivery`); hosted Errands page checked 2026-12-10: drop-off photo links on 2 delivered errands, 0 wrong-pin reports so the review action is untried | Admin | F3.4 |
| O4 | Cancels a stuck errand with a reason; the rider's float is released and the reason logged | ⚠️ Built (`admin_cancel_errand`, SQL test); not yet clicked in admin (2026-12-10: no open errand on hosted to cancel) | Admin + SQL `admin_cancel_errand` | F7.4 |
| O5 | A Pabili cancelled after the rider paid shows under **To settle**; ops records the outcome (paid back + amount, kept goods, returned, nothing bought) | ⚠️ Built (`errand_cancel_cases`, SQL test); not yet clicked in admin (2026-12-10: To settle is 0 on hosted) | Admin + SQL `cancel_goods_cases` | F7.4 |
| O6 | Sees a reported chat message, reads that errand's chat with its photos, and marks the report reviewed | ⚠️ built (F5.5, SQL `errand_chat`); on hosted 2026-12-12, not yet clicked in admin | Admin + SQL | F5.5 |
| O7 | Sets the support phone or Facebook link in Settings; the app's **Call Norte** / **Message on Facebook** buttons dial or open it, also on the code screen before sign-in | ⚠️ built (F7.4, SQL `support_contact`); on hosted 2026-12-19; no contact entered in Settings yet, not tried on a phone | Admin + device | F7.4 |

## Order of work

Each item is its own PR to `staging` (`docs/plans/pilot-hardening.md`):
F1.10 send back → F1.1 SMS → F5.6 push + live status → F6.3/F6.4/F7.6 credit → F2.8 fastest rider →
F3.3 guards + F2.9 service fee → F3.4 proof of delivery → F3.1 Padeliver form.
