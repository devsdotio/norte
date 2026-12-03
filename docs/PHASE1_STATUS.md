# Phase 1 (Bogo) — implementation status

**Last updated:** 2026-12-01 · **Branch snapshot:** `feat/rendyll-phase2`

Canonical feature IDs: `docs/FEATURES.md`. Who is working on what right now: `docs/team/WORKBOARD.md`. Concept-PDF differences: `docs/BLUEPRINT_ALIGNMENT.md`. Locked numbers: `docs/PHASE1_LOCKED.md`. Sprint order: `docs/ROADMAP.md`.

## How to read this doc

| Symbol | Meaning |
|--------|---------|
| ✅ | Shipped — usable in app/admin on a configured Supabase project |
| 🔧 | Backend or partial UI — migration/RPC/hooks in repo; not usable end-to-end |
| ⬜ | Not started |
| 🚫 | Intentionally deferred per `PHASE1_LOCKED.md` / Phase 2 |

**Rule:** `docs/FEATURES.md` marks **[x]** only when the feature is **pilot-usable**, not when SQL alone exists.

---

## Sprint position

| Sprint | Theme | Repo readiness |
|--------|--------|----------------|
| **1** | Foundation & trust | **~90%** — migrations, KYC v2 (per-document review, unit details, in-app selfie), admin auth, float schema + UI; SMS vendor, automated liveness and tiered approval open |
| **2** | Pabili core loop | **~75%** — happy path works in mobile; settlement-mode UI, chat, map, mismatch flow open |
| **3** | Padeliver & prefund | **0%** product |
| **4** | Safety & launch | **0%** product |

**Current milestone:** finish Sprint 2 (F2.4 settlement-mode UI, F6.5 receipt mismatch) **or** open Sprint 3 (Padeliver end-to-end).

---

## Verified locally (2026-12-01)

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

Not verified: a hosted Supabase project, the web-admin UI itself (admin review/approval used
the same service-role updates the app performs), and any device or EAS build.

---

## Infrastructure checklist

