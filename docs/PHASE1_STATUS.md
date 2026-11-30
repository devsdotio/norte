# Phase 1 (Bogo) — implementation status

**Last updated:** 2026-11-29 · **Branch snapshot:** `staging`

Canonical feature IDs: `docs/FEATURES.md`. Locked numbers: `docs/PHASE1_LOCKED.md`. Sprint order: `docs/ROADMAP.md`.

## How to read this doc

| Symbol | Meaning |
|--------|---------|
| ✅ | Shipped — usable in app/admin on a configured Supabase project |
| 🔧 | Backend only — migration/RPC/tests in repo; no product UI yet |
| ⬜ | Not started |
| 🚫 | Intentionally deferred per `PHASE1_LOCKED.md` / Phase 2 |

**Rule:** `docs/FEATURES.md` marks **[x]** only when the feature is **pilot-usable**, not when SQL alone exists.

---

## Sprint position

| Sprint | Theme | Repo readiness |
|--------|--------|----------------|
| **1** | Foundation & trust | **~70%** — migrations + KYC path; gaps below |
| **2** | Pabili core loop | **~15%** — RPCs exist; mobile customer flow missing |
| **3** | Padeliver & prefund | **0%** product |
| **4** | Safety & launch | **0%** product |

**Current milestone:** Close Sprint 1 ops gaps → start Sprint 2 (rider presence + Pabili UI).

---

## Infrastructure checklist (do first)

