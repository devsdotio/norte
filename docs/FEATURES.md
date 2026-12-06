# Feature tracker

**Legend:** `[ ]` Planned · `[~]` In Progress · `[x]` Completed

**Done = pilot-usable** (mobile or web-admin), not RPC/migration-only. Detailed checklist: **`docs/PHASE1_STATUS.md`**.

**Phase 1** = Pabili + Padeliver MVP · **Phase 2** = Sakay & Barkada + optional merchant directory

Update status here when features ship. Reference IDs in branches and PRs. Payment rules: `docs/PAYMENTS.md`.

## 1.1 Authentication, onboarding, KYC

| ID | Feature | Role | Phase | Status |
|----|---------|------|-------|--------|
| F1.1 | Phone OTP & social sign-in | All | 1 | [~] |
| F1.2 | Unified role & profile (customer / rider); customer saved place, name and privacy consent at sign-up | All | 1 | [~] |
| F1.3 | Vehicle tier registration (1–4) | Rider | 1 | [x] |
| F1.4 | KYC & vehicle document upload | Rider | 1 | [x] |
| F1.5 | Selfie liveness & pre-shift check | Rider | 1 | [~] |
| F1.6 | Tiered approval (Pabili/Padeliver instant; rides when permitted) | Rider / Admin | 1–2 | [ ] |
| F1.7 | Extra clearances: unit photo (every tier, built), Barangay Clearance (T1), NBI/Police Clearance (T2–4) — ADR-021 | Rider / Admin | 1 | [~] |
| F1.8 | One rider account per person; server KYC gates; details locked under review and after approval — ADR-022 | Rider / Admin | 1 | [~] |
| F1.9 | Rider profile: verified selfie as photo, read-only details, edit requests reviewed by admin — ADR-022 | Rider / Admin | 1 | [ ] |
| F1.10 | Admin "Send back" for a pending application (reason) + missing required photos shown in the KYC queue | Admin | 1 | [~] |
| F1.11 | Customer trust: starter cap, track record, suspend — ADR-033 | Customer / Rider / Admin | 1 | [~] |

## 1.2 Norte Pabili (pasabuy)

| ID | Feature | Role | Phase | Status |
|----|---------|------|-------|--------|
| F2.1 | Create Pabili request (list, photos, category, estimated budget) | Customer | 1 | [~] |
| F2.2 | Pick rider from nearby eligible list (float + tier filter) | Customer | 1 | [~] |
| F2.3 | Rider accept / decline with confirm timeout | Rider | 1 | [x] |
| F2.4 | Settlement mode selector & eligibility (`PAYMENTS.md`) — pay-the-store choice on Pabili built; over-float warning and prefund open | Customer / System | 1 | [~] |
| F2.5 | Receipt capture & purchased status | Rider | 1 | [x] |
| F2.6 | Door settlement (goods actual + delivery fee; COD) | Customer / Rider | 1 | [x] |
| F2.7 | Optional store directory (no full menu) | Customer | 2 | [ ] |
| F2.8 | "Fastest rider": offer to the closest eligible riders, first to accept wins (ADR-027) | Customer / Rider | 1 | [ ] |
| F2.9 | Pabili service fee by item-budget band, set per zone, 100% to rider (ADR-029) | Customer / Admin | 1 | [x] |

## 1.3 Norte Padeliver (pickup only)

| ID | Feature | Role | Phase | Status |
|----|---------|------|-------|--------|
| F3.1 | Map pin, landmarks, pickup & drop-off (OpenFreeMap, ADR-025) — pins in Pabili (PR 18) and the Padeliver form (P8) built | Customer | 1 | [~] |
| F3.2 | Cargo size presets → tier filter | Customer | 1 | [ ] |
| F3.3 | Distance-based delivery fee quote, locked on the errand — Pabili and Padeliver (ADR-026); 150 m rule + `create_errand` revoked (ADR-031); Google road distance later (ADR-030) | Customer / System | 1 | [~] |
| F3.4 | Seller paid proof (screenshot/notes) + proof-of-delivery photo + "Pin was wrong" report (ADR-031) | Customer / Rider | 1 | [~] |
| F3.5 | Multi-stop Padeliver | Customer | 2 | [ ] |

