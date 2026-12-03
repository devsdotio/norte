# Plan: auth revision + customer location at sign-up

**Status:** In progress — decisions recorded in ADR-023. Not canonical; `docs/` files win.
**Progress (2026-12-02):** T0–T3 and T5–T9 written; T4 done except the typeface. T10: typecheck + shared tests
green, customer flow checked in Expo web (prototype mode). Not yet run: migration on a local DB, real
device, TalkBack, rider flavor screens, lint (no ESLint config in `apps/mobile`).
**Features:** F1.1 (phone OTP), F1.2 (profile), groundwork for F3.1 (drop-off).
**Scope of this round:** `apps/mobile` auth flow (customer + rider flavors), plus a new
customer-only "Set your location" step. Other screens are audited later.

---

## 1. Audit — what is there today

Flow: `app/index.tsx` → `(auth)/phone` → `(auth)/verify` → customer tabs (or rider gate).
Both auth screens use `AuthShell` (blue hero over a graphite sheet) and the dark controls in
`src/components/ui.tsx`. Everything after sign-in uses the light kit in `src/components/kit`.

### Gaps against the request

| # | Finding | Where |
|---|---------|-------|
| G1 | **No location step exists.** Verify sends customers straight to the tabs. | `verify.tsx:47` |
| G2 | **Nowhere to store it.** `profiles` has no location; errands only take a typed `dropoff_landmark`. | `20251127140001_*.sql`, `errands_core.sql:40` |
| G3 | Home header hard-codes "Delivering to Bogo City". | `(customer)/(tabs)/index.tsx` |
| G4 | Rider matching reads live GPS each time; the request form re-asks for a drop-off landmark every errand. | `request.tsx` (`loadRiders`, `onCreate`) |
| G5 | No sign-in vs sign-up distinction — OTP does both, so "new customer" must be detected from data (no saved location ⇒ onboarding). | `auth-context.tsx` |

### Bugs and quality issues on the current auth screens

| # | Finding | Severity | Where |
|---|---------|----------|-------|
| A1 | Verify shows raw Supabase errors ("Token has expired or is invalid"). Needs friendly mapping like `friendlyPhoneAuthError`. | High | `auth-context.tsx` verify |
| A2 | Dev setup text (env var names, Supabase dashboard steps) can reach end users. Gate behind `__DEV__`; users get "Sign-in is unavailable right now. Try again later." | High | `phone.tsx`, `phone.ts` |
| A3 | Location permission string talks only about riders going online — wrong for customers once they share location. Needs a flavor-aware string. | High (store review) | `app.config.ts:44` |
| A4 | Step tracker is hard-wired to 2 steps (`step: 0 \| 1`); it can't show a 3rd "Location" step. | Med | `auth-shell.tsx` |
| A5 | Sheet has a drag handle but can't be dragged — fake affordance. | Low | `auth-shell.tsx` `handle` |
| A6 | Template tells: all-caps tag pill with a middle-dot string ("PABILI · PADELIVER"), italic headline, "01  Phone" numerals duplicating the bars, 12 px footnote. | Low (design) | `auth-shell.tsx` |
| A7 | Two component sets for the same roles (dark `Field`/`Button` vs kit `TextField`/`KitButton`) — the new step must pick one, not add a third. | Med | `ui.tsx`, `kit/` |
| A8 | System font only; no typeface carries the brand. | Design | app-wide |

---

## 2. Design direction

Subject: a local errand app for Bogo City. Riders on tricycles and motorbikes, addresses given
as **barangay + landmark** ("blue gate beside the sari-sari store, Brgy. Cogon"), not street numbers.
Audience: first-time customers on mid-range Android phones, often on mobile data.
Primary job of auth: get a number verified and a findable drop-off saved in under a minute.

**Color** — keep the locked brand tokens (`packages/shared/src/brand/tokens.ts`); no new hues.
| Role | Token | Hex |
|------|-------|-----|
| Hero field | electricBlue | `#3760F8` |
| Sheet / dark surface | graphiteNavy | `#12141F` |
| Action + focus | sunsetCoral (graphite text on it) | `#FF7A59` |
| Raised input | graphite raised | `#1C1F2E` |
| Supporting tint | lavenderMist | `#DAD9FB` |

