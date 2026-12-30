# Concept blueprint ↔ repo alignment

Source PDF: **"Norte — Project Concept & Architecture Blueprint"** + **"Feature Tracker & React
Native Tech Stack"** (9 pages). Compared with the repo on **2026-12-01** (branch `feat/rendyll-phase2`).

**How to use this file:** every difference has a status.

- **DECIDED — repo** / **DECIDED — PDF**: settled; the losing side is treated as superseded.
- **OPEN**: needs both developers to agree. Agents must not implement either side of an OPEN row.
- **ALIGNED**: same idea, maybe different words.

When a row is decided, record the decision here, add/adjust an ADR in `DECISIONS.md` if it changes
product or architecture, and update the affected docs/code in the same PR.

---

## 1. The big picture

The PDF and the repo agree on the **foundation**: provincial Bogo-first launch, four vehicle tiers
(bicycle → sedan), zero-rejection onboarding, Phase 1 = delivery / Phase 2 = Sakay & Barkada, PostGIS
on Supabase, Expo + Next.js in a Turborepo/pnpm monorepo, low-signal resilience, COD with
tier-based caps, prepaid driver commission wallet, safety loop (SOS, share link, ratings).

They disagree on **what Phase 1 delivery is**:

| | PDF concept | Repo (built + locked in ADR-006/008/010) |
|---|---|---|
| Model | Food/commerce **marketplace**: merchants, menus, cart, merchant order queue, promos, paid placement | **Pasabuy-first**: customer describes the errand, rider buys/picks up; no merchant catalog at launch |
| Matching | **System dispatch** — request routed to verified drivers in the tier | **Customer picks** a rider from an eligible nearby list; rider confirms within 5 min; decline → customer re-picks |
| Money | COD + abono caps, commission 10–15% per transaction | Three **settlement modes**; rider **float** reserved at 110% of estimate; **12% of delivery fee only**; delivery fee distance-based per zone (ADR-026; pilot default ₱55 flat) |

**Decided 2026-12-01 (ADR-019):** the repo model is the Phase 1 contract; the PDF marketplace is
Phase 2 (F8.x). The PDF **brand** is adopted (ADR-020) and its **extra KYC documents** are planned
for Phase 1 (F1.7, ADR-021). No rows are OPEN.

---

## 2. Differences

### Product & naming

| # | Topic | PDF | Repo | Status |
|---|-------|-----|------|--------|
| P1 | Phase 1 product model | Merchant marketplace (F2.1–F2.5: store discovery, menus/modifiers, cart, merchant queue, promos) | Pasabuy errands; merchant directory is optional Phase 2 (F2.7) | **DECIDED — repo** (ADR-019). Marketplace → Phase 2 as F8.1–F8.6 |
| P2 | Service names | Norte **Food & Mart**, Norte **Padala** | Norte **Pabili**, Norte **Padeliver** (`ServiceVertical`; old names kept as `LegacyServiceVertical`) | **DECIDED — repo** (ADR-019) |
| P3 | Dispatch | Capability-based dispatch to the tier | Customer chooses: **Pick my rider** (list) or **Fastest rider** (offer to the closest eligible riders, first accept wins); the server filters eligibility | **DECIDED — both** (ADR-008/019, ADR-027, 2026-12-04) |
| P4 | Roles | Customer, Driver, **Merchant** profiles (F1.2) | Customer + rider in mobile; `merchant` exists in `UserRole` enum only; admin is admin-only | **DECIDED — repo** for Phase 1; merchant role arrives with F8.x |
| P5 | Terminology | "Driver" | "Rider" in UI/DB (`rider_profiles`), `UserRole.Driver` in enum | ALIGNED (repo says rider; fine) |
| P6 | Tagline | "Every ride, every errand, one local app." | Same | ALIGNED |

### Business & payments

