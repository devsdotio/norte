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
| Pilot delivery fee (city proper) | **₱55** flat |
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
| Pre-shift check | Selfie **photo** + admin spot-check (vendor liveness → Phase 2) |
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

SMS provider (Semaphore vs Twilio), maps vendor, Supabase region, GitHub CODEOWNERS handles.