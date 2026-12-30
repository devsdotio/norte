# Phase 1 (Bogo) — locked parameters

**Status:** Locked for implementation. Change only via PR that updates this file, `docs/DECISIONS.md`, and `packages/shared/src/config/pilot-bogo.ts` (+ tests).

## Geography & scope

| Item | Value |
|------|--------|
| Service zone | **Bogo City** only (`bogo-city`) |
| Cross-municipality | **Off** until Phase 1 metrics met (`docs/PILOT.md`) |
| Phase 1 services | **Pabili** + **Padeliver** only. ADR-069 (**proposed**, needs both developers) would add Pasakay: built in v1, switched off per zone until permits |

## Rider float & settlement

| Item | Value |
|------|--------|
| Tier 1 cap | ₱500 |
| Tier 2 cap | ₱1,500 |
| Tier 3 cap | ₱2,500 |
| Tier 4 cap | ₱5,000 |
| Float reserve on accept | **110%** of estimated goods |
| Delivery fee | **Distance-based, set per zone by ops** in web-admin (ADR-026): flat, per-km or distance bands; distance basis store → drop-off or rider → store → drop-off. Fixed by a server quote before the customer commits. **Bogo (locked 2026-12-09): per-km, ₱5 base + ₱2/km**, set by ops on hosted. The migration seed still starts every zone (local and CI stacks, which the tests rely on) at **flat ₱55, store → drop-off** until ops changes it. The Bogo fare is not final: a change needs a reason, a side-by-side review and the typed zone name, enforced by `admin_set_zone_fare` (2026-12-23, `20260105090000`, not on hosted yet) |
| Maps | **OpenFreeMap** tiles in MapLibre GL JS (web view in the app), no key or account; distance = straight line × zone road factor, computed in the database (ADR-025). Built. **Planned:** Google maps in the same web view and Google Routes road distance at Continue, with limits and an OpenFreeMap fallback (ADR-035/036; see "Maps and road distance" below) |
| Quote guards (ADR-031) | Built: pins inside the zone; zone max distance (default 20 km); store/pickup ↔ drop-off under **150 m** (`PHASE1_BOGO.shortTripMeters`) prices as a **0 m trip** (never below the zone minimum); quote valid **10 min**, single use, bound to its pins; "any nearby store" = zone `no_store_fee`; no errand without a quote (`create_errand` revoked from the apps) |
| Pabili service fee (ADR-029) | Built. By item-budget band (the fee of the highest band the budget is over), per zone on the fare version, set by ops; **100% to the rider**, no commission. Default **no bands = ₱0**. Charged on every Pabili, `customer_paid_seller` too (decided 2026-12-05); never on Padeliver. Limits: 10 bands, fee ≤ ₱1,000, band start ≤ ₱100,000 |
| Drop-off arrival (ADR-051) | "I'm here" accepted within **200 m** of the drop-off pin (`PHASE1_BOGO.dropoffArrivalMeters`); no pin or a reported wrong pin = anywhere |
| Handoff code (ADR-050) | 4 digits, only on a rider-fronted Pabili whose receipt reaches the ops amount (`payment_settings.handoff_code_min_goods_centavos`, Settings; **default blank = never**). **5** wrong tries lock it; "Can't get the code?" opens after **5 min** at the drop-off (`PHASE1_BOGO.handoffCodeMaxTries`, `handoffFallbackWaitMinutes`) |
| Item photos (F2.1) | Up to **3** per Pabili (`PHASE1_BOGO.itemPhotosMax`, mirrored in `customer_attach_item_photos`); added only before a rider accepts; at most **10** uploads waiting to be attached per person |
| Commission | **12%** of **delivery fee only**. Fixed, not an ops setting (decided 2026-12-16). Changing it means changing `commission_for_delivery_fee` (SQL), `PILOT_PLATFORM_COMMISSION_RATE` (shared) and `COMMISSION_RATE` (e2e) in one PR; `commission-rate.test.ts` fails until all three agree |
| Rider commission credit (ADR-028) | Prepaid. Top-up: GCash to Norte + **reference number** (no screenshot), **admin approves**; ₱100–₱5,000 per request (`payment_settings`, ops-editable). Online top-ups through PayMongo (GCash, Maya, QR Ph; ADR-066, replaces Xendit ADR-053): built, **off by default**; Norte absorbs the PayMongo fee (credit = amount paid for); checkout expiry **30 min** by default (ops-editable); manual GCash stays as a fallback, **on by default**. Commission **held at accept**, deducted at delivery, released on cancel. Never negative |
| Min credit to go online | **₱200** (`PHASE1_BOGO.commissionWalletMinBalancePhp`) |
| Accept / be offered a job | Available credit ≥ that job's commission, **and** float covers the estimate |