| # | Topic | PDF | Repo | Status |
|---|-------|-----|------|--------|
| B1 | Commission basis | 10–15% per delivery or completed transaction | **12% of delivery fee only** at pilot (PHASE1_LOCKED) | **DECIDED — repo** for pilot; 10–15% is the target range across zones |
| B2 | Payment gateway | PayMongo **or** Xendit | **PayMongo** (ADR-066, 2026-12-28; replaces Xendit ADR-004/053); manual GCash proof kept (ADR-013) | **DECIDED — PayMongo** |
| B3 | Driver prepaid wallet | ₱200–₱500, auto-deduct per cash trip | Prepaid **commission credit**: GCash top-up (reference number) approved by admin, ₱200 to go online, commission held at accept and deducted at delivery (F6.3, F7.6) — **server built**, screens next; separate from float (ADR-009) | **DECIDED** (ADR-028, 2026-12-04), gap |
| B4 | COD "abono" caps per tier | Yes | Tier float caps ₱500 / ₱1,500 / ₱2,500 / ₱5,000 + 110% reserve | ALIGNED (repo is the concrete version) |
| B5 | Merchant SaaS: zero setup fee, paid home-feed placement, promos/vouchers | Phase 1 | Customer and rider **rewards and promo codes** now Phase 1 (ADR-039, F9); merchant paid placement and merchant promos stay Phase 2 (F8.5); the `stores` list (ADR-037) is the merchant seed | **DECIDED — repo**, updated 2026-12-07 |
| B6 | Settlement modes, receipt capture, receipt mismatch (F2.4–F2.6, F6.5) | Not in PDF | Core of repo | **DECIDED — repo** (needed for pasabuy) |

### Vehicle tiers & KYC