**Type** — one family, used two ways: **Archivo** (variable width), loaded with `expo-font`.
- Hero headline: Archivo Expanded ExtraBold, ~40/42, tight tracking — the wide, heavy lettering
  painted on tricycle sidecars. This is the one bold move.
- Everything else: Archivo normal width; titles 28/34 bold, body 16/22, captions 14/20 (raise the 12 px footnote).
- Drop the italic headline and the uppercase tag.

**Layout** — keep the blue hero / graphite sheet; it already works. Changes:
```
┌─────────────────────────┐
│ norte                   │  wordmark only (no dot)
│                         │
│ Every errand            │  Archivo Expanded, left-aligned
│ in Bogo.                │
│ Pabili and Padeliver    │  plain caption, sentence case
╞═════════════════════════╡  sheet (no fake handle)
│ ▬▬▬▬  ▬▬▬▬  ▬▬▬▬        │  Phone / Code / Location (customer: 3, rider: 2)
│ Phone   Code  Location  │
│ Sign in                 │
│ [+63 | 9xx xxx xxxx   ] │
│ [ Send code           ] │
└─────────────────────────┘
```
Location step (customer only, same shell, step 3):
```
│ Where should riders     │
│ bring your orders?      │
│ [◎ Use my current location]   → GPS → checks it's inside Bogo City
│  ✓ Located in Brgy. ___       (or picker if GPS denied/fails)
│ Barangay   [ Cogon      ▾]
│ Landmark   [ Blue gate beside… ]   required, 5+ chars
│ Label      (Home) (Work) (Other)  chips
│ ┌ Your rider will see ──────────┐ preview card — the
│ │ Blue gate beside the sari-sari│ landmark as the rider
│ │ Brgy. Cogon, Bogo City        │ reads it on the job card
│ └───────────────────────────────┘
│ [ Save and continue ]
│  Skip for now  (enter it on your first order)
```
Alignment: everything left-aligned, including the footnote (centered today).

**Principles**
1. Addresses are landmarks. The form asks the way locals give directions; no street/zip fields.
2. Show what the rider sees. The preview card is the reason to write a good landmark.
3. One loud thing — the expanded headline. Everything else quiet.
4. Never trap a new user: GPS denied, outside the zone, or offline all have a way forward.

Review against the brief: the first draft kept the uppercase pill and added a map hero. Both
read as defaults (template label; a map needs a maps SDK + API key that F3.1 hasn't chosen yet,
ADR-003). Replaced with the landmark preview card, which is specific to how Bogo addresses work.

---

## 3. Data + rules (needs doc updates first — `DATABASE.md`, `FEATURES.md`, `DECISIONS.md`)

- New table **`customer_addresses`**: `id, user_id → profiles, label ('home'|'work'|'other'),
  barangay text, landmark text, location geography(Point,4326) null, zone_id → service_zones,
  is_default bool, created_at, updated_at`. Partial unique index: one default per user. RLS:
  owner select/insert/update/delete. A separate table (not profile columns) because F3.1
  drop-offs need more than one place later.
- RPC **`save_customer_address(...)`** (SECURITY DEFINER, per ADR-016 spirit): when a point is
  given, resolves `zone_id` with `ST_Covers(service_zones.boundary, point)` on enabled zones and
  rejects points outside every zone; sets default atomically.