## 1.4 Sakay & Barkada (Phase 2)

| ID | Feature | Role | Phase | Status |
|----|---------|------|-------|--------|
| F4.1 | Sakay 1-pax booking | Customer / Rider | 2 | [ ] |
| F4.2 | Barkada group rides | Customer / Rider | 2 | [ ] |
| F4.3 | Pax & luggage filter | Customer | 2 | [ ] |
| F4.4 | Arrival alert & boarding PIN | Customer / Rider | 2 | [ ] |
| F4.5 | Fare matrix & peak rules | System | 2 | [ ] |

## 1.5 Matching, tracking & comms

| ID | Feature | Role | Phase | Status |
|----|---------|------|-------|--------|
| F5.1 | Service toggles (Pabili, Padeliver, …) | Rider | 1 | [x] |
| F5.2 | PostGIS nearby riders + float/tier/cargo eligibility | System | 1 | [~] |
| F5.3 | Background GPS & live map | Rider / Customer | 1 | [ ] |
| F5.4 | Offline queue & SMS fallback | Rider / Customer | 1 | [ ] |
| F5.5 | In-app chat & quick replies | Customer / Rider | 1 | [ ] |
| F5.6 | Push notifications (offers, status, top-ups, KYC) + live errand status, Activity history, customer cancel (ADR-032) | Customer / Rider | 1 | [~] |

## 1.6 Payments, float & ledger

| ID | Feature | Role | Phase | Status |
|----|---------|------|-------|--------|
| F6.1 | Declare cash on hand, tier caps, reserve/release float | Rider / System | 1 | [x] |
| F6.2 | Customer prefund (Xendit GCash/Maya/QRPh) | Customer | 1 | [ ] |
| F6.3 | Rider commission credit: prepaid top-up, held per job, deducted on delivery; ₱200 to go online (ADR-028) | Rider | 1 | [x] |
| F6.4 | Credit ledger + rider earnings history (append-only, job_kind + job_id) | Rider / Admin | 1 | [~] |
| F6.5 | Over-estimate / receipt mismatch approval flow | Customer / Rider | 1 | [ ] |

## 1.7 Trust, safety, admin

| ID | Feature | Role | Phase | Status |
|----|---------|------|-------|--------|
| F7.1 | Live trip share URL | Customer | 1 | [ ] |
| F7.2 | Emergency SOS | Customer / Rider | 1 | [ ] |
| F7.3 | Ratings & incident reports | Customer / Rider | 1 | [ ] |
| F7.4 | Web admin (KYC, riders, zones; disputes not built) | Admin | 1 | [~] |
| F7.5 | Fare configuration per zone: flat / per-km / bands, distance basis, versioned (ADR-026) | Admin | 1 | [~] |
| F7.6 | Rider top-up approval (GCash reference number) + credit adjustments with reason (ADR-028) | Admin | 1 | [x] |

## 1.8 Merchant commerce (Phase 2 — from concept blueprint, ADR-019)

The blueprint's Food & Mart marketplace. Not in the Bogo pilot; F2.7 (store directory) is the first step toward it.

| ID | Feature | Role | Phase | Status |
|----|---------|------|-------|--------|
| F8.1 | Hyperlocal store & eatery discovery (carinderia, restaurant, pharmacy, grocery, palengke) | Customer | 2 | [ ] |
| F8.2 | Menu, inventory & add-on modifiers | Customer / Merchant | 2 | [ ] |
| F8.3 | Persistent cart & multi-item checkout | Customer | 2 | [ ] |
| F8.4 | Merchant order queue & prep timer | Merchant | 2 | [ ] |
| F8.5 | Promos, vouchers & paid featured placement | Customer / Merchant | 2 | [ ] |
| F8.6 | Merchant portal in web-admin (onboarding, payouts) | Merchant / Admin | 2 | [ ] |

