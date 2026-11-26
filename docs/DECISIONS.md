# Architecture decisions

Short ADR log. Change via PR with team agreement.

## ADR-001 — Monorepo (Turborepo + pnpm)

**Status:** Accepted

Single repo for mobile, web-admin, and shared packages. Types and Zod schemas must not diverge.

## ADR-002 — Single mobile app, multiple flavors

**Status:** Accepted

One Expo app (`apps/mobile`) with build flavors for customer vs driver (and env-based bundle IDs). Shared navigation primitives where sensible; role-specific route groups.

## ADR-003 — Maps provider deferred

**Status:** Accepted

Feature code depends on `MapsProvider` in `@sugo/shared`. Pick Google, Mapbox, or hybrid in a future ADR after cost/pilot testing in Bogo.

## ADR-004 — Xendit for payments

**Status:** Accepted

GCash, Maya, QRPh via Xendit. All money movement recorded in Postgres ledger; webhooks idempotent by event ID.

## ADR-005 — Bogo-first geographic config

**Status:** Accepted

Launch in Bogo City. Expand 4th District North Cebu by enabling additional `service_zones`—no per-city app builds.

## ADR-006 — Phase 1 scope boundary

**Status:** Accepted

Phase 1 ships Food, Padala, dispatch, wallet, admin KYC—**not** Sakay/Barkada passenger flows until compliance checklist in `COMPLIANCE.md` is met.

## ADR-007 — Tool-agnostic AI context

**Status:** Accepted

`AGENTS.md` + `docs/` are canonical for humans and all AI tools. Editor-specific rules only point here.