- [x] `supabase/migrations/*.sql` in repo — **26 files**, head `20251204100000_delivery_quotes.sql`
- [x] Storage buckets created by migrations: `kyc-documents` (`20251128100000_*`; client writes revoked, JPEG only), `errand-receipts` (`20251129130000_*`)
- [x] `kyc-upload` Edge Function deployed to hosted `NorteExpress` (2026-12-02, version 1, JWT verification on)
- [x] **Web-admin access control** — `/login`, middleware, `profiles.role = admin`; first admin promoted via SQL in `supabase/README.md`
- [x] Local stack applies all 19 migrations + seed via `supabase start` (2026-12-01)
- [x] All 20 migrations applied to the **hosted** project `NorteExpress` (2026-12-02). The first 11 had been applied from the dashboard under other version numbers; history was repaired to the repo numbers, then the other 9 pushed
- [x] `expire-stale-rider-confirms` pg_cron job scheduled on hosted by `20251202100000` after pg_cron was enabled (2026-12-02)
- [ ] `apps/mobile/.env` and `apps/web-admin/.env` set (`README.md` → Environment)
- [ ] SMS OTP provider chosen and tested (`docs/OPEN_QUESTIONS.md` #1)
- [ ] `supabase/seed.sql` dev fixtures (test customer + approved rider) — file exists but is empty

---

## Feature matrix (Phase 1)

### 1.1 Authentication, onboarding, KYC

| ID | Feature | Status | Notes |
|----|---------|--------|-------|
| F1.1 | Phone OTP | 🔧 | `(auth)/phone` + `verify` screens wired with PH normalization; needs Phone provider + real SMS vendor |
| F1.2 | Role & profile | 🔧 | `profiles` + rider onboarding (name, tier) + `ensure_user_profile`. Customers set a saved place (barangay + landmark, optional in-zone GPS point) as sign-up step 3 — `customer_addresses` + `save_customer_address` (ADR-023); skippable. Customer name/profile editing absent |
| F1.3 | Vehicle tier | ✅ | Rider onboarding tier step; tier drives float caps and matching |
| F1.4 | KYC document upload | ✅ | Six documents: gov ID, license front/back, vehicle OR/CR, selfie. Unit details (plate, OR/CR numbers, make/model/color, license no. + expiry) in `rider_vehicle_details`; per-document approve/reject with a reason the rider sees; rider approval blocked until every required doc is approved; re-upload resets review and returns to `draft`; queue flags license/plate/OR/CR/photo reuse across accounts, including rejected riders (advisory, ADR-017). Uploads go through the `kyc-upload` Edge Function: bytes are sniffed and re-encoded to JPEG (EXIF/GPS stripped), and the bucket rejects client writes (ADR-018) |
| F1.5 | Selfie liveness | 🔧 | Every KYC image is captured in-app (front lens for the selfie, rear for documents; no gallery uploads) and ops compares the selfie to the license; no automated liveness/spoof detection and no pre-shift recheck |
| F1.6 | Tiered approval | ⬜ | Every approved rider can take both services; no per-tier Pabili/Padeliver gate in UI or matching |
| F1.7 | Extra clearances | 🔧 | **Unit photo built** (`xyp-frontend`, 2026-12-03): `vehicle_photo` kind, taken on the Unit step for every tier, required at submit/approval; make/model/color dropped from the form and submit gate (migration `20251203100000`, `kyc-upload` accepts the kind — neither deployed). Still to build (ADR-021): Barangay Clearance (T1), NBI/Police Clearance (T2–4) |
| F1.8 | One account per person, trust lock | 🔧 | `20251202090000`: government ID / license / plate claimed at submit (`rider_unique_claims`), server KYC gate on online/cash/accept, rider writes via RPC only, locked while pending/approved/suspended, ops transitions via `admin_*` RPCs with a stored remark history (`rider_kyc_events`). Rider identity screen and admin reject-with-reason are built; admin suspend (with reason) / reinstate and remark history are on web-admin Riders, and riders see their own history on the review screen (`xyp-frontend`); not on hosted Supabase |
| F1.9 | Rider profile & edit requests | ⬜ | ADR-022. Submitting an edit request takes the rider offline until ops decides |

### 1.2 Norte Pabili

| ID | Feature | Status | Notes |
|----|---------|--------|-------|
| F2.1 | Create request | 🔧 | `create_errand` RPC + customer home form (description, category, budget, drop-off, store hint). **No photo attachment**; no Padeliver form |
| F2.2 | Pick rider | 🔧 | Nearby list from `match_riders_nearby` (distance, tier, available float) + `customer_select_rider`; rider name/avatar not exposed |
| F2.3 | Accept / decline / timeout | ✅ | Rider **Incoming jobs**: accept (reserves float) / decline + 5-min countdown; stale picks swept every minute by `expire_stale_rider_confirms()` via pg_cron, manual RPC still available |
| F2.4 | Settlement mode UI | ⬜ | `resolveSettlementMode` runs in the customer form with float treated as infinite; no visible choice, no over-float/prefund warning |
| F2.5 | Receipt capture | ✅ | `rider_submit_receipt` (photo + actual goods total, bucket `errand-receipts`) moves purchasing → in_transit; customer sees total, door amount and a signed-URL photo |
| F2.6 | Door COD settlement | ✅ | `rider_settle_errand` records `errand_settlements` (receipt goods + delivery fee + tip, 12% commission on delivery, change) and delivers; `rider_advance_errand` cannot deliver |

### 1.3 Norte Padeliver

| ID | Feature | Status | Notes |
|----|---------|--------|-------|
| F3.1 | Map pins | ⬜ | Planned (ADR-025): pickup/drop-off/store pins on an OpenFreeMap map (MapLibre in a web view; works in Expo Go, no key). Plan: `docs/plans/maps-distance-fees.md` |
| F3.3 | Distance-based fee quote | 🔧 | Server side built (`20251204100000`): `quote_delivery` (PostGIS straight line × road factor, priced with the zone fare, 10-min single-use, 30/hour), `create_errand_v2` locks the fee, points and distance on the errand; rider basis via `quote_rider_fees` + `customer_select_rider_v2` (old pick blocked by trigger). App (step 4, `feat/F3.3-map-ui`): MapLibre/OpenFreeMap map in a WebView, pin picker, Pabili form quotes before ordering and orders with `create_errand_v2`, per-rider fees on the rider basis, rider jobs show pins + directions. Padeliver form still F3.1. Live mode needs `20251204090000` + `20251204100000` on hosted |
| F3.1–F3.4 | Full Padeliver E2E | ⬜ | Schema supports it (`kind`, `cargo_size`, `customer_paid_seller` check); no customer, rider or admin flow |

### 1.5 Matching, tracking, comms

| ID | Feature | Status | Notes |
|----|---------|--------|-------|
| F5.1 | Service toggles | ✅ | Rider home switches → `rider_set_service_toggles` (`20251129120000`, ADR-016); warns when both are off |
| F5.2 | PostGIS match | 🔧 | `match_riders_nearby` filters zone, distance, KYC, toggles, tier float, settlement mode; no cargo-size filter, no rider identity |
| F5.3 | GPS & live map | ⬜ | Foreground GPS only: `expo-location`, ~60s refresh while online, manual refresh, `rider_update_location`. No map, no customer-side tracking, no background task |
| F5.4 | Offline / SMS fallback | ⬜ | No outbox, no MMKV/SQLite wiring despite `ARCHITECTURE.md` |
| F5.5 | Chat | ⬜ | No table, no UI |

### 1.6 Payments, float, ledger

| ID | Feature | Status | Notes |
|----|---------|--------|-------|
| F6.1 | Declare float, reserve/release | ✅ | Rider home: declare cash (tier-capped), go online, available-float display; reserve on accept, release on delivered/cancel |
| F6.2 | Customer prefund | ⬜ | Manual GCash proof + admin approval per Sprint 2–3 lock; nothing built |
| F6.3 | Commission wallet | ⬜ | Commission recorded per settlement, but no wallet table and no deduction |
| F6.4 | Ledger / earnings | ⬜ | `ledger_entries` and `payment_intents` are **not migrated**; no earnings screen |
| F6.5 | Receipt mismatch flow | ⬜ | Actual > estimate is only recorded at settlement; no approval step, no admin dispute tool |

### 1.7 Trust, safety, admin

| ID | Feature | Status | Notes |
|----|---------|--------|-------|
| F7.1 | Live trip share | ⬜ | |
| F7.2 | SOS | ⬜ | |
| F7.3 | Ratings & incidents | ⬜ | |
| F7.5 | Fare configuration | 🔧 | Built (`20251204090000`, ADR-026): versioned `zone_fare_config`, `fare_for_distance` (mirrored by `computeDeliveryFeeCentavos`, parity-tested), `admin_set_zone_fare`; web-admin `/zones` editor with flat / per-km / bands, distance basis, limits, live preview and history. Every zone seeded flat ₱55. Used by `quote_delivery`; apps still on the old `create_errand` pay the fare at the shortest distance until step 4 ships |
| F7.4 | Web admin | 🔧 | **KYC**, **errands**, **riders** (tier, KYC, toggles, float), **zones** (`delivery_fee_base_centavos`) and **dashboard** (7-day status mix, fees, commission, fleet/queue, latest errands) read Supabase. **Settings is a placeholder**; no fare editing, no float disputes, no user management |

---

## What is solid today

- [x] Docs + `PHASE1_BOGO` + ADRs
- [x] `@norte/shared` domain tests — `pnpm test`: **44 tests** (payments, float, money, KYC tiers/unit fields/reuse keys, schemas, errand transitions)
- [x] Postgres: zones, profiles, rider trust/float, errand lifecycle with float reserve/release, receipts, settlements, status events
- [x] Authorization hardening: no client writes for trust/money state; toggles/tier/KYC ops-managed; internal RPCs revoked from `PUBLIC`; one active errand per rider (`20251129100000`, `20251129110000`, ADR-016)
- [x] Mobile customer: phone OTP → Pabili form → nearby riders → pick → live status → receipt + door amount
- [x] Mobile rider: OTP → onboarding (name, tier, six KYC documents with consent, unit details, submit-for-review) → declare cash → go online (foreground GPS) → service toggles → incoming jobs (accept/decline + countdown) → receipt capture → cash-at-door settlement
- [x] Stale rider confirms expire automatically every minute
- [x] Web-admin: real data on overview, errands, riders, zones; KYC queue with per-document approve/reject + reasons, unit details and duplicate-account flags

---

## Known lapses (Phase 1)

**Product**

- **Padeliver has no product path** — no customer form, rider flow or POD (F3.1–F3.4)
- Pabili requests cannot attach photos (F2.1) and the customer cannot choose a settlement mode (F2.4)
- Pilot success metrics in `docs/PILOT.md` cannot be measured yet (no trip-duration or dispute reporting)

**Engineering**

- `supabase/functions/` holds only `kyc-upload` — no Xendit webhook, no match/reserve functions
- `kyc-upload` has only run against the local stack — it is not deployed to any hosted project, so hosted KYC uploads fail until it is
- KYC photos are shrunk to 1280 px on the phone so `kyc-upload` fits hosted Edge Function limits (ADR-018); not yet tested on a device or hosted
- SQL tests (`supabase/tests/`, 173 assertions) cover KYC, the trust lock and the Pabili lifecycle; Padeliver and concurrent picks are not covered
- KYC retention has no deactivation flag or purge job — the 12-month policy is documented, not enforced
- Camera-only capture blocks gallery reuse but is **not** liveness: a photo of a photo can still pass a manual check; face-match stays Phase 2
- `supabase/seed.sql` is empty, so `db reset` yields no test customer/rider
- CI (`.github/workflows/ci.yml`) runs typecheck + shared tests only; no lint, no DB tests
- Commission recorded per settlement but not deducted (F6.3) or posted to a ledger (F6.4)
- Git remote is still `devsdotio/sugo` after the `norte` rename; `supabase/config.toml` sets `site_url` to port **3000** while web-admin runs on **3001**
- No `eas.json`, no Sentry; maps chosen (OpenFreeMap, ADR-025) but not integrated
- Brand switched to the blueprint palette (ADR-020) in tokens, web-admin (with Figtree) and mobile; mobile still renders the system font and some hard-coded slate grays; logo assets pending

**Ops / compliance**

- `docs/COMPLIANCE.md` checklist largely open
- Staging ownership, SMS vendor, Supabase region open (`docs/OPEN_QUESTIONS.md`)

---

## Next actions (ordered)

1. **Infra checklist** — apply all 19 migrations to the hosted project, confirm both Storage buckets + the pg_cron job, seed a test customer and an approved rider.
2. **Finish Sprint 2** — F2.4 settlement-mode selector (+ server eligibility) and F6.5 receipt-mismatch approval; show rider names in the picker.
3. **Sprint 3** — F3.1–F3.4 Padeliver end-to-end (`customer_paid_seller`, delivery fee only).
4. **Money plumbing before Xendit work** — `ledger_entries` + `payment_intents` migrations (F6.3/F6.4), then the F6.2 manual GCash proof path.
5. **Testing debt** — RLS/RPC integration tests for float reserve/release and rider-pick races; add lint to CI.
6. **Polish** — F5.5 chat, F5.3 map/customer tracking, F7.1–F7.3 safety, real admin settings/fare editing.

When a row moves to ✅, update **`docs/FEATURES.md`** in the same PR.
