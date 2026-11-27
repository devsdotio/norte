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

Feature code depends on `MapsProvider` in `@sugo/shared`. Pick Google, Mapbox, or hybrid after Bogo pilot.

## ADR-004 — Xendit for payments

**Status:** Accepted

GCash, Maya, QRPh via Xendit for **customer prefund** and cashless delivery fees. Ledger + idempotent webhooks in Postgres.

## ADR-005 — Bogo-first geographic config

**Status:** Accepted

Launch in Bogo City. Expand 4th District via `service_zones`.

## ADR-006 — Phase 1 scope boundary

**Status:** Accepted (amended)

Phase 1 ships **Sugo Pabili**, **Sugo Padeliver**, customer-picked riders, float/settlement rules, admin KYC—**not** Sakay/Barkada until `COMPLIANCE.md` passenger gates pass. **No** full merchant marketplace at launch (`docs/PILOT.md`).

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

**Float is separate from commission wallet.** Tier caps + reserve on rider accept. Defaults in `@sugo/shared`.