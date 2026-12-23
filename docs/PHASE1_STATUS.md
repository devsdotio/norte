# Phase 1 (Bogo) — implementation status

**Last updated:** 2026-12-20 · **Branch snapshot:** `staging` (PR 87 door handoff merged; `main` at PR 85)

Canonical feature IDs: `docs/FEATURES.md`. Who is working on what right now: `docs/team/WORKBOARD.md`. Concept-PDF differences: `docs/BLUEPRINT_ALIGNMENT.md`. Locked numbers: `docs/PHASE1_LOCKED.md`. Sprint order: `docs/ROADMAP.md`. **Can we run the pilot yet?** `docs/PILOT_CHECKLIST.md`. Current build order: `docs/plans/pilot-hardening.md`.

## How to read this doc

| Symbol | Meaning |
|--------|---------|
| ✅ | Shipped — usable in app/admin on a configured Supabase project |
| 🔧 | Backend or partial UI — migration/RPC/hooks in repo; not usable end-to-end |
| ⬜ | Not started |
| 🟡 | Partial — backend or one side built; not pilot-usable yet |
| 🚫 | Intentionally deferred per `PHASE1_LOCKED.md` / Phase 2 |

**Rule:** `docs/FEATURES.md` marks **[x]** only when the feature is **pilot-usable**, not when SQL alone exists.

---

## Sprint position

| Sprint | Theme | Repo readiness |
|--------|--------|----------------|
| **1** | Foundation & trust | **~92%** — KYC v2 (per-document review, unit photo, in-app selfie), one account per rider, admin auth, float, admin "Send back", customer name + consent + starter cap; real SMS, automated liveness and tiered approval open |
| **2** | Pabili core loop | **~88%** — happy path with map pins, a locked distance fee, fare guards + service fee, live status, Activity, cancel and commission credit; push with the app closed, Fastest rider, prefund and the mismatch flow open |
| **3** | Padeliver & prefund | **~55%** — Padeliver form, rider pickup flow, drop-off proof photo and "Pin was wrong" built (P7, P8); no cargo size, no prefund |
| **4** | Safety & launch | **0%** product |

**Current milestone:** pilot hardening — `docs/plans/pilot-hardening.md` (decided 2026-12-04, ADR-027…032), tracked by `docs/PILOT_CHECKLIST.md`.

---

## Verified locally (2026-12-01 snapshot — counts have grown since; see the infrastructure checklist)

`pnpm install --frozen-lockfile` → `pnpm typecheck` (mobile, shared, web-admin) → `pnpm test`
(**44 tests / 5 files** in `@norte/shared`) all pass on this branch.

A local stack (`npx supabase start -x logflare,vector`, Docker Desktop) applied all **19**
migrations cleanly, including `20251201090000` and `20251201120000`. A rider was then driven
through the full KYC v2 flow over HTTP: six captures through `kyc-upload`, unit details,
consent, `rider_submit_kyc()`, a rejected selfie + resubmit, and admin approval. Exercised
along the way: the consent and completeness gates, the vehicle-change → `draft` trigger, the
re-upload → `draft` + review reset, client storage/table writes rejected (400/403), and the
stored selfie carrying no EXIF/GPS. The upload function had to move from ImageScript (native
Node binaries, crashed the edge worker) to Jimp.

Not verified at the time (2026-12-01): a hosted Supabase project (since 2026-12-02 all migrations
run on hosted), the web-admin UI itself, and any device or EAS build.

---

## Infrastructure checklist

- [x] `supabase/migrations/*.sql` in repo — **68 files**, head `20260103090000_customer_vouchers_audit_fixes.sql` (F9.1 audit fixes, pushed 2026-12-23); all applied to hosted, including `20260102090000_customer_vouchers_hardening.sql` (pushed 2026-12-22 after a hosted drift check) and the 4 F9.1 voucher migrations `20260101090000`–`20260101120000` (pushed 2026-12-21, Vault `voucher_phone_pepper` set, pg_cron `expire-customer-vouchers` running); all earlier ones applied to hosted `NorteExpress` (`20251229090000` item photos, `20251230090000` F2.8 Fastest rider and `20251231090000` one open COD Pabili pushed 2026-12-20, `send-push` redeployed) (`20251227090000` decline reasons and `20251228090000` door handoff pushed 2026-12-20) (`20251223090000`–`20251226090000` pushed 2026-12-19) (`20251219090000`–`20251222090000` pushed 2026-12-17) (`20251207090000_permission_fixes.sql`, test hardening PR 36: revokes EXECUTE on 35 internal triggers/helpers, on hosted 2026-12-10; `20251210090000` on 2026-12-10 after `pnpm test:db:hosted` 10/10; the 4 customer-trust migrations `20251206090000`–`20251206120000` pushed 2026-12-05 after PR 32 merged)
- [x] Storage buckets created by migrations: `kyc-documents` (`20251128100000_*`; client writes revoked, JPEG only), `errand-receipts` (`20251129130000_*`)
- [x] `kyc-upload` Edge Function deployed to hosted `NorteExpress` (version 2, JWT verification on; accepts `vehicle_photo`)
- [x] **Web-admin access control** — `/login`, middleware, `profiles.role = admin`; first admin promoted via SQL in `supabase/README.md`
- [x] Test layers (ADR-034, `feat/test-hardening`): SQL permission matrix + per-actor tests, fast-check property tests, `scripts/e2e` races and whole-flow HTTP tests in CI (by hand since 2026-12-19, ADR-047), nightly Playwright (admin, daily) and Maestro (mobile, Mon/Thu; first green run 48302428624), lint in CI with a warning ratchet (`--max-warnings` mobile 168, web-admin 2, shared 0; `docs/team/LINT_BASELINE.md`), `docs/RISK_SCENARIOS.md`
- [x] SQL tests run on hosted inside a rolled-back transaction (`pnpm test:db:hosted`; re-run 2026-12-09 with `--with-migration`, all files green); CI runs them on a local stack plus `scripts/e2e/rider-flow.mjs`
- [x] pg_cron on hosted: `expire-stale-rider-confirms` (every minute), `purge-delivery-quotes` (daily 03:17), `expire-customer-vouchers` (every 15 minutes, F9.1)
- [ ] `apps/mobile/.env` and `apps/web-admin/.env` set (`README.md` → Environment)
- [ ] Real SMS live on hosted — Semaphore chosen; `send-sms` hook built and tested in CI in log mode (ADR-041), **off on hosted** until Semaphore credits + an approved sender name (README → Real SMS)
- [ ] `supabase/seed.sql` dev fixtures (test customer + approved rider) — file exists but is empty

