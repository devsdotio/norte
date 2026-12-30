# Architecture decisions

Short ADR log. Change via PR with team agreement.

## ADR-001 — Monorepo (Turborepo + pnpm)

**Status:** Accepted

Single repo for mobile, web-admin, and shared packages. Types and Zod schemas must not diverge.

## ADR-002 — Single mobile app, multiple flavors

**Status:** Superseded by ADR-043 (2026-12-11)

One Expo app (`apps/mobile`) with build flavors for customer vs rider. Shared navigation where sensible; role-specific route groups.

## ADR-003 — Maps provider deferred

**Status:** Superseded by ADR-025 (2026-12-03)

Feature code depends on `MapsProvider` in `@norte/shared`. Pick Google, Mapbox, or hybrid after Bogo pilot.

## ADR-004 — Xendit for payments

**Status:** Superseded by ADR-066 (PayMongo), 2026-12-28. Kept for history.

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

**Extended by ADR-027 (2026-12-04):** the customer can also choose **Fastest rider**, which offers the job to the closest eligible riders at once.

## ADR-009 — Settlement modes & rider float

**Status:** Accepted

Three modes per `docs/PAYMENTS.md`:

1. `rider_fronts_cod` — rider float within cash-on-hand limits; COD at door.
2. `customer_prefund_rider` — over float / high-value / advance reservation; Xendit or pay-store path.
3. `customer_paid_seller` — Padeliver; delivery fee only.

**Float is separate from commission wallet.** Tier caps + reserve on rider accept. Locked values in `docs/PHASE1_LOCKED.md` and `PHASE1_BOGO` in `@norte/shared`.

## ADR-010 — Phase 1 pilot parameters locked

**Status:** Accepted

Bogo-only zone, tier caps ₱500–₱5,000, 110% float reserve, ₱55 delivery base (since 2026-12-03 a per-zone fare set by ops, ADR-026; ₱55 flat is the seeded default), 12% commission on delivery fee only, 5-minute rider confirm window, customer re-picks on decline. See `docs/PHASE1_LOCKED.md`.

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

Rider verification (F1.4/F1.5) collects a government ID, **both sides of the driver's license**, the vehicle **OR and CR**, and a **verification selfie**. Every KYC image (ID, license sides, OR/CR and selfie) is captured through the in-app camera only — gallery uploads are blocked — and ops compares the selfie to the license front by eye; automated liveness / face-match stays Phase 2 (vendor decision in `OPEN_QUESTIONS.md`). Receipt and drop-off photos are camera-only too (ADR-028 amendment, ADR-031). The one gallery pick in the app is a Padeliver customer's seller-payment screenshot (F3.4), which is the customer's own evidence, not the rider's.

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

**One login, two apps** (one app since ADR-043). A phone number is one person: the same login may use the customer and rider apps. Rider data hangs off `rider_profiles`, so being a rider is an extension of the account rather than a role switch. A rider still cannot take their own errand.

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

**Status:** Accepted (2026-12-03) — built (distance in the database on hosted; app map in PR 18). Supersedes ADR-003. **Map part superseded by ADR-035 (2026-12-07):** the app moves to Google maps, and OpenFreeMap stays only as the fallback when the monthly map limit is reached. The PostGIS estimate stays as the free first quote (ADR-036). Replaces an earlier draft that chose Google Maps Platform: Google needs a billing account (a $30 prepayment for this account) even for the map itself, so it moves to the upgrade path.

Norte's maps cost nothing and need no account, card or API key.

- **Map and pins (mobile and web-admin):** MapLibre GL JS with **OpenFreeMap** vector tiles (OpenStreetMap data; free, no key, no usage limits, commercial use allowed). In the app it runs inside `react-native-webview`, which Expo Go already includes, so **no native map SDK and no EAS development build** are needed. Every map shows "© OpenStreetMap contributors" (ODbL attribution).
- **Distance (server only):** straight-line distance between the pins, computed by PostGIS (`ST_Distance` on `geography`), multiplied by the zone's road factor (`zone_fare_config.road_factor_permille`, default 1.3, set by ops). Quotes record `distance_source = 'estimate'`. No external call, so quoting is instant, free and works when any third party is down.
- **Trade-offs accepted:** no road route line and no turn-by-turn; on winding roads the estimate can be off, which ops corrects with the road factor once real trips are compared; OpenFreeMap is a community service without an uptime promise (it can be self-hosted, or swapped for a paid tile host, by changing one style URL).
- **Upgrade path, no rewrite** (chosen in ADR-030: Google Routes once billing exists): road distance from self-hosted **OSRM** (open source, OpenStreetMap data, ~₱300–600/month server) or **Google Routes API** once billing is set up, written by an Edge Function through the same quote table with `distance_source = 'osrm' | 'google'`. `MapsProvider` in `@norte/shared` stays the seam.
- **Not used:** place search and geocoding. Stores stay a free-text name with an optional pin; Bogo addresses are landmark-first (ADR-023).
- **Ruled out:** openrouteservice's free tier (non-commercial only); Mapbox (production needs a card on file).

## ADR-026 — Distance-based delivery fees, configured per zone by ops

**Status:** Accepted (2026-12-03) — built (fare config, quotes and v2 RPCs on hosted; app in PR 18). Supersedes the "₱55 flat" lock in `PHASE1_LOCKED.md`.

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

**Addendum 2026-12-23 (decided by Rendyll; `20260105090000`, on hosted 2026-12-24):** the Bogo fare is not final, so ops can still change it in web-admin, but not by accident. A change needs a reason, a side-by-side review and the typed zone name, and `admin_set_zone_fare` enforces the reason, the name, the reviewed version and a real change, so a direct call needs the same confirmation. **Confirmation only:** no waiting period and no second approver while there is one admin; the new fare applies to the next quote. Spec: `docs/superpowers/specs/2026-12-23-fare-change-confirmation-design.md`.


## ADR-027 — Two ways to get a rider: "Pick my rider" or "Fastest rider"