- [x] All `supabase/migrations/*.sql` applied to **hosted** project (8 migrations; verify with `supabase/README.md`)
- [x] Storage bucket `kyc-documents` exists and RLS matches migration `20251128100000_*`
- [ ] Mobile `EXPO_PUBLIC_SUPABASE_*` and web-admin `NEXT_PUBLIC_*` + `SUPABASE_SERVICE_ROLE_KEY` set
- [ ] SMS OTP provider chosen and tested (`docs/OPEN_QUESTIONS.md` #1)
- [x] **Web-admin access control** — `/login`, middleware, `profiles.role = admin`; promote first admin via SQL in `supabase/README.md`
- [ ] Optional: `supabase/seed.sql` dev fixtures (test customer + rider)

---

## Feature matrix (Phase 1)

### 1.1 Authentication, onboarding, KYC

| ID | Feature | Status | Notes |
|----|---------|--------|-------|
| F1.1 | Phone OTP | 🔧 | Mobile sign-in wired; production SMS + env required |
| F1.2 | Role & profile | 🔧 | `profiles` + rider onboarding; customer profile minimal |
| F1.3 | Vehicle tier | ✅ | Rider onboarding tier step |
| F1.4 | KYC document upload | ✅ | Mobile upload + admin queue approve/reject/revert |
| F1.5 | Selfie liveness | 🚫 | Phase 1 = photo + admin spot-check (`PHASE1_LOCKED.md`) |
| F1.6 | Tiered approval | ⬜ | Instant Pabili/Padeliver not enforced in UI |

### 1.2 Norte Pabili

| ID | Feature | Status | Notes |
|----|---------|--------|-------|
| F2.1 | Create request | 🔧 | `create_errand` RPC + customer home form (description, category, budget, drop-off, store hint); photo attachment and rider pick still missing |
| F2.2 | Pick rider | 🔧 | Customer home lists nearby riders (distance, tier, float) from `match_riders_nearby` and assigns via `customer_select_rider`; rider names/avatars not exposed yet |
| F2.3 | Accept / decline / timeout | ✅ | Rider **Incoming jobs** screen: accept (reserves float) / decline + 5-min countdown; stale picks are swept every minute by `expire_stale_rider_confirms()` via pg_cron (`20251129150000`), manual RPC still available |
| F2.4 | Settlement mode UI | ⬜ | `resolveSettlementMode` in `@norte/shared` only |
| F2.5 | Receipt capture | ✅ | Rider **Active jobs**: receipt photo + actual goods total → `rider_submit_receipt` (bucket `errand-receipts`, `20251129130000`) moves purchasing → in_transit; customer home shows the total, door amount, and a signed-URL photo link (F6.5 mismatch flow still open) |
| F2.6 | Door COD settlement | ✅ | Rider **Active jobs**: cash collected + optional tip → `rider_settle_errand` records `errand_settlements` (receipt goods + delivery fee + tip, 12% commission on delivery) and delivers; `rider_advance_errand` no longer accepts `delivered` |

### 1.3 Norte Padeliver

| ID | Feature | Status |
|----|---------|--------|
| F3.1–F3.4 | Full Padeliver E2E | ⬜ |

### 1.5 Matching, tracking, comms

| ID | Feature | Status | Notes |
|----|---------|--------|-------|
| F5.1 | Service toggles | ✅ | Rider home switches → `rider_set_service_toggles` (`20251129120000`, ADR-016); shows a warning when both are off |
| F5.2 | PostGIS match | 🔧 | `match_riders_nearby`; needs location + online riders |
| F5.3 | GPS & live map | ⬜ | Maps ADR-003 open |
| F5.4 | Offline / SMS fallback | ⬜ | |
| F5.5 | Chat | ⬜ | |

### 1.6 Payments, float, ledger

| ID | Feature | Status | Notes |
|----|---------|--------|-------|
| F6.1 | Declare float, reserve/release | 🔧 | Mobile home: declare cash, online toggle, foreground GPS + manual refresh (install `expo-location`) |
| F6.2 | Customer prefund | ⬜ | Manual GCash proof path per Sprint 2–3 lock |
| F6.3 | Commission wallet | ⬜ | No schema/ledger yet |
| F6.4 | Ledger / earnings | ⬜ | `ledger_entries` not migrated |
| F6.5 | Receipt mismatch flow | ⬜ | |

### 1.7 Trust, safety, admin

| ID | Feature | Status | Notes |
|----|---------|--------|-------|
| F7.1–F7.3 | Share, SOS, ratings | ⬜ | |
| F7.4 | Web admin | 🔧 | **KYC live**; **errands**, **riders** (tier, KYC, toggles, float), **zones** (`service_zones` fees), and **dashboard** (7-day status mix, fees, commission, fleet/queue, latest errands) all read Supabase; float disputes and fare editing still open |

---

## What is solid today

- [x] Docs + `PHASE1_BOGO` + ADRs
- [x] `@norte/shared` domain tests (`pnpm test` — 23 tests)
- [x] Postgres: zones, profiles, errands lifecycle RPCs, float math, KYC table + bucket migration
- [x] Mobile: flavors, OTP, rider onboarding + KYC upload
- [x] Web-admin: KYC queue + document preview proxy
- [x] Mobile: rider service toggles (Pabili / Padeliver) on rider home (F5.1)
- [x] Mobile: Pabili happy path — create request → nearby riders → pick → rider accepts; rider advances confirmed → purchasing → in_transit → delivered (`rider_advance_errand`, float released on delivered)
- [x] Mobile: rider captures the store receipt (photo + actual total) to leave `purchasing`; customer refreshes the errand to see the receipt total, door amount, and photo (`rider_submit_receipt`, F2.5)
- [x] Cash at the door: rider confirms collected cash (+ tip), settlement row keeps goods / delivery / commission / change (`rider_settle_errand`, F2.6)
- [x] Stale rider confirms expire automatically every minute (`expire_stale_rider_confirms` + pg_cron), so an unanswered pick no longer blocks the errand
- [x] Web-admin reads real data everywhere: errands, riders (float from tier caps), zones and fee overrides, and a 7-day dashboard (status mix, delivery fees, commission, fleet/queue)
- [x] **Authorization hardening (2026-11-29)** — client writes removed from `rider_profiles`/`rider_presence`, KYC + tier are ops-managed, replacing an approved document re-queues the rider, internal RPCs revoked from `PUBLIC` (`20251129100000`); one active errand per rider + zone/toggle/double-book checks in `customer_select_rider` (`20251129110000`)

---

## Known lapses (Phase 1)

**Product**

- No end-to-end Pabili or Padeliver trip in mobile
- Pilot success metrics in `docs/PILOT.md` cannot be measured yet

**Engineering**

- No `supabase/functions/` (Xendit webhook, etc.)
- No Supabase RPC/RLS integration tests (`docs/TESTING.md`)
- CI: `ci.yml` (typecheck + shared tests); branch protection + lint in CI still optional
- Commission is recorded per settlement but not yet deducted from a rider wallet (F6.3) or posted to a ledger (F6.4)

**Ops / compliance**

- `docs/COMPLIANCE.md` checklist largely open
- Sentry, maps vendor, staging ownership open (`OPEN_QUESTIONS.md`)

---

## Next actions (ordered)

1. **Infra checklist** (hosted Supabase + admin auth)
2. **F6.1 UI** — rider declare cash, go online, publish location (unblocks F5.2/F2.2)
3. **F2.1–F2.3 UI** — customer Pabili → pick rider → rider accept (happy path)
4. **F7.4** — errands list from DB; replace dashboard placeholders incrementally
5. **Sprint 2 completion** — F2.4–F2.6, F5.5 chat (per `ROADMAP.md`)

When a row moves to ✅, update **`docs/FEATURES.md`** in the same PR.