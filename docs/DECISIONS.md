# Architecture decisions

Short ADR log. Change via PR with team agreement.

## ADR-001 — Monorepo (Turborepo + pnpm)

**Status:** Accepted

Single repo for mobile, web-admin, and shared packages. Types and Zod schemas must not diverge.

## ADR-002 — Single mobile app, multiple flavors

**Status:** Accepted

One Expo app (`apps/mobile`) with build flavors for customer vs rider. Shared navigation where sensible; role-specific route groups.

## ADR-003 — Maps provider deferred

**Status:** Accepted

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

A rider app uploads identity evidence, but a client-declared MIME type and a client-written row are not proof of anything: a client could store a non-image, keep GPS coordinates in EXIF, or point its row at another rider's object. The `kyc-documents` bucket therefore accepts **no client writes**. The rider app posts the capture to the `kyc-upload` Edge Function, which authenticates the JWT (the rider id and storage path are derived from it, never from the request), rejects anything whose bytes are not JPEG/PNG, decodes and re-encodes the pixels to a bounded JPEG (`≤1600 px` long edge, quality 82) — which drops EXIF, GPS and every other capture metadata field — and computes the SHA-256 on the **stored** bytes. It then writes the object and the `rider_kyc_documents` row with the service role, resetting the document's review and returning the rider to `draft`. `authenticated` has no `INSERT`/`UPDATE` on that table any more, so a row always describes a file the server produced.

## ADR-019 — Customer places: landmark-first, saved at sign-up

**Status:** Accepted

Bogo addresses are given as a **barangay plus a landmark**, not a street and number, so a customer's place is stored that way. New customers set one at the end of sign-up (Phone → Code → Location); they may skip it and enter a drop-off on their first errand. Places live in `customer_addresses`, not on `profiles`, because Padeliver drop-offs (F3.1) need more than one place later. GPS is optional: "use my current location" stores a point only when it falls inside an enabled `service_zones` polygon. A point outside every zone is not saved (the customer may be signing up away from home); barangay + landmark are saved without a pin. Writes go through `save_customer_address` (SECURITY DEFINER) so `zone_id` is always derived server-side (ADR-016); clients may read and delete their own rows. A draggable map pin waits for the maps provider choice (ADR-003, F3.1).