## Customer ↔ rider flow

| Item | Value |
|------|--------|
| Rider matching | Customer chooses: **Pick my rider** (eligible list) or **Fastest rider** (ADR-027) |
| Fastest rider | Offer to the closest **5** eligible riders within **5 km**; offer lasts **45 s**; first accept wins; no taker → widen to the zone match radius (8 km) once → back to the pick list. Only on the store → drop-off fare basis. **Built** (`20251230090000`, on hosted 2026-12-20): `PHASE1_BOGO.fastestRiderOffers`, `fastestRiderRadiusMeters`, `fastestRiderWidenRadiusMeters`, `fastestRiderOfferSeconds`, mirrored in `fastest_make_offers` |
| Rider decline / timeout (Pick my rider) | Customer **re-picks** (no auto-assign) — `riderConfirmTimeoutSeconds`: **300** (5 min) |
| Jobs that stop moving (decided 2026-12-16) | **Live on hosted since 2026-12-17** (migration `20251221090000`, cron `expire-stale-jobs` every minute). Accepted and not started for **30 min** (`acceptedJobTimeoutMinutes`): the server gives the job back, the customer re-picks, that rider can't be picked for it again. Nobody picked for **2 h** (`unpickedErrandTimeoutMinutes`): cancelled. Shopping, heading to a Padeliver pickup or delivering with no status change for **2 h** (`stuckJobAfterMinutes`; the pickup since `20251223090000`, on hosted 2026-12-19): never changed by the server, flagged **Stuck** for ops. Online with no location and no job for **30 min** (`riderStaleOfflineMinutes`): taken offline |
| Rider cancel (decided 2026-12-16) | **Riders can't cancel a job.** Before they start (shopping, or heading to a Padeliver pickup since `20251223090000`, ADR-048) they give it back (`rider_release_errand`) and the customer re-picks; after that they contact Norte and **ops cancels** (`admin_cancel_errand`, which opens the "to settle" case). The customer can cancel only while the rider has just accepted. **Server rule not live until migration `20251222090000` is pushed** |
| Settlement modes | `rider_fronts_cod` \| `customer_prefund_rider` \| `customer_paid_seller` |
| Proof of delivery (ADR-031) | Built. Drop-off photo (in-app camera) before settling, both services. "Pin was wrong": fee stays locked; a customer with **2** reports (`PHASE1_BOGO.wrongPinFlagReports`, now also `payment_settings.wrong_pin_flag_reports`, ops-editable) is flagged for ops review |
| New-customer starter cap (ADR-033) | Built. A `rider_fronts_cod` Pabili over **₱300** of items (`PHASE1_BOGO.newCustomerGoodsCapPhp`) is refused until the customer has **2** delivered errands (`newCustomerUntilDelivered`). Both are defaults; the live values are in `payment_settings` and ops edits them in Settings → New customers. Per errand, not a total; and while new, **one open** rider-pays Pabili at a time (`20251231090000`, ADR-033 amendment 2026-12-20). Padeliver and "I'll pay the store myself" are never capped |
| Alerts (ADR-032) | Expo push for offers, picks, status changes, top-ups, KYC decisions |
| Maps and road distance (ADR-035/036) | **Planned.** Google maps in the existing WebView; road distance looked up **once at Continue** (none for flat zones, pins < 150 m, or "anywhere"); cache per pin pair rounded to **~50 m**; Google store search on tap only, **20 a day** per customer; monthly limits for map loads, Routes and Places set by ops (defaults = Google's monthly free amounts, to record here when built); over a limit or on error → OpenFreeMap map and the free estimate |
| Store choice (ADR-037) | **Planned.** Default "Kahit saan, basta tama ang item" ("Anywhere, as long as the item is right") with the zone `no_store_fee`; customer-added stores stay `pending` until ops lists them |
| Chat and cancel by agreement (ADR-038) | **Planned.** Thread opens at rider accept; cancel for an unavailable item needs the customer's confirm and is allowed only before a receipt |
| Rewards (ADR-039) | **Planned.** Defaults, all ops-set and versioned: welcome **₱20** off × first **2** errands (30 days); come back **₱10** within **7 days**; every **10th** counted errand free delivery up to **₱60** (30 days); refer a friend **₱20** each (30 days); rider milestone every **20** counted jobs → next **3** commission-free (60 days); weekly goal **15** jobs → **₱50** credit; rider referral **₱20**, max **10**/month; monthly budget set by ops |
| Suki (ADR-045) | **Built, on hosted 2026-12-14.** The customer may save a rider as suki after **3** delivered errands together (counted errands once F9.4 exists); at most **10** per customer. The rider list stays nearest first. Numbers in `@norte/shared` `SUKI` |
| Counted errand (ADR-039) | Drop-off photo, Pabili goods ≥ **₱50**, ≤ **2** a day per customer–rider pair, neither side suspended |
| Problem reports (F7.4) | Customer only, within **48 hours** of delivery (`problemReportWindowHours`); one per errand; up to **3** photos; note 5–500 chars; ops reason 10–500 chars. The errand stays delivered; Norte moves no money (a refund is the rider paying back, recorded). |
| Store directory (F2.7) | A customer adds at most **5** stores a day (`STORE_RULES.customerAddsPerDay`); a picked store's pin must be within **150 m** of the errand's store pin (`pinMatchesStore`); up to **5** usual stores (the customer's own, most ordered first); Home's "Popular" counts delivered errands of the last **30** days from at least **2** customers (`STORE_RULES.popularWindowDays`, `popularMinCustomers`), tag on the top **3**. Name 2–80 chars, landmark ≤ 200, hours ≤ 80. Customer stores stay pending (only they see them) until ops list them. |
| Ratings (ADR-040) | **Planned.** 1–5 both ways within **7 days** of delivery; averages shown after **5**; "Top rider" ≥ **4.7** over the last **30**, ≥ **20** ratings, no rider-at-fault cancel in **30 days**; ≤ **2** stars → ops list |

## Auth & trust (Phase 1)

| Item | Value |
|------|--------|
| Sign-in | **Phone OTP only** (social deferred), texted only when a phone has no session (sign-up, new phone, sign-out); then **app lock** — 4-digit PIN or fingerprint/face; **riders required**, customers optional (ADR-042) |
| Customer registration (F1.2) | Phone → code → **name** (2–60 characters, shown to riders) + **privacy consent** → saved place (skippable). No ID, selfie or birthdate for customers (ADR-033) |
| Customer suspension | Ops suspends or reinstates with a reason (≥ 10 chars); a suspended customer sees only "Your account is on hold. Contact Norte support." |
| Rider verification (F1.4/F1.5) | **Every KYC image** (ID, license front/back, OR/CR, selfie) is captured in-app with the camera — gallery uploads are blocked. Ops compares the selfie to the license front; vendor liveness / face-match → Phase 2 |
| Rider KYC documents (F1.4) | Gov ID, license **front + back**, vehicle **OR + CR**, selfie. **Every tier** also takes a **unit photo** on the Unit step (ops reads make, model and color from it). Tiers 2–4 type plate, OR/CR numbers and license number + expiry; tier 1 (bicycle/e-bike) needs ID + selfie + unit photo only. **Planned (F1.7, ADR-021):** + Barangay Clearance for tier 1, + NBI/Police Clearance for tiers 2–4 |
| One account per rider (F1.8) | One phone, one government ID number, one license number, one plate. Blocked by the database at submit (ADR-022) |
| Minimum rider age | **18** (`PHASE1_BOGO.riderMinAgeYears`) |
| KYC retention | Images and typed details kept **12 months after deactivation** (`PHASE1_BOGO.kycRetentionMonthsAfterDeactivation`); deactivated = account deleted, or suspended/rejected with no change (ADR-055) |
| Rider location (F6.1, F5.3) | GPS **only while online**; ~60s refresh + manual refresh; not shared when offline. **Android:** keeps going with Norte in the background or closed if the rider allowed "all the time" (foreground service + notification, ADR-056); otherwise and on iOS only while the app is open |
| UI language | **English**; strings externalized for future Cebuano/Bisaya |

## Customer vouchers (F9.1, ADR-039) — defaults, ops-set in `reward_rules` / admin Promos

| Item | Value |
|------|--------|
| Welcome | ₱20 off the delivery fee × 2 orders, 30 days; new accounts only (no delivered order yet), once per phone number and account |
| Come back | ₱10 off, 7 days, after each counted delivery |
| Every 10th counted errand | 40% off the delivery fee, up to ₱60, 30 days |
| Promo codes | Server-made 8 characters; one use per customer (and once per phone and account for new-customer codes); 5 wrong tries an hour (ops-set) |
| Holiday campaigns | Percent off the delivery fee, **at most 50%**, with a peso cap; the voucher ends when the campaign ends |
| Every other voucher | **At most 40% of the delivery fee** (welcome, come back, every 10th, fixed-amount codes) — `nonHolidayMaxPercentOff` |
| Counted errand | Drop-off photo; Pabili goods ≥ ₱50; ≤ 2 a day per customer–rider pair; ≤ 6 a day per rider (ops-set); nobody suspended; not your own errand |
| Who pays | **Norte, in full** (rider gets `promo` credit = discount; commission stays 12% of the full fee) |
| Cancelled order | The voucher comes back only while it is still valid; one that ran out during the order is lost |
| Budget | Monthly (Asia/Manila), set by ops (this month and the next); over budget → no new vouchers, issued ones still work |
| Source | `PHASE1_BOGO.rewards` (`packages/shared/src/config/pilot-bogo.ts`) |

## Prefund rollout

`customer_prefund_rider` is refused by the server for every customer until prefund verification exists (F6.2, ADR-033). The rows below are the plan, not what works today; over the new-customer cap the app offers "I'll pay the store myself" (`customer_paid_seller`) instead.

| Sprint | Behavior |
|--------|----------|
| Sprint 2–early Bogo | Manual **GCash payment screenshot** + admin approval for `customer_prefund_rider` |
| Sprint 3+ | **PayMongo** automated prefund (ADR-066); manual path retained as fallback |

## Support (pilot)

| Channel | Use |
|---------|-----|
| In-app chat (F5.5) | Trip issues |
| Facebook Page | Overflow / non-app users (URL in app settings) |

## Still not locked (see `OPEN_QUESTIONS.md`)

SMS provider (Semaphore chosen, not wired), Supabase region, GitHub CODEOWNERS handles, who owns Norte's GCash account for rider top-ups.

> **Note 2026-12-09:** the developer re-locked the Bogo delivery fee as per-km, **₱5 base + ₱2/km**, matching hosted (set by ops in web-admin, ADR-026). The flat ₱55 is now only the migration seed. Since 2026-12-23 the "Delivery from" label on the customer store page and the web-admin sidebar's delivery base follow the zone's current fare (`service_zones.delivery_fee_base_centavos`) and are hidden if it can't be read; `PHASE1_BOGO.deliveryFeeBasePhp` (55) no longer feeds them.
