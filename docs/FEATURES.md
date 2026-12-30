# Feature tracker

**Legend:** `[ ]` Planned · `[~]` In Progress · `[x]` Completed

**Done = pilot-usable** (mobile or web-admin), not RPC/migration-only. Detailed checklist: **`docs/PHASE1_STATUS.md`**.

**Phase 1** = Pabili + Padeliver MVP · **Pasakay** (tricycle + motorcycle rides) is in Phase 1, switched off per zone until permits (ADR-069) · **Phase 2** = Barkada + merchant menus and orders (the Phase 1 F2.7 store list is their seed)

Update status here when features ship. Reference IDs in branches and PRs. Payment rules: `docs/PAYMENTS.md`.

## 1.1 Authentication, onboarding, KYC

| ID | Feature | Role | Phase | Status |
|----|---------|------|-------|--------|
| F1.1 | Phone OTP (social sign-in deferred, `PHASE1_LOCKED.md`) | All | 1 | [~] |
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
| F1.12 | App lock: one SMS per phone, then PIN or fingerprint/face; riders required — ADR-042 | Customer / Rider | 1 | [~] |
| F1.13 | One app: rider/customer side by account, switch in Account — ADR-043 | Customer / Rider | 1 | [~] |
| F1.14 | First open asks to order or ride; sign-in follows the choice — ADR-044 | Customer / Rider | 1 | [~] |
| F1.15 | Delete account from the app (Play / App Store requirement) — ADR-054 | Customer / Rider | 1 | [~] |
| F1.16 | KYC retention: ID, licence and vehicle files and typed details removed 12 months after a rider is deactivated — ADR-055 | Ops | 1 | [x] |

## 1.2 Norte Pabili (pasabuy)

