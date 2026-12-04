# Architecture decisions

Short ADR log. Change via PR with team agreement.

## ADR-001 — Monorepo (Turborepo + pnpm)

**Status:** Accepted

Single repo for mobile, web-admin, and shared packages. Types and Zod schemas must not diverge.

## ADR-002 — Single mobile app, multiple flavors

**Status:** Accepted

One Expo app (`apps/mobile`) with build flavors for customer vs rider. Shared navigation where sensible; role-specific route groups.

## ADR-003 — Maps provider deferred

**Status:** Superseded by ADR-025 (2026-12-03)

Feature code depends on `MapsProvider` in `@norte/shared`. Pick Google, Mapbox, or hybrid after Bogo pilot.

## ADR-004 — Xendit for payments

**Status:** Accepted

GCash, Maya, QRPh via Xendit for **customer prefund** and cashless delivery fees. Ledger + idempotent webhooks in Postgres.

## ADR-005 — Bogo-first geographic config

**Status:** Accepted

Launch in Bogo City. Expand 4th District via `service_zones`.

## ADR-006 — Phase 1 scope boundary

**Status:** Accepted (amended)

Phase 1 ships **Norte Pabili**, **Norte Padeliver**, customer-picked riders, float/settlement rules, admin KYC—**not** Sakay/Barkada until `COMPLIANCE.md` passenger gates pass. **No** full merchant marketplace at launch (`docs/PILOT.md`).

## ADR-007 — Tool-agnostic AI context

**Status:** Accepted

`AGENTS.md` + `docs/` are canonical. Editor rules only point here.

## ADR-008 — Pasabuy-first product model

**Status:** Accepted

Core loop: customer request → **customer picks rider** → rider **confirms** → rider **buys and/or picks up** → settle. Not merchant-catalog-first.

## ADR-009 — Settlement modes & rider float

**Status:** Accepted

Three modes per `docs/PAYMENTS.md`:

1. `rider_fronts_cod` — rider float within cash-on-hand limits; COD at door.
2. `customer_prefund_rider` — over float / high-value / advance reservation; Xendit or pay-store path.
3. `customer_paid_seller` — Padeliver; delivery fee only.

**Float is separate from commission wallet.** Tier caps + reserve on rider accept. Locked values in `docs/PHASE1_LOCKED.md` and `PHASE1_BOGO` in `@norte/shared`.

## ADR-010 — Phase 1 pilot parameters locked

**Status:** Accepted

Bogo-only zone, tier caps ₱500–₱5,000, 110% float reserve, ₱55 delivery base, 12% commission on delivery fee only, 5-minute rider confirm window, customer re-picks on decline. See `docs/PHASE1_LOCKED.md`.

## ADR-011 — Modular boundaries

**Status:** Accepted

Verticals extend via `packages/shared` domain + `apps/*/modules/*` + namespaced DB/Edge Functions. See `docs/MODULES.md`. No business rules only in UI.

## ADR-012 — Testing required for domain changes

**Status:** Accepted

All changes to `@norte/shared` domain/config require Vitest unit tests in the same PR. Run `pnpm test` locally before merge (`docs/TESTING.md`).

## ADR-013 — Prefund rollout (hybrid)

**Status:** Accepted

Early Bogo: manual GCash proof + admin approval. Sprint 3+: Xendit automation alongside manual fallback.

## ADR-014 — Database design standards

**Status:** Accepted

Postgres schema, money representation, indexes, RLS, and Storage vs DB boundaries are defined in **`docs/DATABASE.md`**. Migrations must follow that doc; breaking schema changes require shared types/tests in the same PR.

## ADR-015 — Scalability growth tiers

**Status:** Accepted

Capacity planning uses traffic **tiers 0–3** in **`docs/SCALABILITY.md`**. Prefer indexes, throttling, and stateless Edge Functions before optional break-glass (Redis, read replicas, dedicated matchers). New break-glass dependencies need a follow-up ADR.

## ADR-016 — Client writes are RPC-only for trust and money state

**Status:** Accepted

Clients may not mutate trust or float state through table writes. `rider_profiles` accepts `INSERT` (onboarding) and `SELECT`; `rider_presence` is `SELECT`-only; `kyc_status` and `vehicle_tier` change only from the service role / SQL editor (trigger-guarded). Replacing an approved KYC document re-enters review, and a rider may hold at most one active errand (unique partial index). Every trust/money mutation goes through a `SECURITY DEFINER` RPC that validates the caller, and internal helpers are revoked from `PUBLIC`. New rider-controlled fields (e.g. F5.1 service toggles) ship with their own RPC, never a direct `UPDATE`.

## ADR-017 — KYC v2: per-document review, in-app selfie, draft submit gate

**Status:** Accepted

