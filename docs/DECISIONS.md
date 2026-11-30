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