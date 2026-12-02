# Norte — product overview

*Every ride, every errand, one local app.*

## Summary

Norte is a **provincial pasabuy and delivery** platform. Customers describe what they need; **choose a nearby rider**; the rider **confirms**, then **buys and/or picks up** items and delivers. Vehicle **tiers** (bicycle → sedan) control capacity and trust—not a traditional mall-style merchant marketplace at launch.

**Target launch:** Bogo City, Cebu → **4th District, North Cebu** via `service_zones`.

**Phase 1:** Norte **Pabili** + Norte **Padeliver** + rider onboarding + payments/float rules.  
**Phase 2:** Norte **Sakay** & **Barkada** (transport compliance required).

## Core customer journey

1. **Create request** — text, photos, category (food, grocery, pharmacy, other), estimated budget, pickup hint, drop-off + landmarks.
2. **Pick a rider** — see online riders (tier, rating, available float for your estimate).
3. **Rider confirms** — accept or decline; job starts only after confirm.
4. **Fulfillment** — Pabili: rider purchases (receipt); Padeliver: pickup only.
5. **Settle** — per mode in [`PAYMENTS.md`](./PAYMENTS.md) (COD with rider float, prefund, or delivery-only).

## Service verticals

| Vertical | Name | What happens |
|----------|------|----------------|
| **Pabili** | Norte Pabili | Rider **buys** for customer (food, groceries, pharmacy, palengke, etc.) |
| **Padeliver** | Norte Padeliver | Customer **already paid** seller; rider pickup → deliver (**delivery fee only**) |
| **Sakay** | Norte Sakay | Phase 2 — 1-pax motorcycle |
| **Barkada** | Norte Barkada | Phase 2 — group / 4-seater |

Optional later: **merchant directory** (suggested stores, no required menu integration).

## Payments snapshot

Three **settlement modes** (detail in `PAYMENTS.md`):

| Mode | Plain language |
|------|----------------|
| **Rider fronts (COD)** | Small Pabili: rider pays store, customer reimburses goods + ₱55 flat delivery (+ tip) at door |
| **Payment-first** | Large/custom: prefund rider (GCash/Xendit) or pay store before rider buys |
| **Delivery only** | Padeliver: customer pays **delivery fee** on arrival |

**Rider cash on hand:** Each rider declares float; tier **caps** limit exposure; jobs **reserve** float until done.

## Vehicle tiers

| Tier | Vehicles | Typical jobs |
|------|----------|----------------|
| **1 — Micro** | Bicycle, e-bike, e-trike | Small Pabili, light Padeliver |
| **2 — Moto** | Scooter, underbone, 100cc+ | Pabili, Padeliver, later Sakay |
| **3 — Local utility** | Tricycle, multicab | Bulky Pabili/Padeliver |
| **4 — 4-wheel** | Sedan, MPV | Large Pabili/Padeliver, later Barkada |

**Zero-rejection onboarding:** Approved for **Pabili & Padeliver** without passenger franchises; Sakay/Barkada unlock when permits uploaded (F1.6).

## Platform mechanics

- **Customer-picked rider** (not dispatch-only); system still filters by distance, tier, cargo size, float.
- Driver **multi-service toggles** (Pabili / Padeliver / later ride).
- **Float + settlement mode** enforced server-side before accept.
- Safety: pre-shift selfie, live share link, SOS, ratings (`COMPLIANCE.md`).

## Business model

- **12%** commission on the **delivery fee** at pilot (10–15% target when zones vary).
- Driver **commission wallet** for platform deductions—separate from pasabuy cash float.
- Optional later: featured store pins in discovery.

## Brand

### Core palette

| Role | Name | Hex |
|------|------|-----|
| Signature 1 | Electric Blue | `#3760F8` |
| Signature 2 | Sunset Coral | `#FF7A59` |
| Dark surface | Graphite Navy | `#12141F` |
| Light surface | Lavender Mist | `#DAD9FB` |

Primary actions are Sunset Coral with **Graphite Navy text** (white on coral fails WCAG AA contrast). Mobile screens use Graphite Navy surfaces; neutrals on them come from `graphiteColors` in the tokens file. Web admin keeps the palette as CSS variables in `apps/web-admin/src/app/globals.css`, exposed to Tailwind as `brand-blue`, `brand-coral`, `brand-graphite`, `brand-lavender` and `surface-*`.

### Service accents

| Service | Hex |
|---------|-----|
| Pabili | `#EF4444` |
| Padeliver | `#F59E0B` |
| Sakay | `#10B981` |
| Barkada | `#2563EB` |

Typography: **Figtree** (400–800) is the brand typeface (chosen 2026-12-02). The mobile app loads it in `apps/mobile/app/_layout.tsx` and sets it only through `font` in `apps/mobile/src/components/kit/theme.ts` — one family per weight, never `fontWeight`. Web admin still uses Plus Jakarta Sans (display) / Inter (UI) until it is revised. Tokens: `packages/shared/src/brand/tokens.ts`.