- Barangay list for Bogo City in `packages/shared/src/config/pilot-bogo.ts`
  (source: PSA PSGC — verify the list, don't type it from memory) + Vitest test.
- Domain helper + test in `@norte/shared`: landmark validation (trim, 5–200 chars).
- Prototype backend: in-memory address store so the step works with no backend.

Open product question: outside the zone → block with "Norte serves Bogo City for now"
and allow browsing only, or allow saving anyway? Proposed: allow saving the landmark without a
point, mark it out-of-zone, and show the notice on Home.

---

## 4. Tasks (one checkable page or unit each)

| # | Task | Files | Done when |
|---|------|-------|-----------|
| T0 | Doc updates: ADR for `customer_addresses`, `DATABASE.md`, F1.2/F3.1 notes in `FEATURES.md`/`PHASE1_STATUS.md` | `docs/` | Reviewed and merged before code |
| T1 | Migration + RLS + `save_customer_address` RPC | `supabase/migrations/` | `db reset` passes; RLS tested for other users |
| T2 | Shared: barangay list, landmark validator, tests | `packages/shared` | `pnpm test` green |
| T3 | Client lib: `customer-address.ts` (+ prototype mock); flavor-aware permission string | `src/lib`, `src/prototype`, `app.config.ts` | typecheck green |
| T4 | `AuthShell` revision: N-step tracker, Archivo, remove handle/pill/italic/numerals, 14 px footnote | `auth-shell.tsx`, font load in `app/_layout.tsx` | phone + verify unchanged in behavior |
| T5 | Phone screen: dev-only config text, copy pass | `(auth)/phone.tsx`, `phone.ts` | prod build shows no env names |
| T6 | Verify screen: friendly errors, route new customers to location | `(auth)/verify.tsx`, `auth-context.tsx` | wrong/expired code shows plain text |
| T7 | **New** `(auth)/location.tsx` (customer only) — GPS, barangay picker, landmark, label chips, preview card, skip | new screen, dark `ui.tsx` controls + a `Select`/chip on graphite | all four exits work (GPS ok / denied / out of zone / skip) |
| T8 | Entry gate: signed-in customer without default address → location step (once; skip is remembered) | `app/index.tsx` | relaunch after skip goes to tabs |
| T9 | Home header shows saved place ("Brgy. Cogon" / landmark); request form prefills drop-off and uses saved point if GPS fails | `(tabs)/index.tsx`, `request.tsx` | no re-typing on second errand |
| T10 | Verify: typecheck, tests, screenshots of each auth state at 360 and 412 px wide (Expo web), TalkBack labels, reduced motion | — | screenshots reviewed |

Order: T0 → T1/T2 (parallel) → T3 → T4 → T5/T6 → T7 → T8 → T9 → T10.
T4–T7 can run against prototype mode before T1 lands.

## 5. Decisions
1. Location input: **GPS + barangay + landmark** — chosen 2026-12-02.
2. Skip: allowed; the request form still asks for a drop-off. Skip is remembered per device.
3. Outside Bogo City: GPS outside every zone is treated as "not at home right now" — the pin is
   dropped and barangay + landmark are saved. Nothing is blocked.
4. Typeface: **Figtree**, the user's choice (2026-12-02), replacing the Archivo proposal. Applied app-wide in mobile.

## 6. Later rounds (not in this plan)
Customer tabs (home, services, activity, messages, account), request/tracker flow,
rider onboarding, rider home/jobs, web-admin login + pages.

---

## 7. UI critique, round 2 (2026-12-02) — and what changed

| Finding | Change |
|---------|--------|
| Disabled primary button was coral at 40% opacity — reads as a broken brown button | Disabled = raised graphite slab with muted label; loading keeps coral + spinner |
| Hero was a blank blue field with text only; nothing told the three steps apart | Coral disc mark per step (basket / chat / location pin), same shape as Home's promo art |
| Location step pushed the form below the fold under a 300 pt hero | `compact` hero on the location step |
| Done steps looked identical to the current one | Check icon before finished step labels |
| Fields had no icons; chevron-only select looked like a text box | Leading icons (map, flag) that turn coral on focus / once chosen |
| "Pin my current location" was a full-width ghost button competing with Save | Pin is a status card: icon disc, title, note, inline Update / Try again; dashed until pinned |
| Rider preview card was text-only | Pin disc, label tag (Home/Work/Other) and a GPS pin tag |
| No way to change the place after sign-up | Home header is a tappable location row (`location` icon + chevron) opening the step in edit mode |
| Footnote and verify links were bare text | Lock icon on the privacy note; refresh / edit icons on the links |

Fixed in the same pass: at 320 pt a three-line headline ran into the wordmark (it was absolutely
positioned); the wordmark row is now in flow and the hero grows.

Still open: edit mode drops an existing GPS pin unless the customer pins again (the card says
so); no map preview; the edit screen lives in the `(auth)` group.
