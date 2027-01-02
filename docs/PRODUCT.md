# Norte — product overview

*Every ride, every errand, one local app.*

> The concept PDF called the delivery verticals "Food & Mart" and "Padala" and described a merchant marketplace.
> Phase 1 keeps **Pabili / Padeliver** and the pasabuy model (ADR-019). See `BLUEPRINT_ALIGNMENT.md`.

## Summary

Norte is a **provincial pasabuy and delivery** platform. Customers describe what they need; **choose a nearby rider**; the rider **confirms**, then **buys and/or picks up** items and delivers. Vehicle **tiers** (bicycle → sedan) control capacity and trust—not a traditional mall-style merchant marketplace at launch.

## Why Norte (selling point)

- **You choose your rider — or speed.** Pick a rider you know and trust (your *suki*: name, tier, rating, their fee), or tap **Fastest rider** and the closest eligible riders get the job at once (ADR-027). Big apps only dispatch.
- **Local riders, local places.** Bogo riders onboarded directly (bicycle to sedan); landmark-first addresses (ADR-023).
- **A fee you see before you order.** Distance-based, quoted by the server and locked; it never changes after you order (ADR-026).
- **Riders protected too.** Cash fronted for Pabili is capped by tier and reserved per job; commission comes from prepaid credit, so riders are never chased for it (ADR-028).
- **Built to grow.** Dispatch, credit, quotes and proofs are shared by every service, so rides (Sakay/Barkada) and later modules plug in (`MODULES.md`).

**Target launch:** Bogo City, Cebu → **4th District, North Cebu** via `service_zones`.

**Phase 1:** Norte **Pabili** + Norte **Padeliver** + rider onboarding + payments/float rules.  
**Phase 2:** Norte **Sakay** & **Barkada** (transport compliance required).

## Core customer journey

