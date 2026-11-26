# Sugo — product overview

*Every ride, every errand, one local app.*

## Summary

Sugo unifies on-demand commerce, logistics, and passenger transport for **provincial cities and regional hubs**. A **capability-based** model lets bicycles through 4-seater cars onboard with tiered verification and accept jobs matching legal and physical capacity.

**Target launch:** Bogo City, Cebu → expand across **4th District, North Cebu** via configurable service zones.

## Service verticals

| Vertical | Category | Description |
|----------|----------|-------------|
| **Sugo Food & Mart** | Food & groceries | Meals, carinderia, groceries, pharmacy, palengke |
| **Sugo Padala** | Logistics | Parcels, documents, bulky delivery with size matching |
| **Sugo Sakay** | Transport (Phase 2) | Single-passenger motorcycle rides |
| **Sugo Barkada** | Transport (Phase 2) | Group / 4-seater rides |

## Vehicle tiers

| Tier | Vehicles | Unlocked services (when verified) |
|------|----------|-----------------------------------|
| **1 — Micro** | Bicycle, e-bike, e-trike | Food & Mart, light Padala (&lt;5 km, &lt;10 kg) |
| **2 — Moto** | Scooter, underbone, 100cc+ | Food, Padala, Sakay (with MC taxi accreditation) |
| **3 — Local utility** | Tricycle, multicab | Bulky Padala, short Barkada |
| **4 — 4-wheel** | Hatchback, sedan, MPV | Bulk Padala, Barkada (TNVS where required) |

**Zero-rejection onboarding:** Tier 2–4 without passenger franchises are approved immediately for **Food & Padala**; passenger services unlock when permits are uploaded.

## Platform mechanics

- Capability-based dispatch (cargo preset / pax count → tier filter)
- Driver multi-service toggles per shift
- Hyperlocal wallet, COD with tier-based abono caps, Xendit for cashless (see `DECISIONS.md`)
- Safety: pre-shift selfie, live GPS share, SOS, mutual ratings

## Business model

- 10–15% commission per completed transaction
- Optional merchant promos / featured placement
- Driver prepaid commission wallet (e.g. ₱200–₱500)

## Brand (implementation)

### Core palette

| Role | Hex |
|------|-----|
| Royal Cobalt | `#1D4ED8` |
| Tropical Teal | `#14B8A6` |
| Fresh Mint | `#5EEAD4` |
| Deep Midnight Navy | `#0F172A` |
| Deep Charcoal | `#18181B` |

### Service accents

| Service | Hex |
|---------|-----|
| Food & Mart | `#EF4444` |
| Padala | `#F59E0B` |
| Sakay | `#10B981` |
| Barkada | `#2563EB` |

Typography: **Plus Jakarta Sans** or **Outfit** (display); **Inter** or Plus Jakarta Sans (UI).

Canonical tokens live in `packages/shared/src/brand/tokens.ts`.