Rider verification (F1.4/F1.5) collects a government ID, **both sides of the driver's license**, the vehicle **OR and CR**, and a **verification selfie**. Every KYC image (ID, license sides, OR/CR and selfie) is captured through the in-app camera only — gallery uploads are blocked — and ops compares the selfie to the license front by eye; automated liveness / face-match stays Phase 2 (vendor decision in `OPEN_QUESTIONS.md`). Errand receipt photos may still come from the gallery; they are not identity evidence.

Each document carries its own `review_status`; rejecting one requires a reason the rider can read, and approval of the rider is blocked until every tier-required document is approved and the unit details are complete. Riders start in `draft` and only enter the admin queue through `rider_submit_kyc()`, which validates documents, unit details, license expiry and consent server-side (mirrored by `isKycSubmissionComplete()` in `@norte/shared`). Replacing a document resets its review and returns the rider to `draft`.

The KYC queue also flags reuse across accounts: a license number, plate, OR/CR value or identical photo (SHA-256) already present on another rider — including rejected ones, since a rejected rider can re-register with a new phone. The flag is **advisory**, never a hard constraint, because a unit can legitimately change hands; ops decides before approving.

Unit data lives in `rider_vehicle_details` (plate, OR/CR numbers, make/model/color, license number + expiry; franchise/engine/chassis optional). Tier 1 bicycles are exempt from license/plate/registration requirements. KYC images are retained 12 months after deactivation per `docs/COMPLIANCE.md` — the deactivation flag and purge job are not built yet.

## ADR-018 — KYC uploads are validated and re-encoded server-side

**Status:** Accepted

A rider app uploads identity evidence, but a client-declared MIME type and a client-written row are not proof of anything: a client could store a non-image, keep GPS coordinates in EXIF, or point its row at another rider's object. The `kyc-documents` bucket therefore accepts **no client writes**. The rider app posts the capture to the `kyc-upload` Edge Function, which authenticates the JWT (the rider id and storage path are derived from it, never from the request), rejects anything whose bytes are not JPEG/PNG, decodes and re-encodes the pixels to a bounded JPEG (`≤1600 px` long edge, quality 82). **Amended 2026-12-02:** a full 12 MP photo needs ~355 MB and over 2 s CPU to decode, past the hosted limits (256 MB, 2 s), so the app shrinks every capture to **1280 px** (`KYC_PHOTO_MAX_EDGE_PX`, `expo-image-manipulator`) and the function refuses anything above 1600 × 1200 from the header, before decoding. It loads only the Jimp formats and plugin it uses — which drops EXIF, GPS and every other capture metadata field — and computes the SHA-256 on the **stored** bytes. It then writes the object and the `rider_kyc_documents` row with the service role, resetting the document's review and returning the rider to `draft`. `authenticated` has no `INSERT`/`UPDATE` on that table any more, so a row always describes a file the server produced.

## ADR-019 — Concept blueprint reconciled: pasabuy-first, Pabili/Padeliver names kept

**Status:** Accepted (2026-12-01)

The concept PDF describes Phase 1 as a Food & Mart **merchant marketplace** (store discovery, menus, cart, merchant order queue, promos) with **system dispatch**, under the names *Norte Food & Mart* and *Norte Padala*. Phase 1 stays **pasabuy-first with customer-picked riders** (ADR-006/008) and keeps the names **Norte Pabili** and **Norte Padeliver** — the errand state machine, float reservation, settlement and receipts are built around that model. Marketplace features become **Phase 2** under new IDs **F8.x** in `FEATURES.md`, so existing F2.x branches, tests and docs keep their meaning. The PDF's locked-value differences (commission basis, gateway, liveness, background GPS, social sign-in) resolve to the repo values already in `PHASE1_LOCKED.md`. Full row-by-row record: `docs/BLUEPRINT_ALIGNMENT.md`.

## ADR-020 — Brand identity from the concept blueprint

**Status:** Accepted (2026-12-01)

Adopt the blueprint palette — Electric Blue `#3760F8`, Volt Lime `#D2FC5A`, Midnight Ink `#17161C`, Lavender Mist `#DAD9FB` — its service accents (Pabili = Lime, Padeliver = Blue, Sakay = Lavender, Barkada = Ink) and **Figtree** as the only typeface. Volt Lime always carries Midnight Ink text. Error/alert colors are functional (`feedbackColors`, Tailwind `danger`), not service accents. `@norte/shared` `brandColors` is the single source; web-admin Tailwind mirrors it. Replaces the Royal Cobalt / Teal / Plus Jakarta Sans set.

## ADR-021 — Additional rider clearances planned for Phase 1 (F1.7)

**Status:** Accepted (2026-12-01) — unit photo built 2026-12-03 (`xyp-frontend`); clearances not built

