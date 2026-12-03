# Phase 1 (Bogo) — locked parameters

**Status:** Locked for implementation. Change only via PR that updates this file, `docs/DECISIONS.md`, and `packages/shared/src/config/pilot-bogo.ts` (+ tests).

## Geography & scope

| Item | Value |
|------|--------|
| Service zone | **Bogo City** only (`bogo-city`) |
| Cross-municipality | **Off** until Phase 1 metrics met (`docs/PILOT.md`) |
| Phase 1 services | **Pabili** + **Padeliver** only |

## Rider float & settlement

| Item | Value |
|------|--------|
| Tier 1 cap | ₱500 |
| Tier 2 cap | ₱1,500 |
| Tier 3 cap | ₱2,500 |
| Tier 4 cap | ₱5,000 |
| Float reserve on accept | **110%** of estimated goods |
| Delivery fee | **Distance-based, set per zone by ops** in web-admin (ADR-026): flat, per-km or distance bands; distance basis store → drop-off or rider → store → drop-off. Fixed by a server quote before the customer commits. **Default for every zone: flat ₱55, store → drop-off** until ops changes it |
| Maps | **OpenFreeMap** tiles in MapLibre GL JS (web view in the app), no key or account; distance = straight line × zone road factor, computed in the database (ADR-025). Road routing (OSRM or Google) is a later upgrade |
| Commission | **12%** of **delivery fee only** |
| Min commission wallet balance | ₱200 |

## Customer ↔ rider flow

| Item | Value |
|------|--------|
| Rider matching | Customer **picks** rider from eligible list |
| Rider decline / timeout | Customer **re-picks** (no auto-assign) — `riderConfirmTimeoutSeconds`: **300** (5 min) |
| Settlement modes | `rider_fronts_cod` \| `customer_prefund_rider` \| `customer_paid_seller` |

## Auth & trust (Phase 1)

| Item | Value |
|------|--------|
| Sign-in | **Phone OTP only** (social deferred) |
| Rider verification (F1.4/F1.5) | **Every KYC image** (ID, license front/back, OR/CR, selfie) is captured in-app with the camera — gallery uploads are blocked. Ops compares the selfie to the license front; vendor liveness / face-match → Phase 2 |
| Rider KYC documents (F1.4) | Gov ID, license **front + back**, vehicle **OR + CR**, selfie. Tiers 2–4 also type plate, OR/CR numbers, make/model/color and license number + expiry; tier 1 (bicycle/e-bike) needs ID + selfie only. **Planned (F1.7, ADR-021):** + Barangay Clearance and vehicle photos for tier 1, + NBI/Police Clearance for tiers 2–4 |
| One account per rider (F1.8) | One phone, one government ID number, one license number, one plate. Blocked by the database at submit (ADR-022) |
| Minimum rider age | **18** (`PHASE1_BOGO.riderMinAgeYears`) |
| KYC retention | Images kept **12 months after deactivation** (`PHASE1_BOGO.kycRetentionMonthsAfterDeactivation`) |
| Rider location (F6.1) | GPS **only while online**; ~60s foreground refresh + manual refresh; not shared when offline |
| UI language | **English**; strings externalized for future Cebuano/Bisaya |

## Prefund rollout

| Sprint | Behavior |
|--------|----------|
| Sprint 2–early Bogo | Manual **GCash payment screenshot** + admin approval for `customer_prefund_rider` |
| Sprint 3+ | **Xendit** automated prefund (ADR-004); manual path retained as fallback |

## Support (pilot)

| Channel | Use |
|---------|-----|
| In-app chat (F5.5) | Trip issues |
| Facebook Page | Overflow / non-app users (URL in app settings) |

## Still not locked (see `OPEN_QUESTIONS.md`)

SMS provider (Semaphore chosen, not wired), Supabase region, GitHub CODEOWNERS handles.