| # | Topic | PDF | Repo | Status |
|---|-------|-----|------|--------|
| K1 | Tier 1 documents | Gov ID, **Barangay Clearance**, selfie liveness, **vehicle photo inspection** | Gov ID + selfie + unit photo (every tier, 2026-12-03) | **DECIDED — PDF**: unit photo built (ADR-021 update); Barangay Clearance not built |
| K2 | Tier 2–4 documents | License, OR/CR, **NBI/Police Clearance** | License front/back, OR, CR, gov ID, selfie, unit details | **DECIDED — PDF**: add NBI/Police Clearance as F1.7 (ADR-021), not built |
| K3 | Passenger permits (MC Taxi accreditation, dual helmets, TODA/Mayor's permit, passenger insurance, LTFRB TNVS PA/CPC) | Listed per tier | Pasakay part 1: tricycle and motorcycle ride permits with expiry and ops review; TNVS cars not built. Legal gate: `LAUNCH_REQUIREMENTS.md` §7, `COMPLIANCE.md` | DECIDED — rides built in v1, switched off until permits (ADR-069). (ADR-069 proposed — needs both developers; final once accepted) |
| K4 | Selfie liveness | Automated liveness + **pre-shift** selfie before going online | In-app camera selfie, ops compares by eye; automated liveness and pre-shift recheck = Phase 2 | **DECIDED — repo** for pilot (ADR-017) |
| K5 | Tier 1 Padala limits | < 5 km, < 10 kg | No distance/weight limit per tier; cargo-size column exists, no filter | gap — add to F3.2 when Padeliver is built |
| K6 | Cargo presets | Backpack (T1–2), Backseat (T2–3), Multicab/Sedan (T3–4) | `cargo_size` in schema; matching doesn't filter it yet (F5.2 🔧) | ALIGNED, gap |
| K7 | Vehicle examples | Tier 2 adds "Pantra"; Tier 3 adds "BaoBao" | Not listed | trivial — add to PRODUCT.md tier table |

### Platform mechanics & tech

| # | Topic | PDF | Repo | Status |
|---|-------|-----|------|--------|
| T1 | Driver location | Background GPS via Android foreground service | Android: background via foreground service while online, with "Allow all the time" (ADR-056); iOS and riders without the permission: foreground only, ~60 s | **DECIDED — blueprint** on Android (2026-12-25, F5.3) |
| T2 | Matching inputs | Tier, radius, **wallet balance** | Zone, distance, KYC, toggles, tier float, settlement mode (`match_riders_nearby`); planned: credit ≥ the job's commission (ADR-028) | ALIGNED; credit check lands with F6.3 |
| T3 | Mobile libraries | NativeWind, Reanimated, Gesture Handler, FlashList, Zustand, TanStack Query, RHF, MMKV/SQLite, maps, task-manager, notifications, Sentry | Not installed yet; docs previously implied they were | **DECIDED — PDF as target**; `ARCHITECTURE.md` now marks each as installed vs target |
| T4 | Admin portal | "Admin & Merchant Portal", shadcn/ui, heatmaps | Admin only, hand-rolled UI, no heatmaps | **DECIDED — repo** for Phase 1 (merchant portal = F8.6); shadcn + heatmaps = target |
| T5 | Maps vendor | Google Maps Platform or Mapbox/OpenRouteService | OpenFreeMap built (ADR-025); **native Google map on Android, Apple Maps on iOS, OpenFreeMap WebView as the fallback (ADR-035, amended 2026-12-28)**; road distance by Google Routes at Continue (ADR-036) | **DECIDED** — Google maps (2026-12-07) |
| T6 | SMS | Semaphore / Twilio | **Semaphore** chosen 2026-12-01; Send SMS Hook built 2026-12-10 (ADR-041), off on hosted until credits (`OPEN_QUESTIONS.md` #1, F1.1) | **DECIDED**, gap |
| T7 | Sign-in | Phone OTP **& social** | Phone OTP only; social deferred. One SMS per phone, then PIN or fingerprint (ADR-042, F1.12) | **DECIDED — repo** for pilot |
| T8 | Build/CI | EAS + Sentry | GitHub Actions (typecheck + tests); no `eas.json`, no Sentry | ALIGNED, gap |
| T9 | Geography | Bogo as an example of regional hubs | Bogo zone, then 4th District via `service_zones` | ALIGNED |

### Brand

| # | Topic | PDF | Repo | Status |
|---|-------|-----|------|--------|
| D1 | Palette | Electric Blue `#3760F8`, Volt Lime `#D2FC5A`, Midnight Ink `#17161C`, Lavender Mist `#DAD9FB` | Electric Blue `#3760F8`, **Sunset Coral `#FF7A59`**, **Graphite Navy `#12141F`**, Lavender Mist `#DAD9FB` (`packages/shared/src/brand/tokens.ts`, web-admin, mobile) | **DECIDED — repo** (ADR-024 supersedes ADR-020's palette; Rendyll to confirm) |
| D2 | Service accent colors | Food = Lime, Padala = Blue, Sakay = Lavender, Barkada = Ink | Follows the ADR-024 palette; ADR-020 accents not adopted | **DECIDED — repo** (ADR-024) |
| D3 | Typography | **Figtree** everywhere (ExtraBold display, −0.03em) | Figtree in web-admin and mobile (loaded in `apps/mobile/app/_layout.tsx`) | **DECIDED — PDF** (ADR-020), applied |
| D4 | Logo | Winged-circle emblem, app icon on Midnight Ink squircle; final assets pending | Winged-F mark in one colour (Electric Blue on light, white on blue/navy); app icon = white mark on Electric Blue; blue launch splash with the outline drawn in (`packages/shared/src/brand/logo.ts`, PRODUCT.md → Logo & usage) | **DECIDED — repo** (2026-12-09, the developer's mark and colours) |

### Feature-ID map (PDF → repo)

The PDF and `FEATURES.md` share IDs but not always meanings. Repo IDs are canonical for branches and PRs.

| PDF ID | PDF meaning | Repo ID / meaning |
|--------|-------------|-------------------|
| F1.1–F1.6 | Auth, roles, tiers, KYC, liveness, tiered approval | Same IDs, same meanings (scope per K1/K2/K4/T7) |
| F2.1 | Store & eatery discovery | repo F2.1 = **create Pabili request**; discovery ≈ repo F2.7 store list (Phase 1, ADR-037; no menus) |
| F2.2 | Menu, inventory, modifiers | none (repo F2.2 = pick rider) |
| F2.3 | Persistent cart & checkout | none (repo F2.3 = rider accept/decline) |
| F2.4 | Merchant order queue & prep timer | none (repo F2.4 = settlement mode) |
| F2.5 | Promos, vouchers, featured placement | none (repo F2.5 = receipt capture) |
| — | — | repo F2.6 door settlement, F6.5 receipt mismatch (repo-only) |
| F3.1–F3.5 | Padala: pin, cargo, fare, POD, multi-stop | Same IDs as Padeliver; repo F3.4 adds seller-paid proof |
| F4.1–F4.5 | Sakay/Barkada | Same |
| F5.1–F5.5 | Toggles, PostGIS match, GPS, offline, chat | Same (scope per T1/T2) |
| F6.1–F6.4 | COD caps, GCash/Maya, prepaid wallet, earnings | Same IDs (F6.1 = float in repo) |
| F7.1–F7.4 | Share link, SOS, ratings, admin | Same; PDF F7.4 also merchant mgmt + heatmaps |

Marketplace features from the PDF now live as **F8.1–F8.6** (Phase 2) so repo F2.x IDs keep
their meaning. PDF extra KYC documents are **F1.7**.

### Roadmap

| PDF sprint | Repo sprint |
|-----------|-------------|
| S1 Foundation & auth (OTP, roles, KYC) | S1 same — ~90% |
| S2 Dispatch, toggles, background GPS, **Padala E2E + POD** | S2 = **Pabili** core loop — ~75% |
| S3 **Food & Mart** feeds, cart, merchant dashboard, wallet, GCash | S3 = **Padeliver** + prefund + ledger |
| S4 Safety, offline test, EAS launch | S4 same |

Status: **DECIDED — repo** order (ADR-019); Pabili is ~75% built.

---

## 3. Decision log

| Date | Rows | Decision | By |
|------|------|----------|----|
| 2026-12-01 | B1, B2, B6, K4, T1, T7 | Keep repo's locked pilot values (already in PHASE1_LOCKED + ADRs) | Recorded from existing ADRs |
| 2026-12-01 | T3 | PDF stack = target; ARCHITECTURE.md marks installed vs target | Claude, factual |
| 2026-12-01 | P1–P4, B5, T4, roadmap | Pasabuy + customer-picked riders stay Phase 1; marketplace → F8.x Phase 2 (ADR-019) | Developer |
| 2026-12-01 | P2 | Keep Norte Pabili / Norte Padeliver (ADR-019) | Developer |
| 2026-12-01 | D1–D3 | Adopt blueprint palette, service accents, Figtree (ADR-020); applied to tokens, web-admin, mobile button, icon bg | Developer |
| 2026-12-01 | K1, K2 | Barangay Clearance + vehicle photos (T1), NBI/Police Clearance (T2–4) planned as F1.7 (ADR-021) | Developer |
| 2026-12-03 | T5, B1 | OpenFreeMap maps, distance estimated in the database (ADR-025; Google dropped: billing prepayment); delivery fee distance-based and configured per zone (ADR-026) | Developer |
| 2026-12-03 | K1, K2 | Unit photo for every tier on the Unit step; make/model/color no longer typed (ADR-021 update) | Developer |
| 2026-12-07 | T5, B5 | Google maps in the app (ADR-035) and Google road distance (ADR-036); rewards and promo codes in Phase 1 (ADR-039); store list as the merchant seed (ADR-037); merchants still later | Developer |
| 2026-12-30 | K3 | Pasakay (tricycle + motorcycle rides) built in v1, switched off per zone until permits; ADR-069 proposed, needs both developers | Developer |