1. **Create request** — text, photos, category (food, grocery, pharmacy, other), estimated budget, pickup hint, drop-off + landmarks.
2. **Get a rider** — **Pick my rider** from online riders who can take it (tier, rating, each rider's fee), or **Fastest rider** (first eligible rider to accept). Fee is quoted and locked before ordering.
3. **Rider confirms** — accept or decline; job starts only after confirm.
4. **Fulfillment** — Pabili: rider purchases (receipt photo + actual total); Padeliver: pickup only. Live status and push alerts (ADR-032); drop-off photo as proof (ADR-031).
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
| **Rider fronts (COD)** | Small Pabili: rider pays store, customer reimburses goods + the quoted delivery fee (distance-based per zone, ADR-026; pilot default ₱55 flat) + Pabili service fee if the zone sets one (ADR-029) (+ tip) at door |
| **Payment-first** | Large/custom: prefund rider (GCash/PayMongo) or pay store before rider buys |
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

- **Customer chooses** Pick my rider or Fastest rider (ADR-027); the server filters by zone, distance, KYC, service toggle, tier, float and commission credit. Cargo-size filtering is planned (F3.2), not built.
- Driver **multi-service toggles** (Pabili / Padeliver / later ride).
- **Float + settlement mode** enforced server-side before accept.
- Safety: pre-shift selfie, live share link, SOS, ratings (`COMPLIANCE.md`).

## Business model

- **12%** commission on the **delivery fee** at pilot (10–15% target when zones vary).
- Rider **prepaid commission credit** (GCash top-up, admin-approved; ₱200 to go online; held per job, deducted on delivery — ADR-028), separate from pasabuy cash float.
- Pabili **service fee** by item budget (per zone, default ₱0) goes to the rider (ADR-029).
- Optional later: featured store pins in discovery.

## Brand

Palette: ADR-024 (keeps the Sunset Coral palette over the blueprint's Volt Lime / Midnight Ink in ADR-020;
Figtree from ADR-020 stays). Palette: `packages/shared/src/brand/tokens.ts`.

**Design tokens** (`packages/shared/src/brand/design-tokens.ts`) are the one UI language for every portal:
colour by role (`uiColor`, AA-checked in tests), status tones (`uiTone`, `status-tones.ts`), spacing, radii,
the Figtree ramp, motion (`uiMotion`: durations, easings, springs, stagger) and the soft-3D look — bevelled
depth (`uiDepth`) and top-lit sheens (`uiSheen`). Mobile reads them in `apps/mobile/src/components/kit/theme.ts`
(all but depth and sheens); web-admin turns them into Tailwind utilities in
`apps/web-admin/tailwind.config.ts` (`text-ink-muted`, `bg-surface-card`, `shadow-rim`, `border-field`,
`duration-fast`, `animate-rise-in`, …) with admin twins of the kit in `src/components/ui/` (Button, Badge, Notice,
EmptyState, ReasonField, SearchForm, TableFrame). **The admin is flat (ADR-061):** no `uiDepth` or `uiSheen`, one
hairline edge; **the mobile app is flat too (ADR-065)**: white surfaces use the kit's `edge`, sign-in included. Don't hard-code a hex, shadow, duration or easing in an app — add a token.

Motion: feedback ≤ 100 ms, transitions ≤ 320 ms, entrances ≤ 360 ms, travel ≤ 10 px; everything respects the OS
reduced-motion setting. In the app, a status or number that changes in place uses the kit's `Crossfade`; `StepProgress live`
marks the current step of something under way. A highlight slides to the new choice (`useGlide`), anything that opens over the page
fades its dim in place and leaves the way it came (`SheetFrame`, `usePresence`), lists come in staggered (`FadeIn`), photos use
`FadeImage`. Confetti is only for a delivery and the welcome gift.

### Core palette

| Role | Name | Hex | Use |
|------|------|-----|-----|
| Signature 1 | Electric Blue | `#3760F8` | Headers, hero surfaces, tracking bars; in the app, selection and information (chosen chips, options, radios, checkboxes, date lists, info icons) and the rider registration header |
| Signature 2 | Sunset Coral | `#FF7A59` | Primary buttons, accents, active states — **always with Graphite Navy text** (white on coral fails WCAG AA). Rider screens have at most one coral button, the screen's main action; other buttons there are graphite or outline |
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

The mark is the **winged-F emblem**: three stacked layers (top wing, middle wing, base drop) whose thin swooshes
are gaps, always drawn in **one colour** (ADR-024 palette):

| Variant | Fill | Use on |
|---------|------|--------|
| `color` | Electric Blue `#3760F8` | White / light surfaces (admin sidebar, admin login form) |
| `onBlue` | White | Electric Blue surfaces (mobile sign-in hero, launch splash and loading screen, app icon) |
| `onDark` | White | Graphite Navy surfaces (admin login brand panel) |
| `mono` | `currentColor` | Receipts, uniforms, box stencils — inherits the text colour |

Lockup: mark, then the "norte" wordmark with the Sunset Coral dot; the mark is ~1.3× the wordmark's cap height and
sits on its baseline. Next to the wordmark the mark is decorative (screen readers hear "norte" once); alone it is
labelled "Norte".

**App icon:** white mark centred on Electric Blue, no wordmark (Android adaptive icon background `#3760F8`; admin
favicon `apps/web-admin/src/app/icon.svg` is the same on a rounded square).

Source of truth: path data and variants in `packages/shared/src/brand/logo.ts` (`logoMark`, `logoVariants`,
`logoSvg`); static SVGs in `packages/shared/src/brand/assets/`. Apps render the paths — mobile
`apps/mobile/src/components/kit/logo.tsx` (`<LogoMark>`, react-native-svg), admin
`apps/web-admin/src/components/ui/logo-mark.tsx` and `wordmark.tsx` — never a copied bitmap.

**Launch splash** ("B spring, gentle"; spec `docs/superpowers/specs/2026-12-09-splash-screen-design.md`): the native
splash is plain Electric Blue (`expo-splash-screen`, no image). The app then draws the white mark's outline piece by
piece on springs and fills each piece in place (no per-piece pop, so nothing snaps once the outlines meet). The emblem
stands alone, 150 pt wide and optically centred, with no wordmark or tagline
(revised 2026-12-09). Each outline draws both ways from the far side and closes in the corner where the three pieces
meet (`logoMark.corner`), ~0.9 s per piece, 0.2 s apart, then fills. Each outline is clipped to its own piece, so
the lines never overlap and trace exactly the final silhouette. The finished emblem keeps drifting toward the
viewer, then hands off to the first screen, which has already loaded underneath (`SplashOverlay` in the root layout).
Into sign-in, the emblem flies and shrinks into the header logo (0.62 s), the blue drops away unseen (the hero is the same
blue), the form sheet slides up from the bottom edge and "norte" slides out beside the logo: no fade. Into any other screen,
the emblem zooms through as the splash fades (0.45 s). The splash itself lasts 2 s.
It plays **once per cold start** and holds its last frame until sign-in is ready (a coral spinner joins after 2.5 s);
later waits (e.g. the rider gate) show the still frame (`LaunchLoading`). Reduce motion → the still frame at once.
Spring values: `uiMotion.splash` (`packages/shared/src/brand/design-tokens.ts`); timing:
`apps/mobile/src/lib/splash-timeline.ts`; components: `apps/mobile/src/components/splash/`.

**Admin splash:** the same blue screen and drawn emblem, shown after sign-in until the first admin page has loaded
(`apps/web-admin/src/components/splash/`). Not shown on reload.
