# Norte — product overview

*Every ride, every errand, one local app.*

> The concept PDF called the delivery verticals "Food & Mart" and "Padala" and described a merchant marketplace.
> Phase 1 keeps **Pabili / Padeliver** and the pasabuy model (ADR-019). See `BLUEPRINT_ALIGNMENT.md`.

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
| **Rider fronts (COD)** | Small Pabili: rider pays store, customer reimburses goods + the quoted delivery fee (distance-based per zone, ADR-026; pilot default ₱55 flat) (+ tip) at door |
| **Payment-first** | Large/custom: prefund rider (GCash/Xendit) or pay store before rider buys |
| **Delivery only** | Padeliver: customer pays **delivery fee** on arrival |

**Rider cash on hand:** Each rider declares float; tier **caps** limit exposure; jobs **reserve** float until done.

## Vehicle tiers

| Tier | Vehicles | Typical jobs |
|------|----------|----------------|
| **1 — Micro** | Bicycle, e-bike, e-trike | Small Pabili, light Padeliver |
| **2 — Moto** | Scooter, underbone, pantra (100cc+) | Pabili, Padeliver, later Sakay |
| **3 — Local utility** | Tricycle, BaoBao, multicab | Bulky Pabili/Padeliver |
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

Palette: ADR-024 (keeps the Sunset Coral palette over the blueprint's Volt Lime / Midnight Ink in ADR-020;
Figtree from ADR-020 stays). Palette: `packages/shared/src/brand/tokens.ts`.

**Design tokens** (`packages/shared/src/brand/design-tokens.ts`) are the one UI language for every portal:
colour by role (`uiColor`, AA-checked in tests), status tones (`uiTone`, `status-tones.ts`), spacing, radii,
the Figtree ramp, motion (`uiMotion`: durations, easings, springs, stagger) and the soft-3D look — bevelled
depth (`uiDepth`) and top-lit sheens (`uiSheen`). Mobile reads them in `apps/mobile/src/components/kit/theme.ts`
(Android drops blurred layers for frame rate); web-admin turns them into Tailwind utilities in
`apps/web-admin/tailwind.config.ts` (`text-ink-muted`, `bg-surface-card`, `shadow-card`, `bg-sheen-light`,
`duration-fast`, `animate-rise-in`, …) with admin twins of the kit in `src/components/ui/` (Button, Badge, Notice,
EmptyState, ReasonField, TableFrame). Don't hard-code a hex, shadow, duration or easing in an app — add a token.

Motion: feedback ≤ 100 ms, transitions ≤ 320 ms, entrances ≤ 360 ms, travel ≤ 10 px; everything respects the OS
reduced-motion setting.

### Core palette

| Role | Name | Hex | Use |
|------|------|-----|-----|
| Signature 1 | Electric Blue | `#3760F8` | Headers, hero surfaces, tracking bars; in the app, selection and information (chosen chips, options, radios, checkboxes, date lists, info icons) and the rider registration header |
| Signature 2 | Sunset Coral | `#FF7A59` | Primary buttons, accents, active states — **always with Graphite Navy text** (white on coral fails WCAG AA) |
| Dark surface | Graphite Navy | `#12141F` | Text, mobile dark surfaces, header blocks; neutrals on it are `graphiteColors` |
| Light surface | Lavender Mist | `#DAD9FB` | Backgrounds, cards, dividers; in the app, the surface behind a selected option or a notice |

Functional colors (errors, warnings, success) are separate from the brand: `uiColor.danger/warning/success` (+ `*Soft`) / Tailwind `danger`, `warning`, `success`; `feedbackColors` for charts.

### Service accents

| Service | Hex |
|---------|-----|
| Pabili | `#EF4444` |
| Padeliver | `#F59E0B` |
| Sakay | `#10B981` |
| Barkada | `#2563EB` |

### Typography

**Figtree** everywhere — ExtraBold (800) for wordmark/display at −0.03em tracking; Regular/Medium/SemiBold for UI.
Web-admin loads it via `next/font`. Mobile loads it with `expo-font` in `apps/mobile/app/_layout.tsx` and sets it only
through `font` in `apps/mobile/src/components/kit/theme.ts` — one family per weight, never `fontWeight`.

### Logo & usage

Winged-circle emblem (three stacked layers: Volt Lime + Lavender Mist wing sweeps over an Electric Blue base).
App icon: full-color emblem centered on a Midnight Ink squircle, no wordmark. 1-color black/white versions for
receipts, uniforms, box stencils. **Final assets pending** — placeholder Expo icons in `apps/mobile/assets`.
