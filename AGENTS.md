# Sugo — instructions for humans and coding agents

Read this file first. **`docs/`** is canonical—do not contradict it.

## What we are building

**Sugo** is a **pasabuy + delivery** app for provincial markets (Bogo pilot → 4th District North Cebu).

**Core loop:** Customer creates an errand → **picks a rider** → rider **confirms** → rider **buys (Pabili)** and/or **pickup-only (Padeliver)** → payment per **`docs/PAYMENTS.md`**.

**Phase 1:** Sugo **Pabili**, Sugo **Padeliver**, float limits, rider KYC, admin ops.  
**Phase 2:** Sakay & Barkada (`docs/COMPLIANCE.md`).

## Repo map

| Path | Purpose |
|------|---------|
| `docs/PRODUCT.md` | Vision, tiers, brand |
| `docs/PAYMENTS.md` | Settlement modes & rider float (**read for any money logic**) |
| `docs/PILOT.md` | Bogo MVP scope |
| `docs/FEATURES.md` | Feature IDs |
| `docs/ARCHITECTURE.md` | Stack & errand/float backend |
| `docs/DECISIONS.md` | ADRs |
| `packages/shared` | Enums, `resolveSettlementMode`, Zod errand schemas |

## Non-negotiables

1. Domain types only in **`@sugo/shared`** (`RequestKind`, `SettlementMode`, float helpers).
2. **Three settlement modes** — `rider_fronts_cod`, `customer_prefund_rider`, `customer_paid_seller` (Padeliver).
3. **Float ≠ commission wallet** — separate concepts (ADR-009).
4. Customer **picks** rider; server filters by distance, tier, **available float**.
5. Xendit for prefund/cashless paths; ledger server-side.
6. No Sakay/Barkada in Phase 1 UI.
7. No full merchant menu marketplace in Phase 1 (optional directory is Phase 2 F2.7).

## Workflow

- Branch `feat/Fx.x-…` tied to `docs/FEATURES.md`.
- Payment or product rule changes → update `PAYMENTS.md` or `DECISIONS.md` in the same PR.

## Commands

```bash
pnpm install
pnpm typecheck
```