**Status:** Accepted (2026-12-04) — built 2026-12-20 (`20251230090000`, F2.8; PR #90, on hosted 2026-12-20). Extends ADR-008 (the pick list stays).

Norte's selling point is that the customer chooses: a rider they know and trust (their *suki*), with their rating and fee, **or** speed. Big apps only broadcast; Norte offers both on the same errand.

- **Pick my rider** (built, ADR-008): the customer picks from the eligible list; the rider confirms within the confirm window; a decline or timeout sends the customer back to the list.
- **Fastest rider** (new, F2.8): the server offers the errand to the **closest eligible riders** at once (zone, KYC approved, online, fresh location, service toggle, tier, float covers the estimate, **credit covers the commission** — ADR-028). The **first to accept** gets it; the others' offers close. No taker → widen the radius once, then fall back to the pick list. Defaults in `PHASE1_LOCKED.md`, configurable per zone.
- **One active job per rider** (ADR-016) holds in both modes: an offer can only be accepted by a rider with no active job, decided inside one RPC with a row lock.
- **Fee:** with the `store_to_dropoff` basis every offered rider sees the same quoted fee. With `rider_store_dropoff` the fee depends on the rider, so Fastest rider is offered only on the `store_to_dropoff` basis until per-rider offer pricing is built.
- **Needs instant alerts:** both modes depend on push notifications (ADR-032); a rider must not learn about a job by pulling to refresh.
- **Generic:** offers live in `job_offers` keyed by `job_kind` + `job_id` (ADR-028 contract), so a later module (rides) reuses the same dispatch.

## ADR-028 — Rider commission credit (prepaid), held per job

**Status:** Accepted (2026-12-04) — built 2026-12-04 (`20251204160000`, `20251204170000`; rider Commission credit screen, web-admin Top-ups / Riders → Adjust / Settings). Implements the commission wallet of ADR-009 (F6.3, F6.4, F7.6).

**Amended 2026-12-04:** top-ups carry the **GCash reference number**, not a screenshot. Rider photos are camera-only (a screenshot can only come from the gallery), screenshots are easy to fake, and ops checks the reference in Norte's GCash history either way.

Riders collect cash at the door, so Norte's commission must come out of something Norte already holds. Riders **top up a prepaid credit balance**; commission is taken from it.

- **Top-up (pilot):** the rider sends GCash to Norte's account and sends the amount and GCash reference number in the app (no screenshot); an admin approves or rejects it in web-admin (F7.6). Online top-ups go through PayMongo (ADR-066, which replaced Xendit, ADR-053). Credit is not cash-out-able in Phase 1.
- **Per job:** when the rider accepts, that job's commission (12% of the locked delivery fee) is **held** from available credit; on delivery the hold becomes a **deduction**; on cancel it is **released**. Same lifecycle as the float reserve (ADR-009).
- **Guards (server-side, ADR-016):** a rider cannot go online with less than the minimum credit (₱200); cannot accept (or be offered) a job whose commission is more than their available credit; available credit never goes negative.
- **Ledger, not a balance column you edit:** append-only `rider_credit_ledger` rows (`topup`, `hold`, `release`, `commission`, `adjustment`), each with the job reference; balances are sums. Admin adjustments need a reason and are logged.
- **Credit ≠ float (ADR-009).** Float is the rider's own cash for buying goods; credit is prepaid commission. They are separate numbers in the app and the database.
- **Generic job reference:** every ledger and hold row stores `job_kind` (`errand` today; `ride` later) + `job_id`, so new modules charge commission the same way (`docs/MODULES.md`).

## ADR-029 — Pabili service fee, tiered by item budget, set per zone

**Status:** Accepted (2026-12-04) — built 2026-12-04 (`20251204180000`, F2.9). The fee is fixed at quote time from the customer's budget; if the receipt total lands in a higher band the fee rises to that band (never down).

A Pabili rider carries cash and risk for the goods. Ops can add a **service fee by item-budget band** per zone (e.g. up to ₱500 → ₱0, ₱501–₱1,500 → ₱10, above → ₱20).

- Priced by the server into the **same locked quote** as the delivery fee (ADR-026); stored on the errand as `service_fee_centavos`; never sent by the client.
- **100% goes to the rider.** Commission stays **12% of the delivery fee only** (ADR-010).
- Door total = receipt goods + delivery fee + service fee + optional tip.
- Versioned like fares; existing errands keep their fee.
- **Pilot default: ₱0 in every band**, so nothing changes until ops sets it. Padeliver has no service fee.

## ADR-030 — Road distance: Google Routes once billing exists; straight line until then

**Status:** Accepted (2026-12-04) — not built. Amends ADR-025's upgrade path. **Detailed by ADR-036 (2026-12-07):** when the lookup happens, cost cuts, limits and fallbacks.

- **Now:** distance stays straight line × zone road factor in PostGIS (ADR-025), `distance_source = 'estimate'`. Ops tunes `road_factor_permille` per zone by comparing quotes with real trips.
- **Next:** when Norte has a Google billing account, an Edge Function asks **Google Routes** (Compute Routes, distance only; 10,000 free calls a month) for the road distance and records `distance_source = 'google'` on the same quote. Any failure or timeout falls back to the estimate. Quotes for the same rounded pins are cached.
- **Not used:** openrouteservice free tier (non-commercial only). Self-hosted OSRM stays an option if Google costs grow.
- The quote table, `fare_for_distance()` and the app do not change when the source changes.

## ADR-031 — Fare guards and proof of delivery

**Status:** Accepted (2026-12-04) — partly built: zone, max-distance and no-store-fee checks and single-use quotes run in `quote_delivery` (ADR-026); the 150 m rule (priced as a 0 m trip) and revoking `create_errand` are built (`20251204180000`); the drop-off photo and the wrong-pin report are built (`20251204190000`, F3.4). Calls made while building: a report can be made at any active step (a wrong drop-off pin shows up at the door), it keeps the rider's last location as evidence, and customers don't see reports (ops follows up). The proof table and the report table are separate (`job_proofs`, `job_pin_reports`). The seller-paid proof (`20251205090000`) is its own table, `errand_seller_proofs`: it is the customer's upload, optional, and locked once the rider heads to pickup.

The customer places the pins, so the server must not trust them blindly.

- **Quote guards:** both pins inside the zone; the zone's maximum distance; store/pickup and drop-off closer than **150 m** price at the zone minimum; a quote is bound to its exact pins, valid 10 minutes, single use (ADR-026). A Pabili with "any nearby store" pays the zone's `no_store_fee` (set by ops) and the rider only buys within a set distance of the drop-off.
- **No quote, no errand:** `create_errand` (no quote) is revoked from apps; `create_errand_v2` is the only way in.
- **"Pin was wrong":** the rider can report a wrong pin at pickup. The fee stays locked; ops sees the report; customers with repeated reports are flagged for review.
- **Proof of delivery (both services):** the rider takes a drop-off photo with the in-app camera before settling. Stored in a private bucket like receipts; visible to the customer, the rider and ops. Generic `job_proofs` table (`job_kind` + `job_id`, kind `pickup` / `dropoff`).

## ADR-032 — Push notifications and live status

**Status:** Accepted (2026-12-04). Part 1 (live status) built 2026-12-04; part 2 (push) built 2026-12-11 — off until the Expo projects, Firebase and `push_settings` exist (README → Push notifications).

**How push is built (2026-12-11):** triggers queue one `push_outbox` row per event, in the same transaction as the change, and never for the person who made it. `pg_net` then calls the `send-push` Edge Function (only if the change commits); it claims waiting pushes with the service key, sends them to the Expo push API in batches of 100, and deletes tokens Expo reports as `DeviceNotRegistered`. A cron job retries every minute; a push is given up after 5 tries or a day. Kinds and tap routes live in `@norte/shared` `push.ts`. Riders get a high-priority "jobs" Android channel; a pick shows no banner while the app is open (the in-app alert already buzzes). Delivery receipts (Expo's second step) are not read yet.

- **Expo push notifications** (free) for: a new job offer or pick (rider), status changes (customer), top-up approved or rejected (rider), KYC decisions (rider).
- Device tokens in `push_tokens` (one row per device, owner-only RLS); sending happens server-side (Edge Function or database trigger → queue), never from the other user's phone.
- **Live status in the app** via Supabase Realtime on the user's own errand rows (`docs/SCALABILITY.md` limits apply): customers while their errand or Activity is on screen; an online rider holds one channel while Norte is open, which alerts them to picks (buzz + open Jobs). Push covers the app being closed or in the background. Built: part 1 (Realtime, F5.6); push not yet.
- GPS stays **foreground only** (BLUEPRINT T1): the rider keeps Norte open while online; a push opens the app for an offer.

## ADR-033 — Customer trust: light sign-up, starter cap, track record, suspend

**Status:** Accepted (2026-12-05) — built and merged (PR #32; migrations `20251206090000`–`20251206120000`; SQL tests `customer_profile_trust`, `customer_starter_cap`, `customer_over_cap_receipts`, `customer_track_record`); **on hosted 2026-12-05**. Spec: `docs/superpowers/specs/2026-12-05-customer-registration-trust-design.md`.

The loss to guard against is a fake **Pabili with `rider_fronts_cod`**: the rider spends their own cash and nobody is at the door (that cash counts as spent, `PAYMENTS.md`). We limit what a new customer can put at risk instead of verifying customers.

- **Light sign-up, no customer KYC:** Phone → code → name (2–60 chars) + privacy consent → saved place. Written only by `customer_complete_profile`; the version must match `CUSTOMER_PRIVACY_VERSION`. A rider account keeps its locked name and is asked for consent only. The notice text in the app is a draft (launch blocker, `COMPLIANCE.md`).
- **Starter cap:** until a customer has **2** delivered errands, a `rider_fronts_cod` Pabili over **₱300** of items is refused by `create_errand` / `create_errand_v2` (`customer_order_gate`). The numbers live in `payment_settings` (ops-editable); `PHASE1_BOGO` holds the defaults. The cap is **per errand**, not a total across open errands. **Amended 2026-12-20 (Torresypther, `20251231090000`):** while still new, a customer has **one open** `rider_fronts_cod` Pabili at a time, so a new account can't place several at the cap at once; pay-the-store and Padeliver are not limited (chosen over a total cap; Rendyll to confirm). Over the cap the customer can choose **"I'll pay the store myself"** (`customer_paid_seller`; F2.4 partial; service fee still charged). A seller proof can't be attached to a Pabili yet (the RPC is Padeliver-only). `customer_prefund_rider` is refused by the server for every customer (`customer_order_gate`) until F6.2 adds prefund verification: nothing checks a prefund and door settlement collects no goods on that mode.
- **Over-cap receipts:** the errand stores the cap in force (`goods_cap_centavos`). A rider submitting a receipt over it must confirm (`p_confirm_over_cap`); the confirmation is stamped (`receipt_over_cap_confirmed_at`) and shown to ops. The receipt is not refused.
- **Riders see the record:** `rider_errand_customer` returns name, delivered count and no-shows, only to the rider on that errand. Wrong-pin reports are not shown to riders.
- **Suspend, by a person:** `admin_set_customer_status` (reason ≥ 10 chars, logged in `customer_status_events`). A suspended customer can't create errands; an errand already confirmed still settles. No automatic suspension. *2026-12-28 (`20260118090000`, audit §2 #4):* suspending also cancels the customer's orders still waiting for a rider (`awaiting_rider` / `awaiting_confirm`, through `admin_cancel_errand`, note "your account is on hold. Contact Norte support."), and no rider can be picked for or accept a suspended customer's order; orders a rider already accepted carry on.
- **No-shows:** when resolving a "to settle" case, ops answers "Was this the customer's fault?" (`errand_cancel_cases.customer_at_fault`). Only `true` counts; rider drops and ops cancels don't unless ops says so. Cases resolved before the migration count as not at fault.
- **Wrong-pin threshold** (flag a customer after N reports) moves to `payment_settings.wrong_pin_flag_reports`; the shared constant stays as the default.
- Trust state changes only through SECURITY DEFINER RPCs (ADR-016); the apps write no trust tables.
- **Deploy order:** (a) `npx supabase db push --linked` the 4 migrations `20251206090000`–`20251206120000`; (b) deploy web-admin straight after (the old admin's 5-arg `admin_resolve_cancel_case` is dropped); (c) ship the mobile build after that (the new mobile reads `goods_cap_centavos` and `customer_privacy_version` and calls `rider_submit_receipt` with `p_confirm_over_cap`). The old mobile build keeps working after the migrations.

## ADR-034 — Test strategy v2: permission matrix, property, race and device tests

**Status:** Accepted (2026-12-07) — not built. Amends ADR-012. Spec: `docs/superpowers/specs/2026-12-07-test-hardening-design.md`. First of three builds (tests → ordering v2 → rewards).

- **Permission matrix** (`supabase/tests/permission_matrix.test.sql`): every `public` function and table grant has an expected answer per role, and a new one without an entry fails CI. Behaviour checks per actor cover every trust/money RPC and every client-callable RPC. A hole it finds is fixed with a migration after an `rls-reviewer` pass, never tested around.
- **Property tests** (fast-check, shared only) for fare, door total, starter cap and later rewards. A generated SQL fixture compares `fare_for_distance()` with the shared function; CI regenerates it and fails on drift. Where they disagree, SQL is correct.
- **Race tests** (`scripts/e2e/races.mjs`, local stack): double accept, quote reuse, double receipt, cancel vs settle, double top-up approval.
- **Whole flows:** HTTP flows on every PR (`scripts/e2e/flows/`). Nightly **Maestro** (one Android app build via `expo prebuild` + Gradle, no EAS) and **Playwright** (web-admin), all on a **fresh local Supabase stack in CI**, with test phones and fixed codes in the local `config.toml` only. No shared test project; real data is never touched. One automatic retry; failing twice is a failure.
- **Lint in CI**, blocking, recommended presets (+ `no-floating-promises` in shared).
- **`docs/RISK_SCENARIOS.md`**: real-life cases, each tied to the test that proves it.

## ADR-035 — Google maps in the app, inside the existing WebView

**Status:** Accepted (2026-12-07) — not built. Supersedes ADR-025's map part. Spec: `docs/superpowers/specs/2026-12-07-pabili-ordering-v2-design.md`.

The developer wants the map Angkas and Move It use, and Google store search needs a Google map: Google's terms forbid showing Places results on a non-Google map.

- The map component keeps rendering in `react-native-webview` (still Expo Go, no native SDK) but switches from MapLibre/OpenFreeMap to the **Google Maps JavaScript API**, on mobile and web-admin. `MapsProvider` in `@norte/shared` stays the seam.
- **Cost rules:**
  - a map appears only where a pin is placed or checked (order pin step, store pin check, the rider's active job);
  - lists, cards and history show text only;
  - one load per screen visit;
  - riders navigate with a free "Open in Google Maps" deep link;
  - web-admin loads a map only when ops opens an errand or store.
- **Monthly map-load limit** set by ops, counted by a small RPC. Past it the component falls back to OpenFreeMap and Google store search is switched off, so no Google content is ever shown on a non-Google map.
- **Two keys:** a browser key restricted to Norte's app and admin origins (Maps JS, Places), and a server key held only by Edge Functions (Routes, Places).

**Amendment 2026-12-28 (decided by Rendyll): the app uses the native map, not the WebView.** Background GPS (ADR-056) already needs a development build, so Expo Go is no longer a reason to stay in the WebView, and Google's mobile Maps SDK (without a map ID) is a no-cost SKU with no usage limit, while the JavaScript map is billed per load past a monthly allowance.
- **Phones:** `react-native-maps` (`NorteMapNative.tsx`): Google's Maps SDK for Android, Apple Maps on iOS (free, no key). Same `NorteMap` props, so screens don't change. No map ID or cloud styling, so map loads stay no-cost.
- **Live markers cost nothing:** a pin with the same id moves in place on the open map; only opening a map is a load. This is what makes per-errand rider tracking (F5.3) affordable.
- **Fallback, not removed:** Expo Go, a build made without `GOOGLE_MAPS_ANDROID_API_KEY`, and the web build keep the OpenFreeMap WebView (ADR-025), chosen once per app start (`chooseMapEngine`).
- **No monthly map-load limit or counter on phones** (nothing to bill). The limit and the browser key stay for web-admin, which keeps its own map until it moves to Google.
- **Keys:** the Android key is restricted to package `com.norte` and the build's signing fingerprints, Maps SDK for Android only, and set as an EAS environment variable (README → Run the projects). The server key (Routes, Places) is unchanged.
- **Google Places on the native map is allowed** (it is a Google map), so ADR-037's store search can show its results there.

## ADR-036 — Road distance: one Google Routes lookup at Continue, with limits and fallbacks

**Status:** Accepted (2026-12-07) — not built. Details ADR-030. Spec: `docs/superpowers/specs/2026-12-07-pabili-ordering-v2-design.md`.

- While pins move, quotes stay the free PostGIS **estimate**, shown as "about ₱X".
- On **Continue**, the Edge Function `road-quote` looks up the road distance (Routes `computeRoutes`, two-wheeler where available, distance only). A service-role RPC `apply_road_distance` then re-prices the same quote on its own fare version (`distance_source = 'google'`).
- The customer sees the real fee and confirms it before picking a rider. It is locked from then on (ADR-026). The rider's actual route never changes it.
- **No lookup** for flat-fee zones, pins under 150 m (straight line), or "anywhere" orders.
- **The rider → store leg stays an estimate**, so the rider pick stays one step.
- **Road distance over the zone maximum** is refused ("This trip is too long for Norte by road").
- **Cache** per rounded pin pair (~50 m) for as long as Google's terms allow; otherwise for the quote's life.
- **Limits:** a monthly Routes limit set by ops, and the per-customer quote rate (30 an hour). At a limit, or on any Google error or timeout, the quote keeps the estimate, and ops sees how often.
- Self-hosted OSRM stays the plan if Google costs grow.

## ADR-037 — Store list and search; "anywhere" is the default Pabili

**Status:** Accepted (2026-12-07) — not built. Spec: `docs/superpowers/specs/2026-12-07-pabili-ordering-v2-design.md`.

- The Pabili form's first choice is **"Kahit saan, basta tama ang item"** ("Anywhere, as long as the item is right"): no store pin, the zone's `no_store_fee`, and the rider buys within the zone's distance of the drop-off.
- **"A specific store"** opens a search with:
  - the customer's recent stores first;
  - then Norte's own `stores` table (free database search);
  - then, only on tap and when nothing fits, **"Search Google Maps"** (Places Autocomplete with session tokens, via the Edge Function `place-search`; 20 a day per customer and a monthly limit);
  - then "Is the pin right? Drag to fix."
- **The `stores` table** has `status` `listed | pending | hidden` and `source` `ops | customer | google`. A store a customer adds is `pending`: usable by them at once, and shown to everyone only after ops lists it in the web-admin New stores queue.
- Norte stores `google_place_id` plus the confirmed name and pin, not Google's address text (to confirm against the Places terms).
- `stores` is the seed of the merchant side later (`docs/MODULES.md`). Errands get a nullable `store_id`.

## ADR-038 — In-errand chat; out-of-stock items settled in chat; cancel by agreement

**Status:** Accepted (2026-12-07) — chat built 2026-12-12 (F5.5, `20251212090000`); cancel by agreement not built. Spec: `docs/superpowers/specs/2026-12-07-pabili-ordering-v2-design.md`.

- **One thread per errand.** It opens when the rider accepts and is read-only after delivery or cancel.
- **Messages:** text and in-app camera photos (private bucket). Inserts go only through an RPC that checks the sender is the errand's customer or rider. Phone numbers are not shown.
- Ops can read threads for disputes. Report a message → an ops queue. Rate-limited sending. Realtime uses one topic per subscription (PR 31 lesson).
- **Out of stock:** the rider messages the customer from the store. They agree on a substitute (photo), skipping the item, or another store; the fee stays as quoted. A quick-reply chip helps. There's no per-order setting.
- **Cancel by agreement (item not available):**
  - the rider asks; the customer must confirm in the app;
  - only while shopping and before any receipt;
  - it releases the float and commission holds, has no cancel case, and isn't counted against the customer;
  - it is recorded on the rider for ops.
- **As built (2026-12-12):** the chat also stays open while an errand is `disputed`. The customer sees "Your rider", not a name. A push says only that there is a message, at most once a minute per unread thread. An admin who took part in an errand can't read its chat as ops.

## ADR-039 — Rewards, referrals and a monthly reward budget

**Status:** Accepted (2026-12-07) — customer vouchers built (F9.1, 2026-12-21); rider rewards and referrals not built. Amends ADR-028 (ledger entries). Pulls promos from F8.5 into Phase 1 (merchant paid placement stays Phase 2). Spec: `docs/superpowers/specs/2026-12-07-rewards-ratings-design.md`.

Norte earns 12% of the delivery fee (about ₱6.60 on ₱55), so rewards are small and run on a **monthly budget set by ops**.

- **Customers:**
  - welcome ₱20 off the first 2 errands;
  - come back ₱10 off within 7 days of a delivery;
  - every 10th counted errand free delivery (up to ₱60);
  - refer a friend ₱20 each;
  - ops promo codes for Facebook.
  One reward per errand, best applied by the server; discounts come off the delivery fee only.
- **Riders:**
  - every 20 counted jobs, the next 3 jobs have no commission;
  - 15 counted jobs a week (Mon–Sun, Asia/Manila) earns ₱50 credit;
  - a rider referral code/QR (₱20 per referred customer's first counted errand, including when that rider delivers it, at most 10 a month);
  - ~~suki priority in the picker (3+ counted errands, or signed up with the rider's code)~~ — replaced by ADR-045 (2026-12-14): the customer saves a suki after 3 errands; the list stays nearest first;
  - "Top rider" badge (ADR-040).
- **The rider is made whole** for a customer discount with `promo` credit (new ledger entries `promo`, `bonus`, `commission_waived`). Commission is still 12% of the full fee. Promo and bonus credit is tracked apart from top-ups so it can be **cashed out later** when payouts exist. It counts as available credit now. Riders see "₱35 cash + ₱20 credit" before accepting.
- **Lifecycle:** the quote previews a reward; the `errands_voucher_reserve` trigger reserves it when the errand is created (refused with "Your promo changed, please check the fee again" if it's gone); delivery spends it; cancel releases it.
- **Budget:** issuing commits face value to the month under a lock; expiry releases it. When the budget is used up, no new rewards are issued and promo codes stop; already-issued rewards still work.
- **Counted errands:** a drop-off photo, Pabili goods ≥ ₱50, at most 2 a day per customer–rider pair, and neither side suspended. Set once at settle (`reward_counted`). Only counted errands earn rewards; a discount already promised is honoured.
- All numbers are ops-set and versioned; the client never sends a discount (ADR-016).
- **Confirmed 2026-12-21 (developer):** Norte pays the full discount on every voucher, holiday ones included; riders never share the cost. Ops may run **holiday campaigns** whose promo codes give a percent off the delivery fee, **at most 50%**, with a peso cap. **Every other voucher takes at most 40% of the delivery fee** (welcome, come back, fixed-amount codes, and every 10th, which becomes "40% off, up to ₱60" instead of free delivery). Plan: `docs/superpowers/plans/2026-12-21-customer-vouchers.md`.
- **2026-12-22 (developer):** the welcome stays ₱20 off × 2 orders (a 50% new-user voucher and a spin wheel were considered and dropped). It is shown as a gift box the customer taps open after login; the server still issues it once per phone and account.
- **2026-12-23 (developer):** the welcome is for **new accounts only** (no delivered order yet). A voucher on a cancelled order is given back **only while it is still valid**; one that ran out during the order is not.

## ADR-040 — Ratings and rider fault on cancel cases

**Status:** Accepted (2026-12-07) — part 1 built on `xyp-frontend` 2026-12-14 (migration `20251214090000`, on hosted 2026-12-14; customer → rider card; plan `docs/superpowers/plans/2026-12-14-rider-rating-and-tracker-fixes.md`). Top rider badge, rider fault and the rider → customer card still to build. Spec: `docs/superpowers/specs/2026-12-07-rewards-ratings-design.md`.

- Customer and rider rate each other 1–5 stars after a **delivered** errand, once each, within 7 days, with an optional comment.
- **Blind:** the other side sees only averages; comments are seen by ops only.
- Averages show in the picker after 5 ratings; riders see the customer's average next to the track record (ADR-033).
- **Averages lag a day and round to 0.1** (2026-12-14, rls-reviewer): an average that moved live with an exact count would reveal the stars of the latest rating (average × count = sum). Server tags must match the score's mood (praise 4–5, problems 1–3).
- **"Top rider":** average ≥ 4.7 over the last 30 ratings, at least 20 ratings, and no rider-at-fault cancels in 30 days (all ops-set).
- **Rider fault:** resolving a cancel case also asks "Was this the rider's fault?" (`errand_cancel_cases.rider_at_fault`). Earlier cases count as not at fault.
- Ratings of 2 stars or below go to an ops list; ops decides any action, and nothing is automatic.

## ADR-041 — Real SMS codes: Supabase Send SMS Hook → Semaphore

**Status:** Accepted (2026-12-10) — built (`supabase/functions/send-sms`, F1.1); **off on hosted** until Semaphore has credits and an approved sender name. Implements the Semaphore choice in `OPEN_QUESTIONS.md` #1 / `BLUEPRINT_ALIGNMENT.md` T6.

- Supabase Auth has no Semaphore provider, so Auth's **Send SMS Hook** calls the `send-sms` Edge Function for every real code; the function texts it through Semaphore. Auth still generates, stores, expires and rate-limits the code; the function only delivers it.
- **Test numbers never reach the hook** (Auth uses the fixed code and calls nothing, checked in Auth's `sendPhoneConfirmation`), so CI, e2e, Maestro and hosted test numbers keep working with the hook on.
- **Trust:** the call is a signed Standard Webhook; the function runs with `verify_jwt = false` and refuses anything without a valid signature (401). Secrets can be rotated (`a|b`). The code and the API key are never logged; numbers are masked.
- **Route:** Semaphore's regular `/messages` route by default (1 credit, about ₱0.56 per code, our own text with Auth's code). Semaphore's `/otp` route (2 credits, dedicated OTP route) is opt-in with `SEMAPHORE_ROUTE=otp`; its docs are unclear on the parameter that sets our own code, so the function checks the code Semaphore echoes and reports a mismatch as a failed send.
- **PH mobiles only** (`639XXXXXXXXX`); the app already refuses other numbers. Text: "Norte: your sign-in code is NNNNNN. Never share it, even with Norte staff or riders." (ASCII, one SMS, never starts with "TEST", which Semaphore drops).
- **Failure:** any Semaphore error, a missing key or an unknown setting answers Auth's hook error; the sign-in request fails and the app shows "We couldn't send a code right now".
- **Log mode** (`SMS_HOOK_MODE=log`) prints the code instead of texting it and works only on a local stack; CI uses it to run real Auth → hook → code → verify (`scripts/e2e/sms-hook.mjs`).
- **Later:** a second provider as fallback goes in the same function.

## ADR-042 — App lock: one SMS per phone, then PIN or fingerprint

**Status:** Accepted (2026-12-10) — built on `feat/F1.12-app-lock` (F1.12), not yet tried on a phone. Spec: `docs/superpowers/specs/2026-12-10-app-lock-design.md`. (ADR-041, the Semaphore SMS hook, is on `feat/F1.1-semaphore-sms-hook`.)

- **Why:** each sign-in code costs an SMS (Semaphore). Sessions already last on the phone, so a code is only texted when a phone has no session: sign-up, a new phone, a reinstall, Sign out. The app lock keeps people signed in safely so they don't need Sign out, and protects a lost or shared phone.
- **What:** on a phone with a session, the app asks for a **4-digit PIN** or **fingerprint/face** on every cold start and after **5 minutes** or more in the background. **Riders must set one** before onboarding or Home; **customers are offered it once** after the sign-up steps and can turn it on or off in Account.
- **On the phone only:** the PIN is kept as a salted SHA-256 hash in SecureStore with the wrong-try count, per user. Unlocking never needs signal. The lock is a screen over the app: location sharing and live updates keep running underneath.
- **5 wrong PINs in a row** (counted across restarts) or "Forgot PIN?" signs out **on this phone only** — getting back in costs one SMS. Repeated digits and straight runs (1111, 1234, 0987) are refused. A new SMS sign-in starts the lock over.
- **Session encrypted:** the stored Supabase session is AES-256 encrypted with a key in SecureStore (Supabase's LargeSecureStore pattern); a session saved before this is kept and re-saved encrypted, so updating the app signs nobody out. Web keeps plain storage and has no lock.
- **Numbers:** `PHASE1_BOGO.appLock = { relockAfterMinutes: 5, maxPinAttempts: 5, pinLength: 4 }`.
- **Rejected:** a server flag that a rider set a lock (the server only has the phone's word for it) and a server-checked PIN (unlocking would need signal, and riders work in dead zones; a lockout that survives a reinstall adds nothing because a reinstall already costs an SMS).
- **Limits:** Face ID on iPhone needs a development build (Expo Go has fingerprint and PIN); the "riders must lock" rule is enforced by the app, not the server.

## ADR-043 — One Norte app; the account decides the screens

**Status:** Accepted (2026-12-11) — built on `feat/F1.13-one-app` (F1.13); waiting on `eas init` and a phone check. Supersedes ADR-002. Spec: `docs/superpowers/specs/2026-12-11-one-app-design.md`.

- **One app** for Phase 1: "Norte", `com.norte`, slug and scheme `norte`, one EAS project, one Firebase Android app, one FCM upload. No customer/rider build flavors. Nothing was in a store yet, so the new package id is as cheap as it will ever be; every test phone reinstalls once.
- **Rider side wins, with a switch.** Any `rider_profiles` row, including `draft`, makes the account a rider: it opens on the rider side, the app lock is required and "Turn off" is hidden. Account offers "Switch to ordering" / "Switch to riding"; a rider pending KYC lands on review and can switch to order; customers get "Become a rider". No "cancel rider sign-up" (it would need a new RPC).
- **Remembered side** is on the phone only (AsyncStorage `norte.side.<userId>`), never sent to the server, and survives sign-out. No account without a rider row is ever sent to `/(rider)/*`.
- **Builder rulings that became behaviour:**
  - The side is stored only for accounts with a rider row; `startRider` is in memory until `rider_register` creates the row.
  - A failed rider-standing read with nothing remembered shows a retry; with a remembered side, that side is used after the lock check.
  - Switching to ordering is refused if the rider has an active job, or if going offline or the check fails.
  - Every rider onboarding and review screen offers "Switch to ordering".
  - Sign-out takes an online rider offline first (bounded, about 4 s) before removing the push token. It never waits on going offline, and without signal it still signs the phone out: a sign-out of every device that can't reach the server falls back to this phone only (2026-12-19, `fix/rider-offline-sign-out`). A rider left online sends no location, so they're offered no jobs after 10 minutes and switched offline after 30 (`expire_stale_jobs`).
- **No database change:** no migration, RLS or RPC change, no `profiles.role` change.
- **Limits:** splitting back into two apps later stays possible; the remembered side is not shared across phones.

## ADR-044 — The first open asks: order, or ride

**Status:** Accepted (2026-12-12) — built on `feat/F1.14-welcome` (F1.14), not yet tried on a phone. Amends ADR-043. Spec: `docs/superpowers/specs/2026-12-12-welcome-rider-tabs-chat-design.md`, Part 1.

- **Why:** ADR-043 put both sides in one app, but a new rider still met a customer's app and had to find "Become a rider" in Account.
- **What:** signed out with no choice saved, the app shows "Order something" / "Ride and earn" once. The sign-in page then speaks to that side and has a link to change it.
- **On the phone only** (AsyncStorage `norte.intent`, one per phone): it applies to a sign-in by code, not to an app restart, where the remembered side still decides. While signed in it follows the side in use, so the next sign-in opens what was last used.
- **At sign-in:** "ride" opens the rider side, or starts registration for an account with no rider row (the app lock still comes first). "Order" takes an online rider offline and opens ordering; with an active job, or if the check fails, the rider side opens and says why.
- **Unfinished registration:** "ride" is the one choice that holds across restarts while there is no rider row, so someone who quits at the PIN step carries on. Switching to ordering ends it.
- **Rejected:** a role on the profile (needs a migration, and one person can be both) and asking on every launch.
- **No database change.**

## ADR-045 — Suki: the customer saves a rider after 3 errands and books them directly

**Status:** Accepted (2026-12-14, developer) — built on `xyp-frontend` (F9.5), migration `20251215090000` **on hosted 2026-12-14** (SQL `customer_sukis` 40/40 there first, rolled back). Amends ADR-039 (suki) and extends ADR-027 ("Pick my rider"). Plan: `docs/superpowers/plans/2026-12-14-suki-riders.md`.

- **The customer's choice, unlocked at 3.** After **3 delivered errands** with the same rider, the customer may save that rider as their *suki* (counted errands once F9.4 exists). Nothing is saved, suggested or ranked automatically. At most **10** sukis; removed at any time.
- **Rider suggestions stay by location.** The rider list is nearest first for everyone; a suki keeps its place and only shows a heart and its name. ADR-039's "suki listed first" and the F9.2 "suki priority" reward are dropped, and a rider's referral code no longer makes them a suki.
- **Direct booking** is the normal create + `customer_select_rider`, so every rider check (approved, online, zone, service, float, credit, one job) still runs. If the suki can't take it, the errand waits for a rider and the list shows, with the order kept. Rider-based fares (`rider_store_dropoff`): the list shows the suki's own fee to pick, since it's known only after the errand exists.
- **Names (RA 10173):** customers see a suki's verified short name ("Juan D.": first name + last initial, from `rider_identities`, only while the rider is approved), only for riders they have had (delivered, or accepted and doing their errand now) — never before the rider accepts. The anonymous list for other riders is unchanged. The rider privacy notice must say so (bump `KYC_CONSENT_VERSION`).
- **No nickname** (developer, 2026-12-14; built then removed by `20251216090000`): a suki shows only their verified short name. Removing a suki is behind a press-and-hold on its card. **Changed 2026-12-29:** each card in Your suki has a visible bin button instead, which still asks before removing (customer screen audit, finding 15).
- **Availability** of a suki is a word only (available / on a job / offline), never a position.
- **The rider** sees "Your suki customer" on that customer's **open** errands only (not on finished ones, so a later removal can't show who removed them).
- **Rejected:** automatic suki at 3 errands (the customer decides); a private nickname for a suki (dropped by the developer; the short name is enough); a combined "create and pick" RPC (it would copy `customer_select_rider`'s checks).

## ADR-046 — Tips are not recorded at settlement

**Status:** Accepted (2026-12-16, developer), migration `20251219090000` (on hosted 2026-12-17).

- The rider's settle screen no longer asks for a tip, and `rider_settle_errand` records `tip_centavos = 0` whatever the app sends (older apps still settle).
- **Why:** only the rider typed the tip and the customer never confirmed it, so a rider could log the customer's change as a tip. It only fed the rider's own earnings line and added a field to the busiest screen.
- Cash above the amount due is recorded as change. What the customer tells the rider to keep stays between them, off Norte's records.
- **Rejected:** a tip limit set by ops (still unconfirmed by the customer); a customer-confirmed tip (a new flow for little gain in the pilot).

## ADR-047 — GitHub Actions runs only by hand

**Status:** Accepted (2026-12-19, developer). Changes ADR-034's "HTTP flows on every PR" and its nightly schedule.

- `ci.yml` and `nightly-e2e.yml` trigger only on `workflow_dispatch`: no runs on PRs, pushes to `main`/`staging`, or a schedule.
- Before a PR, run `pnpm verify` (typecheck, lint, check-tests against `origin/staging`, unit tests, fare fixture, Edge Function tests), plus `pnpm test:db:hosted` when SQL changes. The PR template asks for it.
- **Why:** the repo is private on GitHub Free (2,000 Actions minutes a month). In December ~170 CI runs (three billed jobs each) and ~30 e2e runs used all of it by the 16th; further minutes are billed. No branch rule requires CI, so merges are not blocked.
- `pnpm verify` also builds the admin (`next build`) and bundles the app for Android (`expo export`), since nothing else checks a build before merge (2026-12-19, `pnpm build:check`).
- **Cost:** the e2e flows, races and device tests no longer run unless someone starts them, and nothing checks a PR if the author skips `pnpm verify`. Start CI by hand for risky changes, or put the triggers back when the repo goes public or gets more minutes.
- **Rejected:** keeping CI on PRs only (still ~6–8 min per push); a self-hosted runner (a machine to keep up).

## ADR-048 — A Padeliver can't be given back once the rider heads to the pickup

**Status:** Accepted (2026-12-19, developer), migration `20251223090000` (on hosted 2026-12-19).

- `rider_release_errand` accepts only `confirmed`. After "Head to pickup" (`picking_up`) the rider sees "Contact Norte" and ops cancels (`admin_cancel_errand`), as for a Pabili once shopping starts.
- `expire_stale_jobs` gives back only `confirmed` jobs after 30 minutes. A `picking_up` job with no status change for 2 hours is flagged "Stuck" on the admin Errands page (`STUCK_JOB_STATUSES`).
- **Why:** the server can't tell whether the parcel is already in hand while heading to the pickup. A rider holding it could give the job back, and the next rider would find nothing at the seller.
- **Cost:** a rider who can't make it after tapping "Head to pickup" (a flat tire on the way) must contact Norte instead of giving the job back.
- **Known gap (from before this change):** an ops cancel opens a "to settle" case only for a Pabili being shopped or delivered (`release_errand_float_on_cancel`). Cancelling a Padeliver in `picking_up` or `in_transit` records nothing about a parcel that may be with the rider; ops followed it up by phone. **Closed by ADR-049** (`20251225090000`): such a cancel now opens a parcel case.
- **Rejected:** a pickup photo alone (a rider who skips it can still give the job back); allowing it with an ops alert (ops follows up after the parcel is already lost track of); a 15-minute window (a guess at how close the seller is).

## ADR-049 — A cancelled Padeliver after pickup opens a parcel case

**Status:** Accepted (2026-12-19, developer), migration `20251225090000` (on hosted 2026-12-19). Closes the "Known gap" in ADR-048.

- When ops cancels a Padeliver in `picking_up` or `in_transit` (`admin_cancel_errand`), `release_errand_float_on_cancel` opens a "to settle" case of kind `parcel` in `errand_cancel_cases`. A Padeliver cancelled earlier (`confirmed` or before) opens none.
- The case is about **custody only**: no amounts, and the rider's declared cash is not touched (a Padeliver needs no rider cash; the delivery fee was never collected). Ops closes it with where the parcel ended up: returned to the seller, delivered to the customer, or never picked up. The "customer's fault" answer (F1.2) is asked as for a goods case.
- It reuses `errand_cancel_cases` with a `kind` column (`goods` | `parcel`), so it shows on the same admin "To settle" list and closes through the same `admin_resolve_cancel_case`, which refuses the other kind's outcomes. One table check ties `cancelled_from`, `outcome` and the amount columns to the kind.
- **Why:** with ADR-048 an ops cancel is the only way out of a Padeliver pickup, and nothing recorded that the parcel may still be with the rider.
- **Rejected:** recording money on a parcel case (a delivery fee owed, a fee for the trip made): no money changed hands, and who would pay what is a separate decision; a separate `errand_parcel_cases` table (a second list and resolve RPC for the same ops job).

## ADR-050 — A handoff code only on high-value orders

**Status:** Accepted (2026-12-20, developer), migration `20251228090000` (on hosted 2026-12-20; ops amount blank until the app build ships). Spec: `docs/superpowers/specs/2026-12-19-pabili-flow-v3-design.md`, amended 2026-12-20.

- Every errand gets a random 4-digit code at creation (`errand_handoff_codes`, readable by its customer only, never by the rider or in a push). It is **asked for only on a rider-fronted Pabili whose receipt goods reach `payment_settings.handoff_code_min_goods_centavos`**, an amount ops sets in Settings. Blank (the default) = never.
- On such an order the rider types the code at the door; the server checks it (`rider_check_handoff_code`) and `rider_settle_errand` refuses without a checked code. 5 wrong tries lock it. After 5 minutes at the drop-off (or a locked code) the rider can use "Can't get the code?": left with someone (completes, ops reviews), customer not here or customer refused (ops reviews). Reviews show in web-admin Errands → Handoffs. A locked code still waits the 5 minutes, and on such an order a "Pin was wrong" report does not lift the 200 m arrival check, so neither is a shortcut past the code (rls-reviewer, 2026-12-20).
- Every other drop-off is "I'm here" (ADR-051), the drop-off photo and a swipe, as before.
- **Why:** the user wanted the drop-off as simple as Angkas or Maxim ("photo + GPS"), with the code kept where a dispute costs the most: the rider's own cash on a large receipt. Asking on every errand slowed every handoff for little risk.
- **Rejected:** a code on every errand (2026-12-19 decision, replaced); an on/off switch for all orders; checking the code on the rider's phone (a 4-digit hash is cracked at once).

## ADR-051 — "I'm here" within 200 m of the drop-off

**Status:** Accepted (2026-12-19, developer), migration `20251228090000` (on hosted 2026-12-20).

- On the way to the door the rider taps "I'm here" (`rider_arrive_dropoff`). The server records the time and point and refuses beyond **200 m** of the drop-off pin (`PHASE1_BOGO.dropoffArrivalMeters`), unless the errand has no pin or the rider reported the drop-off pin wrong. It pushes `rider_arrived` to the customer, whose tracker shows "Your rider is here" with what to pay (and the code on a high-value order).
- The receipt also records where the rider bought the items (`errands.purchase_point`, from the phone at that moment), for disputes only; it never changes the fee (ADR-037).
- No new errand status: arrival is a column on `errands`, so the status rules and their tests are unchanged.

## ADR-052 — Every PR goes to staging; main takes PRs from staging only

**Status:** Accepted (2026-12-23, developer).

- Feature, fix and docs branches start from `origin/staging` and open their PR with `--base staging`.
- `main` takes only a PR whose head is `staging`, opened when what is on staging is ready to release.
- Hosted migrations are pushed (`npx supabase db push --linked`) from what is merged on `staging`, after `pnpm test:db:hosted`, as before.
- **Why:** staging is where both developers' work meets and is checked together (the nightly e2e already tests `staging`). On 2026-12-23 audit fixes #93 and #94 were merged straight into `main`, so `main` moved ahead of `staging` by 9 commits.
- **Catch-up:** one `main` → `staging` PR brings those 9 commits into staging; after it, `staging` is always ahead of or equal to `main`.
- **Rejected:** branch protection on `main` (worth adding later; GitHub Free on a private repo doesn't enforce it).

## ADR-053 — Rider commission top-ups through Xendit

**Status:** Provider superseded by ADR-066 (PayMongo), 2026-12-28; the rules below (server-confirmed credit, exactly once, fee absorbed, reconciliation) still apply. Accepted (decided by Rendyll 2026-12-23), migrations `20260104090000`–`20260104110000` (not on hosted yet). Spec: `docs/superpowers/specs/2026-12-23-xendit-topups-design.md`. Extends ADR-004 (Xendit) and ADR-028 (prepaid commission credit).

- A rider can pay for commission credit with GCash through Xendit (Payments API v3). Credit is added **only after Norte's server has fetched the payment from Xendit** and checked status, amount, currency and our reference id; a notification's own values are never trusted. A mismatch goes to `review` for ops.
- **Exactly once:** the existing unique index (one `topup` ledger row per top-up) plus a row lock in `xendit_settle_topup`. Duplicate, late or replayed notifications, and the webhook racing the sweep, credit once. A payment reported paid after Norte marked it expired or cancelled is still credited.
- Three Edge Functions hold every Xendit call and secret: `xendit-topup`, `xendit-webhook` and `xendit-reconcile` (a 10-minute sweep for missed notifications and a daily 03:00 Manila reconciliation of Xendit's transactions against the ledger).
- **Norte absorbs the Xendit fee:** credit = the amount requested; the fee is recorded per payment (`fee_centavos`) and never deducted.
- **Manual GCash stays as a fallback ops can switch off.** Approving one now takes the amount ops sees in Norte's GCash history, which must equal the rider's (the 2026-12-21 audit: the credit was whatever the rider typed).
- Off by default (`payment_settings.xendit_topups_enabled`); test mode until Xendit approves Norte's business account.
- **Rejected:** notifications straight into a database function (the token would live in the database, and the database can't call Xendit inside the crediting transaction); polling only (slower; kept as the sweep).

## ADR-054 — Account deletion from the app

**Status:** Accepted (decided by Rendyll 2026-12-25), migration `20260106090000` and Edge Function `delete-account` on hosted 2026-12-25. Amends ADR-018's "ops suspends instead of deleting" for a person deleting their own account.

- A customer or rider deletes their account in the app (Account → Delete account, type DELETE). Google Play and the App Store require it.
- **Immediate**, no cooling-off period.
- **Anonymised in place, never hard-deleted:** 31 foreign keys point at `profiles` with `on delete restrict`, and errands, chat, settlements and the credit ledger are Norte's records. The profile becomes "Deleted account" with no phone and `deleted_at` set; places, push tokens, unsent pushes and sukis are deleted; issued vouchers are voided. The auth user is soft-deleted (phone obfuscated, so the number can sign up again as a new account; every session ends).
- **Refused while money or goods are open:** a customer with an order in progress; a rider with a job in progress, a top-up pending or in review (or a Xendit payment that ended in the last 25 hours, which could still be paid late), or credit other than zero; either side of an open to-settle case or handoff review (ops may need to reach them); *2026-12-28 (`20260119090000`, audit §2 #3):* a customer ops put on hold (`customer_on_hold`: "Contact Norte support"), so a suspension can't be shed by deleting and signing up again with the same number; ops reinstate first to let them delete. Credit is never written off: ops refunds and zeroes it (Riders → Adjust) first.
- **A rider's ID, licence and plate claims stay** (ADR-018), so deleting can't be used to escape a suspension; ops can release them. KYC rows stay for 12 months from `deleted_at` (`PHASE1_BOGO.kycRetentionMonthsAfterDeactivation`); the purge job is built (F1.16, ADR-055, `20260108090000`).
- A deleted account is suspended on both sides, can't be reinstated or renamed, and can't start new business: a trigger on new errands, rider assignment, top-ups, saved places and push tokens reads the profile `for share`, so a write racing the deletion either lands first (and the deletion refuses) or fails. An access token still valid for up to an hour can do nothing new.
- **Rejected:** a 7-day grace period (a scheduled job and a pending state for little gain at pilot size); deleting the auth user outright (blocked by the restrict foreign keys, and it would free the rider's ID numbers); forfeiting leftover credit.

## ADR-055 — KYC retention: what "deactivated" means and what is removed

**Status:** Accepted (decided by Rendyll 2026-12-25), migration `20260108090000` (F1.16). Makes PHASE1_LOCKED's "KYC images kept 12 months after deactivation" concrete.

- **Deactivated** = the account was deleted (`profiles.deleted_at`, ADR-054), or the rider has been **suspended or rejected with no KYC change for 12 months** (their latest `rider_kyc_events` row, else `rider_profiles.updated_at`). Approved, pending and resubmit riders keep everything.
- **Removed 12 months later** (`PHASE1_BOGO.kycRetentionMonthsAfterDeactivation`): every file in the rider's `kyc-documents` folder (earlier re-uploads too) and the typed details — `rider_kyc_documents`, `rider_identities` (name, birthdate, ID number), `rider_vehicle_details` (plate, OR/CR, licence).
- **Kept:** `rider_unique_claims` (ADR-018: the same ID or plate can't open a new rider account unless ops releases it; the claim holds the normalised number), the `rider_kyc_events` audit trail (a `kyc_purged` event is added) and the `rider_profiles` row with `kyc_purged_at`.
- A purged rider can't be approved until they resubmit (approval runs `rider_assert_kyc_complete`). Their display name, copied from the verified ID, becomes "Rider"; ops sees "KYC removed …" on the Riders page and a `kyc_purged` row in the history.
- **How:** cron `kyc-purge` (03:47 Manila) posts `{"job":"kyc"}` to the `purge-photos` Edge Function with the F7.7 secret. Per rider, `kyc_purge_begin` re-checks under a lock, **freezes** the rider (no status change or KYC save for up to 15 minutes) and returns the files in their folder at that moment; the function removes them through the Storage API, then `kyc_purge_finish` deletes the rows only once the folder is empty and lifts the freeze. Without the freeze, a rider re-uploading or ops reinstating them mid-run could be left with rows pointing at deleted photos.
- **Draft riders are not purged** (a rider who uploaded and never submitted keeps their files); revisit if abandoned drafts pile up.
- **Rejected:** photos only (the typed ID number and birthdate would stay forever); also purging approved riders inactive for 12 months (a returning rider would have to redo KYC).

## ADR-056 — Background rider location on Android while online

**Status:** Accepted (decided by Rendyll 2026-12-25), F5.3. Supersedes the pilot's "foreground only" rule in PHASE1_LOCKED and BLUEPRINT_ALIGNMENT T1.

- **Why:** with foreground-only GPS a rider had to keep Norte on screen; switching apps or locking the phone stopped updates, and after `riderLocationMaxAgeMinutes` (10) matching and the customer map dropped them.
- **What:** while an approved rider is **online on Android** and has allowed **"Allow all the time"**, an Android foreground service (`expo-location` + `expo-task-manager`, task `norte-rider-location`) keeps sending their position with the app in the background, the phone locked or Norte swiped away. Android shows a "Norte: you're online" notification. Fixes go through the same `shouldPushFix` rules as the foreground watcher (15 s rate limit, ~60 s heartbeat, no vague fixes or jumps), so the write rate (docs/SCALABILITY.md) doesn't change.
- **Stops** when the rider goes offline (`setRiderOnline`, once the server agreed: the toggle, switching side, signing out), when the session is gone (sign-out, lost session), and when `rider_update_location` answers that they aren't online any more (another phone, ops, server timeout, account deleted).
- **Restarts by Android:** the task is defined in the app entry (`apps/mobile/index.js`), so it runs when Android restarts the app only for the service. After a **reboot or app update** Android restores the task without its notification; the task then stops itself (`headlessMayContinue`: no lease from an open app on this build, or the phone was up for less time than since the lease), and the app restarts it properly when the rider opens Norte.
- The app re-checks on every return to the foreground, so a service that couldn't start (Android refuses to start one from the background) or stopped itself is started again, and its errors (e.g. outside Bogo) show on rider Home.
- **Refused permission:** the rider can still go online; the foreground watcher works while the app is open, as before, and rider Home keeps offering the setting. The offer card is Google Play's prominent disclosure (what is collected, and that it is collected with the app closed) shown before the system prompt.
- **iOS:** foreground only for the pilot.
- **Costs:** Google Play background-location declaration + video before the store listing; a development or store build (Expo Go has no background services); a little more battery while online.
- **Rejected:** requiring the permission to go online (riders who refuse couldn't work); foreground only with a reminder push (riders still tied to the screen).

## ADR-057 — Production builds and over-the-air updates

**Status:** Accepted (Rendyll asked for it 2026-12-25).

- **EAS Update** (`expo-updates`): JS, styling and asset fixes reach installed apps without a store release. Values from
  `eas update:configure` (`updates.url` for project `448754fa-…`, runtime version policy **`appVersion`**).
- **Channels = profile names:** `development`, `preview`, `production`; test an update on `preview` before
  `production`.
- **`production` build profile:** Play Store app bundle, EAS environment `production`, version codes kept by EAS
  (`appVersionSource: remote`, `autoIncrement`).
- **Native changes** (new native module, permission, config plugin, SDK) need a new build **and** a `version` bump, so
  an update never reaches a build without the native code it needs. Pinned by `apps/mobile/src/lib/release-config.test.ts`.
- **Rejected:** `fingerprint` runtime policy (automatic, but a harder-to-explain rule for a two-person team);
  blocking app start until an update downloads (slower and riskier launches).

## ADR-058 — Crash reporting with Sentry, scrubbed

**Status:** Accepted (Rendyll chose Sentry, crashes plus 10% performance, 2026-12-25).

- **Sentry** (`@sentry/react-native`, project `norte-wv/norte-mobile`) for the Norte app. Started first in
  `apps/mobile/index.js`, before the background location task, so headless crashes are caught too.
- **What is sent:** every crash and reported error, plus traces for **10%** of screen loads and network calls
  (`TRACES_SAMPLE_RATE`). Environment = the EAS Update channel. Off in prototype mode.
- **What is never sent:** no user, `sendDefaultPii: false`, no screenshots, view dumps, session replays, profiling or
  feedback widget. `apps/mobile/src/lib/crash-scrub.ts` runs on every event, transaction and breadcrumb: drops
  query strings and request bodies/headers, redacts PH mobiles, emails, JWT/bearer tokens and GPS-precision
  coordinates, and replaces personal keys (`phone`, `name`, `lat`, `address`, …). Pinned by
  `crash-scrub.test.ts` and `crash-reporting-config.test.ts`.
- **Secrets:** the DSN is a public client key and is committed. `SENTRY_AUTH_TOKEN` (source map upload) is an EAS
  environment variable only. Release builds fail their upload step without it, so set it before the first
  `preview` or `production` build.
- **Data location:** Sentry's US region. The privacy notice must name crash reports before the public launch
  (`docs/COMPLIANCE.md`).
- **Rejected:** EAS Observe (paid, newer), no crash reporting (riders' crashes would go unseen).

## ADR-059 — Admin site on Vercel; repository public

**Status:** Accepted (Rendyll, 2026-12-26).

- **Web-admin is hosted on Vercel**, project `norte-admin` in the Norte team (account norte.support), at
  https://norte-admin-weld.vercel.app. Root `apps/web-admin`, functions in `hnd1` (Tokyo) next to the Supabase
  project (`ap-northeast-1`). **Production deploys from `main`** (ADR-052: `main` only moves by a `staging` → `main`
  PR); other branches get protected preview links.
- **Secrets:** `SUPABASE_SERVICE_ROLE_KEY` is a sensitive Vercel variable entered by a developer, never in the repo
  or seen by an agent. The URL and anon key are public. `/pay/return` stays public for riders coming back from GCash.
- **The GitHub repository `devsdotio/norte` is public** so the free Hobby plan can link it (Hobby refuses private
  organization repos). Checked before linking: no secret keys in any commit; only public identifiers (Sentry DSN,
  `google-services.json`, Supabase anon key). From now on a leaked secret in a commit is public at once: secrets go in
  Supabase, EAS and Vercel only, and a committed secret must be rotated, not just deleted.
- **Hobby is non-commercial.** Move the team to **Pro** (or make the repo private again on Pro) before real riders
  pay through the pilot.
- **Not chosen:** Vercel Pro now (deferred to before the paid pilot), deploying from a local CLI (no automatic deploys).

## ADR-060 — Admin Monitoring page reads its sources live

**Status:** Accepted (Rendyll, 2026-12-26).

- **What:** a web-admin **Monitoring** page (F7.8) for ops: app crashes and errors from Sentry, the database's
  scheduled jobs, push notifications, the Xendit checks and the database's calls to Edge Functions, in plain sentences.
- **Accuracy rule:** every number is read from its source on each visit (`force-dynamic`, `cache: "no-store"`), with
  its time window and read time on the page. Nothing is copied or stored in between. A source that can't be read, or
  sends data the page can't check, shows an error, never a 0 or a partial total. Sentry events are the sum of its hourly
  24-hour stats; "people affected" is Sentry's all-time count and says so.
- **Sources:** Sentry's organization issues API with a **read-only** token (`SENTRY_API_TOKEN`, server-only in Vercel;
  the EAS upload token can't read). The database through one service-role RPC, `admin_monitoring_snapshot()`, after
  `assertAdmin()`. No recipient ids, payloads, headers or bodies; messages keep their first line with tokens masked.
- **Not included:** raw Edge Function logs (`send-sms`, `kyc-upload`, `delete-account`…). Reading them needs a Supabase
  account-wide access token, too powerful for a website; the page links to each function's logs in Supabase instead.
- **Housekeeping:** pg_cron keeps every run forever; `cron-history-purge` keeps 14 days.

## ADR-061 — The admin is flat; soft 3D stays in the mobile app

**Status:** Proposed (asked for by torresypther 2026-12-24; Rendyll to confirm). Changes the web-admin part of the soft-3D look in `docs/PRODUCT.md` → Brand. The mobile app is unchanged.

- Web-admin uses no bevels, sheens, blur or drop shadows. Surfaces are a solid colour with one hairline edge (`shadow-rim`); text boxes have a darker edge (`border-field`, about 3:1).
- `uiDepth` and `uiSheen` stay in `@norte/shared` for the mobile app. `apps/web-admin/tailwind.config.ts` no longer reads them.
- **Why:** ops staff read dense tables all day; depth on every control made buttons, labels and panels look equally important.
- **Rejected:** removing the depth tokens from `@norte/shared` (it would restyle the mobile app).

## ADR-062 — Admin pages: tabs for lists, a sheet for details, a dialog for every change

**Status:** Proposed (asked for by torresypther 2026-12-26; Rendyll to confirm). Web-admin only; still flat (ADR-061). No RPC, migration or permission changed.

- **Sheet** (from the right): everything about one row. Clicking anywhere on the row opens it. It starts with two or three key facts in large type (`KeyFacts`), then icon-labelled lines. Colour marks only what needs a second look.
- **Dialog:** every update, confirmation and review before a decision. It stays open with the reason when the server refuses, saves once on a double click, and closes with a short message when it worked. Nothing is typed inside a table row any more. Reinstating a customer or rider is now confirmed too.
- **Tabs** (`?tab=`) split pages that had many lists: Errands, Top-ups, Promos. A tab with waiting rows shows the count.
- **Icons and pills:** each status, vehicle, service and category has one icon (`components/ui/icons.ts`), so a pill never relies on colour alone.
- Built on the browser's own `<dialog>` in `components/ui/modal.tsx`; no new dependency.
- **Rejected:** a dialog or table library (the browser covers it); a page per record (loses the place in the list).

## ADR-063 — Admin finance is a monthly view worked out from the ledger, with void-only expenses

**Status:** Proposed (approved by torresypther 2026-12-24; Rendyll to confirm). Feature F7.9, migration `20260110090000`.

- Income, voucher cost and Xendit fees are worked out from existing records each time (`admin_finance_months`); nobody retypes them and no monthly totals are stored. What each number means: `docs/PAYMENTS.md` → Monthly finance.
- Other costs are typed in by an admin (`business_expenses`). A mistake is voided with a reason and stays in the list; expenses are never edited or deleted.
- Every admin sees and edits finances; each entry and void records the admin.
- **Rejected:** a double-entry ledger (more than a pilot needs, and it duplicates `rider_credit_ledger`); adding rows up in the page (downloads six months of ledger on each visit).

## ADR-064 — The rider credit screen is flat, the first mobile screen to leave soft 3D

**Status:** Proposed (asked for by torresypther 2026-12-26; Rendyll to confirm). Narrows ADR-061, which kept soft 3D for the whole mobile app. Every other mobile screen is unchanged.

- A screen wrapped in the kit's `<Flat>` draws solid fills and one hairline edge: no bevel, sheen, shadow or press tilt. Text boxes get a darker edge (about 3:1). Brand colours, type and corners stay.
- The credit screen has three tabs (Add credit, Top-ups, History). A row opens its details in the kit's new bottom `Sheet`; success shows in the new `Toast`; failures stay beside the action.
- **Why:** the same reasons as the admin; money, status and the one main button should stand out, not every surface.
- **Rejected:** setting the depth tokens to "none" (restyles every mobile screen at once); a separate set of flat components (two kits to keep in step).
- **Then:** the rest of the app follows in ADR-065, which also removes the `<Flat>` wrapper.

## ADR-065 — The mobile app is flat on both sides; only sign-in keeps soft 3D

**Status:** Proposed (asked for by torresypther 2026-12-26; Rendyll to confirm). Replaces the "soft 3D stays in the mobile app" part of ADR-061 and widens ADR-064 to every customer and rider screen.

- Surfaces are a solid colour. A white surface has one hairline: the kit's `edge` token, or its own border. No bevel, sheen, shadow or press tilt; a pressed control still sinks a little. Text boxes have a darker edge (about 3:1).
- Flat is how the kit draws, not an option. The `<Flat>` wrapper of ADR-064 is gone.
- The sign-in screens (`(auth)`: `auth-shell`, `ui.tsx`, `side-choice`, the dark `otp-field`) keep the soft look, and are the only users of `depth` and `sheen`. They were not part of the request.
- **Amended 2026-12-30** (asked for by torresypther): sign-in is flat too, with the Norte pigeon peeking over the form. The tilted paper cards stay, without their shadow. The app no longer uses `uiDepth` or `uiSheen`; the tokens stay in `@norte/shared` for the web admin.
- **Rejected:** wrapping each screen in `<Flat>` (two looks to keep in step, and a new screen could forget it); setting the depth tokens to "none" in `@norte/shared` (changes sign-in too and leaves dead styles behind).

## ADR-066 — PayMongo replaces Xendit for online payments

**Status:** Accepted (decided by Rendyll 2026-12-28). Migration `20260111090000_paymongo_topups.sql`. Supersedes ADR-004's choice of provider and ADR-053's Xendit parts.

- **PayMongo Checkout Sessions** for rider commission top-ups (F6.3), and for customer prefunds (F6.2) when they are built. Riders pay with **GCash, Maya or QR Ph**; no cards, so no chargebacks weeks after the credit was used.
- **Norte absorbs PayMongo's fee**, as with Xendit: the rider pays exactly the top-up and gets that much credit; the fee (amount − net amount) is recorded per payment (`fee_centavos`) and shows on the Finance page. No `pass_on_fees`.
- **ADR-053's rules stay:** credit only after Norte's server fetched the checkout from PayMongo and its reference, PHP and amount match (`payment_settle_topup`, the only credit path); one ledger row per top-up; a webhook inbox deduplicated by PayMongo's event id; a 10-minute sweep and a 03:00 Manila daily check.
- Three Edge Functions hold every PayMongo call and secret: `paymongo-topup` (as the rider), `paymongo-webhook` (`checkout_session.payment.paid`; `Paymongo-Signature` HMAC-SHA256 checked on the raw body in constant time, `te` in test mode and `li` in live mode, stale timestamps refused) and `paymongo-reconcile`. Secrets: `PAYMONGO_SECRET_KEY`, `PAYMONGO_MODE`, `PAYMONGO_WEBHOOK_SECRET`, plus the existing `TOPUP_RETURN_BASE_URL` and `RECONCILE_SECRET`.
- **A PayMongo session never expires on its own.** Norte keeps its own expiry (`online_payment_expiry_minutes`); the sweep expires a session at PayMongo once that passes or the row is cancelled, and records `provider_closed_at` when PayMongo confirms it can take no more payment. Until then a payment is still credited, and account deletion waits.
- **Provider-neutral names** in the database (`provider_payment_id`, `payment_settle_topup`, `payment_reconciliation_*`, `online_topups_enabled`, …) so another switch would not rename everything again. Xendit's functions, client and fixtures are deleted; its rows (test mode only) stay as history with `method = 'xendit'`.
- Online top-ups are switched **off** by the migration until ops sets the PayMongo secrets and webhook.
- **Never credit what PayMongo can't confirm:** a payment refunded before it was credited goes to review (flag `refunded`, close only); a session PayMongo answers 404 for is closed as expired with an `unknown_at_provider` finding, so the sweep and account deletion stop waiting; a session marked paid whose payment can't be read is reported (`paid_not_credited`), never credited; a payment still "in progress" a day after Norte's expiry is reported as a sweep error.
- **Rejected:** keeping Xendit as a switchable backup (two providers to keep working and test, for no pilot need); PayMongo Payment Intents built by hand (Checkout gives the GCash, Maya and QR Ph pages for free); trusting the webhook's own copy of the payment (the session is always fetched).

## ADR-067 — Live updates through private Broadcast, one channel per user

**Status:** Accepted (Rendyll asked for the fix, 2026-12-28, after the load test). Migration `20260112090000_realtime_user_broadcast.sql`.

- **Why:** the 2026-12-28 load test (`scripts/loadtest/README.md`) showed order updates through `postgres_changes` failing under load: only 93 of 300 customers could join, with "Too many database timeouts". `postgres_changes` checks every subscriber against RLS on every change; Supabase recommends Broadcast at scale.
- **How:** triggers on `errands` and `errand_messages` call `realtime.send` on the private topic `user:<uid>` of each person concerned: the customer, the rider, and the rider an errand was taken from (which `postgres_changes` never told); the sender and recipient of a message. Events are `errand` and `message` and carry `{errand_id}` only, never row data: the app re-reads through its normal selects, so RLS stays the only gate.
- **Who may join:** a policy on `realtime.messages` lets a signed-in user join only their own topic and see only its rows. Nobody can send (no insert policy).
- **App:** one shared channel per signed-in user (`apps/mobile/src/lib/live-updates.ts`) instead of one per screen; `useLiveErrands` and `useLiveMessages` keep their signatures and filter events by errand id. They still reload on reconnect, on return to the foreground, and poll where they did.
- **A live update never fails a write:** `realtime_notify_users` swallows Realtime errors with a warning.
- **Transition:** `errands` and `errand_messages` stay in the `supabase_realtime` publication until every installed app uses Broadcast; a later migration removes them.
- **Rejected:** keeping `postgres_changes` and only upgrading to Pro (raises the connection cap, not the per-change RLS cost); public Broadcast topics (anyone who guessed an id could listen).

## ADR-068 — App status (minimum version + outage notice) from Vercel Global Config

**Status:** Accepted (Rendyll chose the Vercel dashboard, 2026-12-29). Design `docs/superpowers/specs/2026-12-29-app-status-design.md`.

- **Why:** old builds could not be made to update when a database change breaks them, and during a Supabase outage the app only said "can't connect". Both need a source that still answers while Supabase is down.
- **How:** one Global Config item `appStatus` (`minAppVersion`, optional `notice` with `level` outage/info, `message`, `riderMessage`), edited in the Vercel dashboard with no deploy. The admin route `GET /api/app-status` reads it, sanitises it with `parseAppStatus` (`@norte/shared`), and serves it CDN-cached for 30 s; it is public, uses no Supabase and is left out of `middleware.ts`. The app asks on open and on return to the foreground, at most once a minute, 5 s timeout (`PHASE1_BOGO.appStatus*`): below the minimum it shows "Update Norte to keep using it"; a notice shows as a banner on every screen.
- **Never blocks by itself:** an unreachable route, a missing item, bad JSON or a version that isn't `x.y.z` all mean "nothing to show". An unknown app version never blocks. A valid but wrong minimum (`1.0.0` for `0.1.0`) does block every phone until it is set back, so the runbook asks to check it against the Play Store first. The update screen sits over the app like the lock screen, so the open screens stay mounted underneath.
- **Rejected:** a JSON file in the repo (every change is a deploy to `main`, breaking the staging rule during an outage, ADR-052); the Expo update channel (a notice would be an app update, seen only after download); a table in Supabase (down exactly when it is needed).

---

## ADR-069 — Pasakay (tricycle + motorcycle rides) in v1, switched off per zone until permits

**Status:** Proposed — needs both developers. Design `docs/superpowers/specs/2026-12-30-pasakay-design.md`. Would change `AGENTS.md` rule 6, `BLUEPRINT_ALIGNMENT.md` K3, `PHASE1_LOCKED.md` (Phase 1 services) and `PRODUCT.md` (Phase 2 line) (all edited or noted on the same branch, so they take effect only if this merges).

- **Why:** Norte can carry passengers as well as run errands: drivers get bookings and fewer empty return trips, and Norte takes commission from the same prepaid rider credit. Rides have to be legal before they are live, so the code ships switched off.
- **Approach (A):** rides are their own job type, a `rides` table plugged into the shared offers, proofs and credit ledger as `job_kind = 'ride'` (`MODULES.md`). **Rejected:** rides as a third errand kind (every float, receipt, budget and seller-proof rule would need a "not for rides" exception); a separate module with its own offers and credit (duplicates what exists).
- **Switches:** one per zone and ride type (`tricycle`, `motorcycle`), off by default. No type switches on without a ride fare for that zone; motorcycle also needs the zone's platform authorisation ticked, which ops do only once it exists.
- **Permits:** on top of identity KYC, each driver uploads the permits for the type, admin reviews each one, and each has an expiry date where the document has one (valid through that day, Manila time). Tricycle: MTOP and franchise town, TODA membership, OR, CR, professional licence, passenger insurance, plus an operator authorisation if they don't own the unit. Motorcycle: LTFRB rider registration, professional licence, OR, CR, spare helmet photo, passenger insurance. Only approved, unexpired permits make a driver eligible; an expired one removes them from that type with no ops step. Errands are unaffected.
- **Fares:** the official fare, entered by ops per zone and ride type from the ordinance (tricycle) or LTFRB circular (motorcycle), append-only, with its source. Tricycle fares are per passenger with an optional special trip for the whole tricycle; one booking holds the tricycle, no pooling. A motorcycle carries one passenger.
- **Discounts:** seniors, PWDs and students get 20% off (RA 9994, RA 10754, RA 11314). The passenger states the category, the driver checks the ID at pickup, and both fare and commission use the discounted fare. The percentage is a setting.
- **Money:** the passenger pays the driver cash. Commission comes from the driver's prepaid credit at a rate set per zone and ride type (default 12%, 0–30%). No float.
- **Dispatch and trip (Part 2):** Fastest rider or Pick my rider; going to pickup, arrived (passenger alerted), boarding PIN, on trip, dropped off; problem reports and ratings.
- **TODA terminal queue (Part 3):** ops create terminals; an online tricycle driver inside the radius joins the queue; a pickup at a terminal is offered to #1 only, then #2 on decline or timeout (whoever declines keeps their place), then nearby drivers if the queue runs out. Leaving the radius, going offline or taking a job drops the driver.
- **Legal gate:** nothing here makes rides legal. Ops switch a type on only after the permits and the lawyer's answers in `LAUNCH_REQUIREMENTS.md` §7 (L7.1–L7.11).
- **Parts:** 1 foundations (switches, permits and admin review, fares, discount and commission settings, shared rules; built, nothing bookable); 2 booking and trip; 3 terminal queue. Each part merges to `staging` switched off, and only after both developers accept this ADR. Migrations reach hosted only after that and after `pnpm test:db:hosted` passes.