---

## Feature matrix (Phase 1)

### 1.1 Authentication, onboarding, KYC

| ID | Feature | Status | Notes |
|----|---------|--------|-------|
| F1.1 | Phone OTP | 🔧 | `(auth)/phone` + `verify` screens wired with PH normalization. **Real SMS built** (ADR-041, `feat/F1.1-semaphore-sms-hook`): Auth's Send SMS Hook → `supabase/functions/send-sms` → Semaphore; 18 unit tests (`pnpm test:functions`) and CI runs real Auth → hook → code → verify in log mode. **Off on hosted** until Semaphore has credits and an approved sender name; go-live steps in README → Real SMS |
| F1.2 | Role & profile | 🔧 | `profiles` + rider onboarding (name, tier) + `ensure_user_profile`. Customers set a saved place (barangay + landmark, optional in-zone GPS point) as sign-up step 3 — `customer_addresses` + `save_customer_address` (ADR-023); skippable. **Customer name + privacy consent built** (branch `feat/F1.2-customer-trust`, `20251206090000`, SQL `customer_profile_trust`): sign-up is Phone → Code → Name → Place; `customer_complete_profile` stores the name (2–60 chars) and the accepted privacy version; Account → "Your name" edits it (consent isn't re-asked). A rider account (name already locked) is asked for consent only. A profile that can't be read shows "Try again", not the Name step. The in-app privacy notice text is a **draft** — final text is a launch blocker (`docs/COMPLIANCE.md`). Not on hosted, not tried on a phone |
| F1.3 | Vehicle tier | ✅ | Rider onboarding tier step; tier drives float caps and matching |
| F1.4 | KYC document upload | ✅ | Six documents: gov ID, license front/back, vehicle OR/CR, selfie. Unit details (plate, OR/CR numbers, make/model/color, license no. + expiry) in `rider_vehicle_details`; per-document approve/reject with a reason the rider sees; rider approval blocked until every required doc is approved; re-upload resets review and returns to `draft`; queue flags license/plate/OR/CR/photo reuse across accounts, including rejected riders (advisory, ADR-017). Uploads go through the `kyc-upload` Edge Function: bytes are sniffed and re-encoded to JPEG (EXIF/GPS stripped), and the bucket rejects client writes (ADR-018) |
| F1.5 | Selfie liveness | 🔧 | Every KYC image is captured in-app (front lens for the selfie, rear for documents; no gallery uploads) and ops compares the selfie to the license; no automated liveness/spoof detection and no pre-shift recheck |
| F1.6 | Tiered approval | ⬜ | Every approved rider can take both services; no per-tier Pabili/Padeliver gate in UI or matching |
| F1.7 | Extra clearances | 🔧 | **Unit photo built** (`xyp-frontend`, 2026-12-03): `vehicle_photo` kind, taken on the Unit step for every tier, required at submit/approval; make/model/color dropped from the form and submit gate (migration `20251203100000` and `kyc-upload` v2, both on hosted). A rider who submitted before this can now be sent back to add it (F1.10). The tier-2 test rider was not such a case: their unit photo was uploaded before submitting and is approved. Still to build (ADR-021): Barangay Clearance (T1), NBI/Police Clearance (T2–4) |
| F1.8 | One account per person, trust lock | 🔧 | `20251202090000`: government ID / license / plate claimed at submit (`rider_unique_claims`), server KYC gate on online/cash/accept, rider writes via RPC only, locked while pending/approved/suspended, ops transitions via `admin_*` RPCs with a stored remark history (`rider_kyc_events`). Rider identity screen and admin reject-with-reason are built; admin suspend (with reason) / reinstate and remark history are on web-admin Riders, and riders see their own history on the review screen; on hosted |
| F1.9 | Rider profile & edit requests | ⬜ | ADR-022. Submitting an edit request takes the rider offline until ops decides |
| F1.10 | Admin "Send back" | 🔧 | Built on `feat/F1.10-admin-send-back`: `admin_set_rider_status` allows pending → resubmit with a reason (≥ 10 chars), pinned to the submission on screen; it clears `kyc_submitted_at` so a stale tab can't approve or reject over it; logs `sent_back` (migration `20251204110000`, SQL `admin_send_back`). KYC queue: **Send back** button, reason pre-filled with the missing photos, "Missing: … send back" hint. On hosted 2026-12-04; not yet clicked through in the admin UI |
| F1.11 | Customer trust | 🔧 | **Merged to staging (PR 32)** (ADR-033; migrations `20251206090000`–`20251206120000`, on hosted 2026-12-05; SQL `customer_profile_trust`, `customer_starter_cap`, `customer_over_cap_receipts`, `customer_track_record`): (1) a **starter cap** — a `rider_fronts_cod` Pabili over ₱300 of items is refused for a customer with fewer than 2 delivered errands; the cap is stored on the errand (`goods_cap_centavos`), **per errand, not a total across open errands (open question)**; Padeliver and pay-the-store are not capped. (2) **Over-cap receipts**: the rider sees "New customer: spend up to ₱300", and a receipt over it needs an explicit confirm (`receipt_over_cap_confirmed_at`; ops sees "Over new-customer limit"). (3) **Track record for riders**: name + "New customer" / "N delivered" (+ no-shows) from `rider_errand_customer`, only for the rider on that errand; live Fastest-rider offers (F2.8) will need the same line. (4) **Suspend**: `admin_set_customer_status` (reason ≥ 10 chars, logged in `customer_status_events`); a suspended customer cannot create an errand, but an errand already confirmed still settles. The app tells them: Home and Account show "Your account is on hold…", and a new request opens an "Account on hold" screen instead of the form (status read from `profiles.customer_status`, re-read when the form opens and after a refused order; branch `fix/suspended-customer-notice`, checked in the browser prototype via Account → "Try an account on hold"). (5) **No-shows**: ops answers "Was this the customer's fault?" when settling a "to settle" case (`customer_at_fault`; cases settled before the migration count as not at fault). (6) web-admin **Customers** page (`admin_customers`: counts, flagged wrong-pin customers, suspend/reinstate; riders who never ordered are left out) and Settings → New customers (cap, delivered count, wrong-pin threshold). Not tried on a phone or in the browser |
| F1.12 | App lock | 🔧 | On `feat/F1.12-app-lock` (ADR-042): a phone with a session opens with a 4-digit PIN or fingerprint/face (cold start, or 5+ min in the background) instead of a new SMS code; riders must set it before onboarding/Home, customers are offered it once after sign-up and can change it in Account; 5 wrong PINs or "Forgot PIN?" signs out on that phone; stored session encrypted (existing sign-ins kept). Rules in `@norte/shared` (`app-lock.ts`, `PHASE1_BOGO.appLock`), Vitest for rules, session encryption and the lock store; Maestro sign-in sets/enters PIN 2580. Not tried on a phone; Face ID needs a development build |
| F1.13 | One app | 🔧 | Merged to staging 2026-12-12 (`feat/F1.13-one-app`) (ADR-043, supersedes ADR-002): one app "Norte" (`com.norte`, slug/scheme `norte`) replaces the customer/rider flavors. Any `rider_profiles` row (including `draft`) opens on the rider side with the app lock required; Account has "Switch to ordering" / "Switch to riding" (refused with an active job or if going offline fails), customers get "Become a rider"; the side is remembered on the phone only. Sign-out takes an online rider offline first. One EAS project, one Firebase app, one FCM upload; Maestro and nightly build one APK. No database change. Vitest for the side rules and entry route; not tried on a phone; EAS project `@rrndxx/norte` linked; waits on the FCM key upload, build env and dev build. Sign-out works without signal (2026-12-19, `fix/rider-offline-sign-out`): the rider Account screen no longer stops at "Could not go offline", and a sign-out that can't reach the server signs this phone out instead of every device |
| F1.14 | Welcome choice | 🔧 | Merged to staging 2026-12-12 (`feat/F1.14-welcome`) (ADR-044, amends ADR-043): `(auth)/welcome` on the first open ("Order something" / "Ride and earn"), the phone step follows it with a link to change it, and a sign-in opens that side (`side-intent.ts`). Vitest for the rules; checked in the browser prototype; not tried on a phone or the emulator |

### 1.2 Norte Pabili

| ID | Feature | Status | Notes |
|----|---------|--------|-------|
| F2.1 | Create request | 🔧 | Pabili order **stepper** (spec `2026-12-19-pabili-flow-v3-design.md` §1, branch `feat/F2.1-order-stepper`): Items (description, quick items, budget, category) → Drop-off (saved place / where I am now / map pin, landmark) → Store ("Rider picks the store" with the zone fee, or a pinned store; payment choice) → Review (Edit per row, items + delivery + service = estimated total) → Find a rider. Rules in `features/customer/order/order-steps.ts`. Recent orders kept on the phone only (`@norte/shared` `recent-orders.ts`, cleared on sign-out); "Order again" on Activity and under a finished errand opens the review prefilled. Quotes first and orders with `create_errand_v2` (unchanged). Padeliver keeps the one-page form. **Item photos** (PR 4, branch `feat/F2.6-item-photos`, migration `20251229090000`, on hosted 2026-12-20): up to 3 from camera or gallery on step 1, uploaded in the background, a photo can replace the typed list ("Items in the photo"), Find a rider waits for uploads, attached after `create_errand_v2`; shown on the review, the customer's tracker and the rider's incoming and active job cards (tap to enlarge); Order again copies no photos. Checked in the browser prototype; not tried on a phone |
| F2.2 | Pick rider | 🔧 | Nearby list from `match_riders_nearby` (distance, tier, available float) matched at the errand's pins; per-rider fees via `quote_rider_fees` + `customer_select_rider_v2` on the rider basis. Rider name/avatar not exposed; the picked rider is alerted while Norte is open (F5.6 part 1), not yet with the app closed. Picker map (F2.2, `20251230090000`, on hosted 2026-12-20): list/map toggle showing the store and drop-off pins and each eligible rider snapped to a ~250 m grid (`snap_lng`, `snap_lat`); tapping a rider marker highlights that rider's card |
| F2.3 | Accept / decline / timeout | ✅ | Rider **Jobs** tab, and Home while a pick waits: accept (reserves float) / decline + 5-min countdown; stale picks swept every minute by `expire_stale_rider_confirms()` via pg_cron, manual RPC still available |
| F2.4 | Settlement mode UI | 🔧 | **Pay-the-store choice built** (PR 32, merged to staging; on hosted): the Pabili form offers "Rider pays, I pay the rider" (`rider_fronts_cod`, default) and "I'll pay the store myself" (`customer_paid_seller`); over the new-customer cap it pre-selects the second. Shared `doorGoodsCentavos` (`@norte/shared`) makes a pay-the-store Pabili show and collect delivery + service fee only, never the goods, in the form, tracker and rider cards. **Gap:** a pay-the-store Pabili cannot attach a seller proof yet (`customer_attach_seller_proof` is Padeliver-only; needs a migration). Still open: over-float warning, prefund (`customer_prefund_rider`). The choice is re-suggested only when the budget crosses the limit; a late or failed read of the customer's record never resets the customer's own pick (`nextPaymentChoice`, `fix/payment-choice-reset`) |
| F2.5 | Receipt capture | ✅ | `rider_submit_receipt` (photo + actual goods total, bucket `errand-receipts`); **Fast receipt** (spec `2026-12-19-pabili-flow-v3-design.md` §4.3): **Done shopping** opens the camera, then a keypad sheet (`ReceiptSheet.tsx`, rules in `receipt-entry.ts`) for the grand total only, with a budget line (within / over / over the 110% limit), and **swipe Confirm & head to drop-off** (`kit/SwipeButton.tsx`); over the limit the swipe asks the customer to approve the typed total (F6.5). No server change; the store location on the receipt is not sent yet (PR 3). the photo is taken with the in-app camera only, no gallery (2026-12-04, like KYC) moves purchasing → in_transit; customer sees total, door amount and a signed-URL photo. Every uploaded photo (receipt, drop-off, chat, the customer's payment screenshot) is shrunk to 1600 px on the long edge and re-saved as JPEG on the phone, dropping EXIF/GPS (`photo-prep.ts`, `ERRAND_PHOTO_MAX_EDGE_PX`); submitting the same receipt or drop-off photo again reuses the first upload (`upload-once.ts`), (branch `fix/rider-photo-uploads`). Once the receipt or drop-off photo is recorded, the app removes the rider's retaken or refused photos and a replaced drop-off photo (`20251224090000`, on hosted 2026-12-19); a retried chat send doesn't upload its photo again (branch `fix/photo-leftovers`) |
| F2.7 | Store list + search | ⬜ | **Planned, Phase 1** (ADR-037, spec `2026-12-07-pabili-ordering-v2-design.md`): "anywhere" default, recent stores, `stores` (listed/pending/hidden), Google search on tap, ops New stores queue. The sample stores (`apps/mobile/src/features/stores/data.ts`) show in prototype builds only; in a live build a Home category opens the request form with that category picked |
| F2.8 | Fastest rider | 🔧 | ADR-027, built on `feat/F2.8-fastest-rider` (migration `20251230090000`, on hosted 2026-12-20, `send-push` redeployed): offers to the closest **5** eligible riders within **5 km** for **45 s**, widen once to **8 km**, then fall back to the pick list; first accept wins in one locked RPC (`rider_accept_offer`, checks one active job, float and credit like `rider_accept_errand`); offer expiry swept every minute by pg_cron `expire-job-offers`; push kind `job_offer`; customer screen polls the offer state and shows the countdown or the list; rider Jobs/Home show offers in the same card as picks. Only on the store → drop-off fare basis. Not tried on a phone An offered rider sees the customer's name, record and item photos before accepting (spec §5). Round 2 runs once (`job_offer_rounds`), so no offer arrives after the customer has fallen back to the list. |
| F2.9 | Pabili service fee | ✅ | Built (`20251204180000`, ADR-029): ops sets bands per zone on the fare version (web-admin `/zones`, default none = ₱0); `quote_delivery` takes the item budget and locks the fee; `create_errand_v2` refuses a budget that changes it; a receipt over a higher band raises it (never lowers it); collected at the door, 100% to the rider, no commission. SQL `fare_guards_service_fee`; app shows it on the quote, tracker and rider cards |
| F2.6 | Door COD settlement | ✅ | `rider_settle_errand` records `errand_settlements` (receipt goods + delivery fee + service fee, 12% commission on delivery, change; tips not recorded, ADR-046) and delivers; `rider_advance_errand` cannot deliver. The rider's settle step shows no amount on a rider-fronted Pabili until the receipt total is read: a failed lookup shows Retry and blocks Complete instead of showing fees alone (`features/rider/settle-amount.ts`, `fix/settle-receipt-lookup`) |

### 1.3 Norte Padeliver

| ID | Feature | Status | Notes |
|----|---------|--------|-------|
| F3.2 | Cargo size presets | ⬜ | `cargo_size` column exists; no form, no match filter |
| F3.1 | Map pins | 🔧 | ADR-025, PR 18: MapLibre/OpenFreeMap map in a web view (Expo Go, no key), pin picker, drop-off + store pins in the Pabili form, pins + directions on rider jobs. **Padeliver form built** (P8): Services → Padeliver, pickup + drop-off pins, pickup details, quoted delivery fee (no service fee, no budget), rider list without a float check. Not yet tried on a phone | **Next:** Google maps in the same WebView with cost limits and an OpenFreeMap fallback (ADR-035).
| F3.3 | Distance-based fee quote | 🔧 | Server side built (`20251204100000`): `quote_delivery` (PostGIS straight line × road factor, priced with the zone fare, 10-min single-use, 30/hour), `create_errand_v2` locks the fee, points and distance on the errand; rider basis via `quote_rider_fees` + `customer_select_rider_v2` (old pick blocked by trigger). App (step 4, `feat/F3.3-map-ui`): MapLibre/OpenFreeMap map in a WebView, pin picker, Pabili form quotes before ordering and orders with `create_errand_v2`, per-rider fees on the rider basis, rider jobs show pins + directions. Guards (`20251204180000`, ADR-031): store/pickup ↔ drop-off under **150 m** prices as a 0 m trip (never below the zone minimum), the old `create_errand` is service_role only. Padeliver form still F3.1. Quote migrations on hosted since 2026-12-03 | **Next:** Google road distance at Continue (ADR-036).
| F3.4 | Proof of delivery | 🔧 | **Built** (`20251204190000`, ADR-031, SQL `proof_of_delivery`): rider takes a drop-off photo (camera only) in transit, settling is refused without it, customer opens it from the tracker after delivery, ops from web-admin Errands. "Pin was wrong": rider reports the store/pickup or drop-off pin during any active step (note optional, last location kept, fee unchanged); ops reviews in web-admin Errands → Wrong pins; customers with 2+ reports flagged. **Seller-paid proof built** (`20251205090000`, SQL `padeliver`): optional payment screenshot (from the gallery) and/or note on a Padeliver order, editable until the rider heads to pickup; the rider sees it on the active job. Not in web-admin yet. **Door handoff built** (`20251228090000`, ADR-050/051, SQL `handoff_code`; PR #87; migration on hosted 2026-12-20, ops amount blank so no order asks for a code yet): "I'm here" within 200 m pushes "Your rider is here" and shows the customer what to pay; a 4-digit code only on a rider-fronted Pabili whose receipt reaches the ops amount (Settings, default never), with "Can't get the code?" after 5 min → web-admin Errands → Handoff review; the receipt records where the items were bought. Tried in the prototype only; not on a phone |
| F3.1–F3.4 | Full Padeliver E2E | 🔧 | Customer form, seller proof, rider pickup flow (no purchase step, no float), drop-off photo and settle for the delivery fee only (SQL `padeliver`). Cargo size (F3.2) not asked; admin shows Padeliver errands like Pabili. Not yet tried on a phone. Once the rider taps "Head to pickup" the job can't be given back, by the rider or the 30-minute timeout; ops cancels, and a stalled pickup is flagged Stuck (ADR-048, `20251223090000`, on hosted 2026-12-19) An ops cancel after "Head to pickup" (`picking_up`/`in_transit`) opens a parcel "to settle" case that ops closes with where the parcel ended up (ADR-049, `20251225090000`, SQL `padeliver_cancel_cases`; on hosted 2026-12-19) |

### 1.5 Matching, tracking, comms

| ID | Feature | Status | Notes |
|----|---------|--------|-------|
| F5.1 | Service toggles | ✅ | Rider home switches → `rider_set_service_toggles` (`20251129120000`, ADR-016); warns when both are off |
| F5.2 | PostGIS match | 🔧 | `match_riders_nearby` filters zone, distance, KYC, toggles, tier float, settlement mode; no cargo-size filter, no rider identity. Only riders whose location is under 10 minutes old (`rider_location_is_fresh`, `PHASE1_BOGO.riderLocationMaxAgeMinutes`) are offered or pickable; the app sends one every 60 s while open. A rider can give an accepted job back before buying or picking up (`rider_release_errand`, reason kept in `errand_rider_releases`): float and commission hold return, the customer is pushed and re-picks, and that rider can't be picked again for it. Chat history stays with the rider who wrote it (`20251217090000`, on hosted 2026-12-16; PR #58). Customer Home header map shows nearby riders via `nearby_riders_preview` (`20251210090000`, on hosted 2026-12-10; ~250 m cells of 2+ riders, total count, no ids; polled every 30 s). `match_riders_nearby` is internal since `20251219090000` (on hosted 2026-12-17, PR #62): the customer's rider list comes from `customer_match_riders`, which only answers for the caller's own awaiting errand, from its pickup, with distance rounded. Rider positions are checked before they are stored (`20251220090000`, PR #63) |
| F5.3 | GPS & live map | 🔧 | Foreground GPS only (`expo-location`, no background task). While online the rider's position is watched (high accuracy, 5 s / 10 m) and `shouldPushFix` (`@norte/shared` `location-fix.ts`) decides what goes to `rider_update_location`: moves at most every 15 s, a heartbeat every ~60 s when still, vague fixes and GPS jumps held back unless the pin would go stale; manual refresh kept. Customer Home shows an approximate nearby-riders map (`nearby_riders_preview`, migration `20251210090000` on hosted). No per-errand customer tracking yet. Not tried on a phone |
| F5.4 | Offline / SMS fallback | ⬜ | No outbox, no MMKV/SQLite wiring despite `ARCHITECTURE.md` |
| F5.5 | Chat | 🔧 | **Merged to staging 2026-12-12** (`feat/F5.5-chat`) (ADR-038), **on hosted 2026-12-12** (migration `20251212090000`, `send-push` redeployed). One thread per errand from the rider's accept until delivered or cancelled: text, camera photos, quick replies (the agreed out-of-stock question), unread counts, Seen, resend after a failure, report a message. Messages tab on both sides and a Message button on the customer's errand and the rider's job. Push `message` to the other person, at most one a minute per unread thread, never with the text. Admin: reported messages on Errands and a read-only chat per errand. SQL `errand_chat`, Vitest; checked in the browser prototype; not tried on a phone. **Missing:** cancel by agreement |
| F5.6 | Push + live status | 🔧 | **Part 1 built** (`feat/F5.6-push-live-status`): `errands` on Supabase Realtime (migration `20251204120000`, SQL `errands_realtime`); `useLiveErrands` re-reads the row on each change and on app foreground. Customer errand updates live, opens from Activity (`/request?errand=`), **Cancel** before shopping starts (`customerCancelPath`: awaiting rider/confirm → `customer_cancel_errand`, confirmed → `cancel_active_errand`); the server enforces the same rule since `20251204130000` (riders can still cancel any active errand). Rider: a pick buzzes the phone and opens Jobs while Norte is open; Jobs updates live (15 s poll while a pick waits, because Realtime can't tell a rider they were removed). Activity lists the customer's errands. **Part 2 built 2026-12-11** (`feat/F5.6-push-notifications`): `push_tokens` + `push_outbox` filled by triggers (pick, accept, decline/expiry, steps, cancel, top-up and KYC decisions; never the person who acted), `send-push` Edge Function → Expo push API, phone registration after sign-in and the app lock, Android channels, tapped pushes open the errand / Jobs / Commission credit / onboarding; `eas.json` development and preview builds (one app since F1.13). **On in hosted 2026-12-11:** migration applied, `send-push` deployed, `PUSH_WEBHOOK_SECRET` + `push_settings` saved (a test call from the database returned 200). EAS projects `@rrndxx/norte-customer` / `@rrndxx/norte-rider`, Firebase `norte-16aef`, FCM V1 key in EAS for both; first rider development build done (EAS `326a9d3c`). **Not yet seen:** a push arriving on a phone; customer build needs its EAS env vars. Migration on hosted 2026-12-04; not yet tried on a phone |
| F5.7 | Rider tabs | 🔧 | Merged to staging 2026-12-12 (`feat/F5.7-rider-tabs`): `(rider)/(tabs)` with Home, Jobs, Messages, Account. Going online is the GO button on Home, which says why going online is blocked and opens the fix; going offline is tapping the status chip on Home (2026-12-20: the tab-bar Online button was removed, cash on hand is also on Home, rider pins are coral). One `RiderWorkProvider` owns presence, jobs, credit, the location sync and the new-pick alert. A suspended rider finishing a job sees only Jobs and Account. Vitest for the rules; checked in the browser prototype; not tried on a phone or the emulator |

### 1.6 Payments, float, ledger

| ID | Feature | Status | Notes |
|----|---------|--------|-------|
| F6.1 | Declare float, reserve/release | ✅ | Rider home: declare cash (tier-capped), go online, available-float display; reserve on accept, release on delivered/cancel |
| F6.2 | Customer prefund | ⬜ | Manual GCash proof + admin approval per Sprint 2–3 lock; nothing built |
| F6.3 | Commission credit | ✅ | `feat/F6.3-rider-credit` (migrations `20251204160000` + `20251204170000`, SQL `rider_credit`): go online needs ₱200 credit; the rider list and the pick skip riders whose credit can't cover the job's commission (12% of the fee); accept **holds** it, delivery turns it into the **charge**, any cancel after accept **releases** it. Rider app: balance on Home ("Top up at least ₱200…" when low) and a **Commission credit** screen (top up, history). Errands accepted before this have no hold and aren't charged. Not yet checked on a phone |
| F6.4 | Credit ledger / earnings | 🔧 | `rider_credit_ledger` built (append-only, balance = sum, `job_kind` + `job_id`); `rider_credit_summary()`; the rider's **credit history** list is on the Commission credit screen. **Earnings built** (`feat/F5.7-rider-tabs`): today on Home, today + this week and each delivered job on Jobs → Past, read from `errand_settlements` (`summarizeEarnings`, Philippine time); not tried on a phone; `ledger_entries` / `payment_intents` (prefund) not migrated |
| F6.5 | Receipt mismatch flow | 🟡 | **On staging and hosted** (#60; migration `20251218090000` and `send-push` v4 on hosted 2026-12-16; not yet checked on phones): a Pabili receipt above 110% of the budget is refused (`over_budget_needs_approval`) until the customer approves a rider's request (`rider_request_budget` → `customer_answer_budget`), or ops answers for a customer who called (`admin_answer_budget`, reason required; admin Errands lists waiting requests). Push both ways (`budget_request`, `budget_answer`). Rule in `packages/shared/src/domain/goods-budget.ts`. Not covered: a dispute after delivery |

### 1.7 Trust, safety, admin

| ID | Feature | Status | Notes |
|----|---------|--------|-------|
| F7.1 | Live trip share | ⬜ | |
| F7.2 | SOS | ⬜ | |
| F7.3 | Ratings & incidents | 🟡 | **Ratings part 1 built on `xyp-frontend`** (ADR-040, migration `20251214090000`, **on hosted 2026-12-14**): `errand_ratings` + `rate_errand` (both sides, once, 7 days after the settlement, blind; notes ops-only), `errand_rating_states`, `rider_rating_summaries` (from 5 ratings). Customer app: "How was your rider?" card on a delivered errand, "Rate rider" pill in Activity, ★ average in the rider picker. Rules in `@norte/shared` `ratings.ts`. **Still to do:** rider → customer card in the rider app, "Top rider" badge, `rider_at_fault` on cancel cases, web-admin low-ratings list. Incidents not designed |
| F9.5 | Suki riders | 🟡 | **Built on `xyp-frontend`, migration on hosted 2026-12-14** (ADR-045, migrations `20251215090000`, `20251216090000`): `customer_sukis` + `set_suki` (after 3 delivered errands, max 10), `suki_states`, `my_sukis` (short name, availability word), `rider_errand_is_suki`. Customer app: "Make them your suki" under a delivered errand, Home "Your suki" row, one-tap "Send to Juan" with fallback to the rider list, Your suki screen (book; press and hold a card to remove), hearts in the picker (order unchanged). Rider app: "Your suki customer" on the job. Rules in `@norte/shared` `suki.ts`. **Still to do:** rider privacy notice line (`KYC_CONSENT_VERSION`), phone check |
| F9.1 | Customer vouchers | 🔧 | **Built on `xyp/customer-vouchers`; migrations on hosted 2026-12-21; app/admin not merged, not tried on a phone** (ADR-039, plan `docs/superpowers/plans/2026-12-21-customer-vouchers.md`): welcome ×2 (once per phone hash), come back, every 10th, promo codes (holiday campaigns up to 50% off), monthly budget, counted-errand check; quote preview → reserve → spend/release by triggers; rider gets `promo` credit = discount, commission on full fee; app Vouchers screen + promo field; admin Promos (budget, campaigns, codes, voucher search/void, abuse signals). Hardening `20260102090000` (final audit: per-account new-customer check, per-rider daily cap, holiday vouchers end with their campaign, all-or-nothing welcome, customers can't read void notes, no clamp on budget drift); admin rules form; app shows the voucher on the open errand, the rider picker and the rider's door amount (unknown if the lookup fails), Place stops on a re-priced fee; the welcome vouchers arrive as a gift box the customer taps open (`WelcomeGift`, 2026-12-22). Audit fixes 2026-12-23 (`20260103090000`, on hosted 2026-12-23): welcome for new accounts only, early promo codes don't lock a customer out, riders see "₱35 cash + ₱20 Norte credit" before accepting and a net "Collect" amount, the bigger-budget card counts the voucher, admin can set next month's budget and is warned until it is set. SQL `customer_vouchers` 118/118 (hosted, rolled back, 2026-12-23). Missing: races (need Docker), Playwright smoke, customer referrals |
| F9.2–F9.4 | Rider rewards & referrals | ⬜ | **F9.4 partly built with F9.1** (admin Promos: rules, budget, reports and abuse signals for customer vouchers). Rest **planned** (ADR-039, spec `2026-12-07-rewards-ratings-design.md`): rider rewards, referrals, promo credit cash-out later |
| F7.5 | Fare configuration | 🔧 | Built (`20251204090000`, ADR-026): versioned `zone_fare_config`, `fare_for_distance` (mirrored by `computeDeliveryFeeCentavos`, parity-tested), `admin_set_zone_fare`; web-admin `/zones` editor with flat / per-km / bands, distance basis, limits, live preview and history. The migration seed (local and CI stacks) is flat ₱55 for every zone, and the tests rely on it; **hosted Bogo is intentionally distance-based, ₱5 base + ₱2/km, set by ops in web-admin (decided 2026-12-09)**. Used by `quote_delivery`; the app orders through `create_errand_v2` (PR 18). The old `create_errand` is revoked from the apps (`20251204180000`) |
| F7.4 | Web admin | 🔧 | **KYC**, **errands**, **riders** (tier, KYC, toggles, float), **zones** (fare editor, F7.5) and **dashboard** (7-day status mix, fees, commission, fleet/queue, latest errands) read Supabase. **Settings** has three cards, rider top-up (GCash) details, new-customer trust numbers (starter cap, delivered threshold) and the **support contact** (phone and/or Facebook link, `20251226090000`, SQL `support_contact`), all saved through admin RPCs. The app shows the support contact as **Call Norte** / **Message on Facebook** buttons (`ContactNorte`, cached on the phone for offline use) on both Account screens, the code screen before sign-in, the privacy notice, the customer on-hold notice, a customer errand past cancelling, a rider job past give-back, closed top-ups and a suspended or rejected rider review; nothing shows until ops sets a value; no disputes, no top-up queue, no user management. **Errands** shows each store receipt (amount, how far over budget, photo). **Errands → Cancel** (with a reason) ends any open errand, e.g. a rider who goes silent after the customer can no longer cancel: `admin_cancel_errand` (`20251204140000`, SQL `admin_cancel_errand`) releases the rider's float and logs the reason, which the customer and rider can read (the apps don't show it yet). **To settle** (top of Errands): a Pabili the rider paid for that is cancelled after shopping started (rider drop or ops) takes the receipt total (or budget) off the rider's declared cash and opens a case; ops records what happened (`20251204150000`, SQL `cancel_goods_cases`) |
| F7.6 | Top-up approval | ✅ | Riders send amount + GCash reference number (`rider_request_topup`; no screenshot). Web-admin **Top-ups** page (sidebar badge): approve after checking Norte's GCash history, or reject with a reason the rider sees (`admin_review_topup`). **Riders** page: credit column + **Adjust** with a reason (`admin_adjust_rider_credit`). **Settings**: Norte's GCash name / number and the limits (`admin_set_payment_settings`) |

---

## What is solid today

- [x] Docs + `PHASE1_BOGO` + ADRs
- [x] Tests — `pnpm test`: **478** in `@norte/shared` + **93** in mobile + **23** in web-admin; SQL: every file green on hosted in a rolled-back transaction with the new migration (2026-12-09; `permission_actors` 314, `fares_generated` 236 assertions); CI also runs the rider sign-up flow end to end
- [x] Postgres: zones, profiles, rider trust/float, errand lifecycle with float reserve/release, receipts, settlements, status events, versioned zone fares, single-use delivery quotes
- [x] Authorization hardening: no client writes for trust/money state; toggles/tier/KYC ops-managed; internal RPCs revoked from `PUBLIC`; one active errand per rider (`20251129100000`, `20251129110000`, ADR-016)
- [x] Mobile customer: phone OTP (test codes) → Pabili form with map pins and a locked quote → nearby riders → pick → status (manual refresh) → receipt + door amount
- [x] Mobile rider: OTP → onboarding (tier, profile, KYC photos with consent, unit photo + details, submit) → declare cash → go online (foreground GPS) → service toggles → incoming jobs (accept/decline + countdown, pins) → receipt capture → cash-at-door settlement
- [x] Stale rider confirms expire automatically every minute
- [x] Web-admin: real data on overview, errands, riders, zones (fare editor); KYC queue with per-document approve/reject + reasons, unit details and duplicate-account flags

---

## Known lapses (Phase 1)

**Product** (pilot blockers are tracked in `docs/PILOT_CHECKLIST.md`)

- Real SMS built but off on hosted (test codes only until Semaphore credits + sender name) — F1.1, ADR-041
- Push with Norte closed (F5.6 part 2) is on in hosted but not yet seen arriving on a phone; no delivery receipts read yet
- Commission credit (F6.3) needs ops to set Norte's GCash in Settings before riders can top up; until then ops adds credit from the Riders page
- Fastest rider and the picker map (F2.8 / F2.2) are built on `feat/F2.8-fastest-rider`; migration `20251230090000` on hosted 2026-12-20; not tried on a phone
- Seller-paid proof not shown in web-admin yet (customer + rider see it)
- Padeliver: no cargo size (F3.2); not yet tried on a phone
- Item photos (F2.1) wait for migration `20251229090000` on hosted; unattached uploads aren't cleaned up yet; the customer can choose rider-pays or pay-the-store (F2.4 partial) but not prefund, and cannot attach a seller proof to a Pabili
- Customer trust (F1.11): the starter cap is **per errand**, so a new customer can hold several ₱300 cash-on-delivery Pabili errands at once; whether to cap the total across open errands is an open question for the developer
- Customer trust (PR 32) is on hosted, but not yet tried on a phone or in the browser; web-admin must be redeployed from staging (the old admin's cancel-case resolve calls a dropped 5-arg RPC)
- App lock (F1.12) not yet tried on a phone; Face ID on iPhone needs a development build (Expo Go: fingerprint and PIN only); "riders must lock" is enforced by the app, not the server
- Pilot success metrics in `docs/PILOT.md` cannot be measured yet (no trip-duration or dispute reporting)

**Engineering**

- `supabase/functions/` holds `kyc-upload`, `send-sms` (F1.1) and `send-push` (F5.6) — no Xendit webhook or routing function yet
- KYC photos are shrunk to 1280 px on the phone so `kyc-upload` fits hosted Edge Function limits (ADR-018); not yet tested on a device
- Rider location is foreground-only; a rider whose phone locks drops out of matching after ~5 minutes (accepted for the pilot, ADR-032)
- Fee distance is straight line × road factor (Google Routes later, ADR-030); fare guards built (zone, max distance, no-store fee, 150 m rule, ADR-031) and the old `create_errand` revoked from apps (`20251204180000`)
- KYC retention has no deactivation flag or purge job — the 12-month policy is documented, not enforced
- Camera-only capture blocks gallery reuse but is **not** liveness: a photo of a photo can still pass a manual check; face-match stays Phase 2
- `supabase/seed.sql` is empty, so `db reset` yields no test customer/rider
- `scripts/e2e/rider-flow.mjs` stops at "rider goes online"; whole errands (Pabili COD and pay-store, Padeliver, cancel to settle, over-cap receipt, suspend) are covered by `scripts/e2e/flows/` in CI, started by hand (ADR-047) (ADR-034)
- Git remote is still `devsdotio/sugo` after the `norte` rename; `supabase/config.toml` sets `site_url` to port **3000** while web-admin runs on **3001**
- `eas.json` has development and preview builds (one app, F1.13) on the EAS project `@rrndxx/norte` (FCM key upload and first build pending); no Sentry; the map has not been tried on a phone yet
- Palette: Sunset Coral (ADR-024) with Figtree in tokens, web-admin and mobile; logo (winged-F, Electric Blue) and animated launch splash in place 2026-12-09 — native splash and new icons still to be checked on a device build

**Ops / compliance**

- `docs/COMPLIANCE.md` checklist largely open
- Staging ownership, SMS vendor, Supabase region open (`docs/OPEN_QUESTIONS.md`)

---

## Next actions (ordered)

Build order from `docs/plans/pilot-hardening.md` (each its own PR to `staging`):

1. ~~**F1.10** admin "Send back"~~ — built and on hosted (`feat/F1.10-admin-send-back`); click through it in admin before merging.
2. **F1.1** real SMS OTP (Semaphore).
3. **F5.6** part 1 built (live status, Activity, Cancel, in-app pick alert); part 2 push built and on in hosted 2026-12-11; next: see a push arrive on a rider account, then a customer account.
4. **F6.3 / F6.4 / F7.6** rider commission credit: ledger, GCash top-up approval, online/accept guards, hold → deduct / release.
5. ~~**F2.8** Fastest rider offers~~ — built (`feat/F2.8-fastest-rider`, PR #90 merged, migration on hosted 2026-12-20, `send-push` redeployed); next: a phone check.
6. **F3.3 guards + F2.9** service fee bands; revoke `create_errand`.
7. **F3.4** proof of delivery + "Pin was wrong".
8. **F3.1** Padeliver form.

After that: F1.11 follow-ups (final privacy notice text, per-customer total cap decision, seller proof on pay-the-store Pabili), F2.4 over-float warning and prefund, F6.5 receipt mismatch, F6.2 prefund, F5.5 cancel by agreement, F7.1–F7.3 safety, Google Routes (ADR-030) once billing exists.

**Design round 2026-12-07** (specs approved; build in this order, each its own plans and PRs):

1. **Test hardening** (ADR-034): permission matrix, property and race tests, nightly Maestro/Playwright on a local stack, lint in CI, `docs/RISK_SCENARIOS.md`.
2. **Pabili ordering v2** (ADR-035–038): Google maps, road distance at Continue, store list + search, in-errand chat.
3. **Rewards and ratings** (ADR-039/040): F9.1–F9.4, F7.3.

When a row moves to ✅, update **`docs/FEATURES.md`** in the same PR.