Extends ADR-017. Per the blueprint's tier table, Phase 1 KYC will also collect a **Barangay Clearance** and **vehicle inspection photos** for Tier 1, and an **NBI or Police Clearance** for Tiers 2–4. Tracked as **F1.7**. Implementation follows `docs/MODULES.md`: new `KycDocumentKind` values + `requiredKycKindsForTier()` + tests → migration (enum/check + submit-gate) → `kyc-upload` accepts the kinds → rider capture screens → admin queue labels. Clearances may be photographed from paper, so they use the same in-app camera rule. Until F1.7 ships, the six documents in ADR-017 remain the gate.

**Update 2026-12-03 (developer decision):** the vehicle photo is one `vehicle_photo` document, taken on the rider's **Unit** step for **every tier**, not only Tier 1 (Tier 1 now has a Unit step with just the photo). It is required at submit and ops approval (`rider_required_kyc_kinds`, `submitKycKindsForTier`). Because ops reads the unit off the photo, the rider no longer types **make, model and color**; the submit gate stops requiring them and old values stay stored. Plate, OR/CR numbers, license number and expiry stay typed because they drive the one-account rule (ADR-022). Changing the tier or the saved unit details sends the photo back to review. Migration `20251203100000_rider_unit_photo.sql`; consent text names the photo (`KYC_CONSENT_VERSION` `2026-12-03`). The Barangay and NBI/Police clearances remain to be built.

## ADR-022 — One rider account per person, locked after submission

**Status:** Accepted (2026-12-01) — slice 1 (F1.8) built; F1.9 not built. Supersedes the "advisory only" duplicate rule in ADR-017.

A rider account is one person: one phone, one government ID number, one license number, one plate. `rider_submit_kyc()` claims the normalised values in `rider_unique_claims` (primary key = the rule), so a second account fails at submit. Claims are taken at submit, not while typing, so a draft cannot squat on someone's number. Government ID and license numbers share one namespace. Rejecting frees the plate but keeps the person's numbers; ops can release them when they belonged to someone else. Same name + birthdate and identical photos stay **advisory** flags, because namesakes exist. A person holding two different IDs can still try two accounts; those flags and the selfie check are the defence.

**Editing.** Riders edit in `draft`, `resubmit` and `rejected` only. Under review, approved and suspended are locked, including documents. After approval changes go through edit requests (F1.9); a rider with an open request **cannot work** until ops decides, and cannot open one mid-errand.

**Statuses.** `rejected` carries a reason and may be resubmitted; `suspended` blocks everything. Leaving `approved` forces the rider offline. Suspending returns an unanswered pick to the customer; a confirmed errand stays with the rider to finish, because they may hold the customer's goods. Every remark is appended to `rider_kyc_events`.

**One login, two apps.** A phone number is one person: the same login may use the customer and rider apps. Rider data hangs off `rider_profiles`, so being a rider is an extension of the account rather than a role switch. A rider still cannot take their own errand.

**Busy from the pick.** A rider counts as busy from the moment a customer picks them, through the 5-minute confirm window, not only after they confirm. Otherwise two customers wait on one rider and one of them always loses.

**Limits.** Deleting an auth user frees their numbers, so ops suspends instead of deleting. Riders from before this migration go to `resubmit` to add an ID number (test riders only).

**Deploy order.** Migration, then `kyc-upload`, then the apps. Hosted auth must have phone confirmations on.

**Scope.** One vehicle per rider for now. Deferred: multi-vehicle with per-vehicle verification, SMS vendor (Semaphore, when wired; test OTP until then), push alerts.

## ADR-023 — Customer places: landmark-first, saved at sign-up

**Status:** Accepted

Bogo addresses are given as a **barangay plus a landmark**, not a street and number, so a customer's place is stored that way. New customers set one at the end of sign-up (Phone → Code → Location); they may skip it and enter a drop-off on their first errand. Places live in `customer_addresses`, not on `profiles`, because Padeliver drop-offs (F3.1) need more than one place later. GPS is optional: "use my current location" stores a point only when it falls inside an enabled `service_zones` polygon. A point outside every zone is not saved (the customer may be signing up away from home); barangay + landmark are saved without a pin. Writes go through `save_customer_address` (SECURITY DEFINER) so `zone_id` is always derived server-side (ADR-016); clients may read and delete their own rows. A draggable map pin comes with the maps work (OpenFreeMap, ADR-025, F3.1).

## ADR-024 — Keep the Sunset Coral palette

**Status:** Accepted on `xyp-frontend` (2026-12-02) — supersedes the palette part of ADR-020; **Dev A (Rendyll) to confirm before merging to staging**.