| ID | Feature | Role | Phase | Status |
|----|---------|------|-------|--------|
| F2.1 | Create Pabili request (list, photos, category, estimated budget) | Customer | 1 | [~] |
| F2.2 | Pick rider from nearby eligible list (float + tier filter) | Customer | 1 | [~] |
| F2.3 | Rider accept / decline with confirm timeout | Rider | 1 | [x] |
| F2.4 | Settlement mode selector & eligibility (`PAYMENTS.md`) — pay-the-store choice on Pabili built; over-float warning and prefund open | Customer / System | 1 | [~] |
| F2.5 | Receipt capture & purchased status | Rider | 1 | [x] |
| F2.6 | Door settlement (goods actual + delivery fee; COD) | Customer / Rider | 1 | [x] |
| F2.7 | Store list + search: "anywhere" default, recent stores, ops-checked `stores`, Google search on tap, customer-added stores reviewed by ops (ADR-037; merchant seed) — directory + usual/popular ranking built, on hosted 2026-12-28 (#151, #153); Google search not built | Customer / Admin | 1 | [~] |
| F2.8 | "Fastest rider": offer to the closest eligible riders, first to accept wins (ADR-027) — built, migration `20251230090000` on hosted 2026-12-20 | Customer / Rider | 1 | [~] |
| F2.9 | Pabili service fee by item-budget band, set per zone, 100% to rider (ADR-029) | Customer / Admin | 1 | [x] |

## 1.3 Norte Padeliver (pickup only)

| ID | Feature | Role | Phase | Status |
|----|---------|------|-------|--------|
| F3.1 | Map pin, landmarks, pickup & drop-off — built on OpenFreeMap (ADR-025, PR 18, P8); **native map merged (PR #145): Google's Maps SDK on Android, Apple Maps on iOS, OpenFreeMap WebView as the fallback (ADR-035 amended 2026-12-28); needs a Google key + a new build** | Customer | 1 | [~] |
| F3.2 | Cargo size presets → tier filter | Customer | 1 | [ ] |
| F3.3 | Distance-based delivery fee quote, locked on the errand — Pabili and Padeliver (ADR-026); 150 m rule + `create_errand` revoked (ADR-031); Google road distance at Continue with limits and fallbacks planned (ADR-030/036) | Customer / System | 1 | [~] |
| F3.4 | Seller paid proof (screenshot/notes) + proof-of-delivery photo + "Pin was wrong" report (ADR-031) | Customer / Rider | 1 | [~] |
| F3.5 | Multi-stop Padeliver | Customer | 2 | [ ] |

## 1.4 Pasakay rides (Phase 1, off until permits, ADR-069) & Barkada (Phase 2)

| ID | Feature | Role | Phase | Status |
|----|---------|------|-------|--------|
| F4.1 | Pasakay (Sakay) booking: tricycle or motorcycle; ride permits — part 1 (switches, permits, admin review) built, no booking yet | Customer / Rider | 1 | [~] |
| F4.2 | Barkada group rides | Customer / Rider | 2 | [ ] |
| F4.3 | Pax & luggage filter | Customer | 2 | [ ] |
| F4.4 | Arrival alert & boarding PIN — planned for Pasakay part 2, nothing built yet | Customer / Rider | 1 | [ ] |
| F4.5 | Fare matrix & peak rules — official ride fares, discount and commission settings built; no peak rules, no quote yet | System | 1 | [~] |
| F4.6 | TODA terminal queue: next driver in the terminal's queue gets the booking (Pasakay part 3) | Rider / Admin | 1 | [ ] |

## 1.5 Matching, tracking & comms

| ID | Feature | Role | Phase | Status |
|----|---------|------|-------|--------|
| F5.1 | Service toggles (Pabili, Padeliver, …) | Rider | 1 | [x] |
| F5.2 | PostGIS nearby riders + float/tier eligibility (cargo filter not built, F3.2) | System | 1 | [~] |
| F5.3 | Background GPS & live map — Android background location while online (ADR-056); customer follows their rider on the errand map | Rider / Customer | 1 | [~] |
| F5.4 | Offline queue & SMS fallback | Rider / Customer | 1 | [ ] |
| F5.5 | In-app chat per errand (text + photos, report), out-of-stock settled in chat, cancel by agreement (ADR-038) | Customer / Rider | 1 | [~] |
| F5.6 | Push notifications (offers, status, top-ups, KYC) + live errand status, Activity history, customer cancel (ADR-032) | Customer / Rider | 1 | [~] |
| F5.7 | Rider side with tabs: Home (one thing to do now), Jobs (current / past), Messages, Account; going online (GO) and offline (status chip) on Home | Rider | 1 | [~] |

## 1.6 Payments, float & ledger

| ID | Feature | Role | Phase | Status |
|----|---------|------|-------|--------|
| F6.1 | Declare cash on hand, tier caps, reserve/release float | Rider / System | 1 | [x] |
| F6.2 | Customer prefund (PayMongo GCash/Maya/QRPh per ADR-066; ADR-013 still says manual GCash proof — plan not decided) | Customer | 1 | [ ] |
| F6.3 | Rider commission credit: prepaid top-up, held per job, deducted on delivery; ₱200 to go online (ADR-028). Online top-ups through **PayMongo** (GCash, Maya, QR Ph; ADR-066, replaces Xendit ADR-053) built, off by default, migration and functions on hosted 2026-12-28 (Xendit removed), waiting for the PayMongo account and secrets; not tried on a phone | Rider | 1 | [x] |
| F6.4 | Credit ledger + rider earnings history (append-only, job_kind + job_id) | Rider / Admin | 1 | [~] |
| F6.5 | Over-estimate / receipt mismatch approval flow | Customer / Rider | 1 | [~] |

## 1.7 Trust, safety, admin

| ID | Feature | Role | Phase | Status |
|----|---------|------|-------|--------|
| F7.1 | Live trip share URL | Customer | 1 | [ ] |
| F7.2 | Emergency SOS | Customer / Rider | 1 | [ ] |
| F7.3 | Ratings (blind, both ways, "Top rider" badge, rider fault on cancel cases — ADR-040) & incident reports — part 1 (customer rates rider, server both ways) built, migration on hosted | Customer / Rider | 1 | [~] |
| F7.4 | Web admin (KYC, errands, riders, customers, zones, settings, top-ups, promos, stores, monitoring, finance; post-delivery problem reports on hosted, not tried on a phone) | Admin | 1 | [~] |
| F7.5 | Fare configuration per zone: flat / per-km / bands, distance basis, versioned (ADR-026; hosted Bogo ₱5 + ₱2/km, seed flat ₱55); a change takes a reason, a review and the typed zone name (on hosted 2026-12-24, in `main`; not tried in a browser) | Admin | 1 | [~] |
| F7.6 | Rider top-up approval (GCash reference number) + credit adjustments with reason (ADR-028) | Admin | 1 | [x] |
| F7.7 | Order photo retention: receipts, proofs, item and chat photos removed 90 days after the errand ends | Ops | 1 | [x] |
| F7.8 | Admin Monitoring page: app problems (Sentry), background jobs, notifications, online payment checks, backend calls, read live (ADR-060) | Admin | 1 | [~] |
| F7.9 | Admin finance: monthly income, expenses, net and growth, hand-entered expenses, CSV (ADR-063). Migration on hosted 2026-12-26; merged (PR #132) and in `main` | Ops | 1 | [~] |

## 1.8 Merchant commerce (Phase 2 — from concept blueprint, ADR-019)

The blueprint's Food & Mart marketplace. Not in the Bogo pilot; the F2.7 store list (Phase 1, ADR-037) is the first step toward it.

| ID | Feature | Role | Phase | Status |
|----|---------|------|-------|--------|
| F8.1 | Hyperlocal store & eatery discovery (carinderia, restaurant, pharmacy, grocery, palengke) | Customer | 2 | [ ] |
| F8.2 | Menu, inventory & add-on modifiers | Customer / Merchant | 2 | [ ] |
| F8.3 | Persistent cart & multi-item checkout | Customer | 2 | [ ] |
| F8.4 | Merchant order queue & prep timer | Merchant | 2 | [ ] |
| F8.5 | Merchant promos & paid featured placement (customer/rider rewards moved to F9, Phase 1) | Customer / Merchant | 2 | [ ] |
| F8.6 | Merchant portal in web-admin (onboarding, payouts) | Merchant / Admin | 2 | [ ] |

## 1.9 Retention & rewards (ADR-039)

| ID | Feature | Role | Phase | Status |
|----|---------|------|-------|--------|
| F9.1 | Customer rewards: welcome, come back, every 10th (40% off, up to ₱60), promo codes; one per errand, fee only | Customer | 1 | [~] |
| F9.2 | Rider rewards: milestone commission-free jobs, weekly goal credit; promo credit for discounts (cash-out later) | Rider | 1 | [ ] |
| F9.3 | Referrals: customer codes, rider codes/QR, limits | Customer / Rider | 1 | [ ] |
| F9.4 | Reward rules, monthly budget, counted-errand checks, reports (web-admin) | Admin | 1 | [~] |
| F9.5 | Suki riders: save a rider after 3 errands, book them directly (ADR-045) — built, migrations on hosted | Customer / Rider | 1 | [~] |