The redesigned mobile and admin UI is built on Electric Blue `#3760F8`, **Sunset Coral `#FF7A59`**, **Graphite Navy `#12141F`** and Lavender Mist `#DAD9FB`, and that palette stays. ADR-020's Volt Lime / Midnight Ink and its service accents are not adopted. Coral always carries Graphite Navy text. **Figtree** as the only typeface (ADR-020) still applies. `@norte/shared` keeps `onBrandColor`, `feedbackColors` and `brandTypography`, re-pointed at this palette; logo and app-icon colours follow once final assets exist.

## ADR-025 — Free maps: OpenFreeMap tiles, distance estimated in the database

**Status:** Accepted (2026-12-03) — not built. Supersedes ADR-003. Replaces an earlier draft that chose Google Maps Platform: Google needs a billing account (a $30 prepayment for this account) even for the map itself, so it moves to the upgrade path.

Norte's maps cost nothing and need no account, card or API key.

- **Map and pins (mobile and web-admin):** MapLibre GL JS with **OpenFreeMap** vector tiles (OpenStreetMap data; free, no key, no usage limits, commercial use allowed). In the app it runs inside `react-native-webview`, which Expo Go already includes, so **no native map SDK and no EAS development build** are needed. Every map shows "© OpenStreetMap contributors" (ODbL attribution).
- **Distance (server only):** straight-line distance between the pins, computed by PostGIS (`ST_Distance` on `geography`), multiplied by the zone's road factor (`zone_fare_config.road_factor_permille`, default 1.3, set by ops). Quotes record `distance_source = 'estimate'`. No external call, so quoting is instant, free and works when any third party is down.
- **Trade-offs accepted:** no road route line and no turn-by-turn; on winding roads the estimate can be off, which ops corrects with the road factor once real trips are compared; OpenFreeMap is a community service without an uptime promise (it can be self-hosted, or swapped for a paid tile host, by changing one style URL).
- **Upgrade path, no rewrite:** road distance from self-hosted **OSRM** (open source, OpenStreetMap data, ~₱300–600/month server) or **Google Routes API** once billing is set up, written by an Edge Function through the same quote table with `distance_source = 'osrm' | 'google'`. `MapsProvider` in `@norte/shared` stays the seam.
- **Not used:** place search and geocoding. Stores stay a free-text name with an optional pin; Bogo addresses are landmark-first (ADR-023).
- **Ruled out:** openrouteservice's free tier (non-commercial only); Mapbox (production needs a card on file).

## ADR-026 — Distance-based delivery fees, configured per zone by ops

**Status:** Accepted (2026-12-03) — not built. Supersedes the "₱55 flat" lock in `PHASE1_LOCKED.md`.

The delivery fee is charged per delivery and depends on distance. **Ops sets the rules per zone** in web-admin; nothing about the formula is hard-coded in the apps.

- **Pricing models** (`zone_fare_config.pricing_model`): `flat` (one fee), `per_km` (base fee covers `included_meters`, then `per_km_centavos` per extra kilometre), or `bands` (fee by distance band). Every model can set a minimum and maximum fee, a rounding step (e.g. round up to ₱5) and a maximum distance beyond which no quote is given.
- **Distance basis** (`distance_basis`): `store_to_dropoff` (Pabili: store pin → drop-off; Padeliver: pickup → drop-off) or `rider_store_dropoff` (adds the picked rider's road distance to the store/pickup). A Pabili with "any nearby store" (no store pin) is charged `no_store_fee_centavos`.
- **The fee is fixed before the customer commits and never changes.** The server measures (ADR-025) and prices a **quote** (`delivery_quotes`, valid 10 minutes, single use, owned by the customer); `create_errand` copies the quoted fee, distance, points and fare version onto the errand. With the rider basis the fee depends on the rider, so each rider in the picker shows their own quoted fee and picking locks it. The customer never sends a fee (ADR-016).
- **One pricing rule:** `public.fare_for_distance()` in Postgres prices every quote; `computeDeliveryFeeCentavos()` in `@norte/shared` mirrors it for previews, and the same table of cases is tested in both.
- **Distance today:** straight line between the pins × the zone road factor (default 1.3), computed in PostGIS and flagged `distance_source = estimate` (ADR-025). A road-routing provider can fill the same quote later.
- **Versioned:** each change by ops appends a new `zone_fare_config` row; errands keep the version they were priced with, so later changes never touch existing errands and disputes can be checked.
- **Unchanged:** commission is 12% of whatever fee was locked (ADR-009, `PHASE1_LOCKED.md`); the rider still collects the fee at the door.
- **Default:** every zone is seeded as **flat ₱55, store → drop-off**, so nothing changes until ops edits the zone.
- Tracked as **F3.3** (quotes, both services), **F3.1** (map pins) and **F7.5** (fare configuration).

