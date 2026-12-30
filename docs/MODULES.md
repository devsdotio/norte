# Modular architecture

Norte must add **Sakay**, new settlement rules, zones, and partner APIs without rewriting Pabili. Use **layers**, not a single “god” app folder.

## Layer model

```
┌─────────────────────────────────────────────────┐
│  apps/mobile, apps/web-admin (UI + hooks)        │
├─────────────────────────────────────────────────┤
│  packages/shared — domain, config, Zod, pure fn  │
├─────────────────────────────────────────────────┤
│  packages/<optional> — provider adapters (later) │
├─────────────────────────────────────────────────┤
│  Supabase — data, RLS, Edge Functions (use cases)│
└─────────────────────────────────────────────────┘
```

**Rule:** Business rules live in **shared** (pure) or **Edge Functions** (I/O). UI only orchestrates.

## Module map (current + future)

| Module | `ServiceVertical` / kind | Phase | Shared entry |
|--------|--------------------------|-------|----------------|
| **pabili** | `pabili` | 1 | `RequestKind.Pabili`, settlement in `payments.ts` |
| **padeliver** | `padeliver` | 1 | `RequestKind.Padeliver` |
| **rides** (Pasakay) | `RideType` tricycle / motorcycle; barkada later | 1, off per zone (ADR-069, proposed) — **in progress:** part 1 foundations built, nothing bookable | `rides.ts`, `ride-fares.ts`, `PHASE1_BOGO.ride*`; app screens in `apps/mobile/src/modules/rides/` |
| **zones** | config | 1 | `serviceZoneSchema`, `PHASE1_BOGO` → `zones/bogo.ts` later |
| **stores** | `stores` table (planned, ADR-037) | 1 | Store list + search for Pabili. **Merchant seed:** a later merchant module adds an owner, menu and order queue to these rows instead of a new store table |
| **rewards** | `reward_rules`, `customer_rewards`, credit ledger entries (planned, ADR-039) | 1 | Reward choice and math in `@norte/shared`; reserve/spend/release by `job_kind` + `job_id` so rides can earn rewards later |

## Shared job services (ADR-027, 028, 031)

Every service a rider performs is a **job**. These parts are written once and keyed by
`job_kind` (`errand` today; `ride` is added by Pasakay part 2, not registered yet) + `job_id`, never by `errand_id` alone:

| Service | Table / RPCs (planned unless noted) | What a new module gets for free |
|---------|--------------------------------------|---------------------------------|
| Quote | `delivery_quotes` + `fare_for_distance()` (built) | Server-priced, locked, single-use fee |
| Dispatch | pick list (built) + `job_offers` (Fastest rider) | Both ways to get a rider; one active job per rider |
| Commission credit | `rider_credit_ledger` (hold / commission / release) | Commission held at accept, charged at completion |
| Proof | `job_proofs` (pickup / drop-off photos), `job_pin_reports` ("Pin was wrong") | Evidence for disputes |
| Alerts | `push_tokens` + server-side sender | Push for offers and status |

A new module adds its `job_kind`, its own table for the job's details, and calls these. It does **not**
add its own wallet, offer or proof tables.

### Adding a new vertical (checklist)

1. ADR in `docs/DECISIONS.md` + feature rows in `docs/FEATURES.md`.
2. Enums + Zod in `packages/shared/src/domain/`.
3. Unit tests **before** UI.
4. DB migration + RLS per **`docs/DATABASE.md`** (indexes, money types, `zone_id`); verticals via `module`/`kind` column or namespaced tables — not duplicated business columns in JSON only.
5. Edge Function per use case: `reserve-float`, `complete-errand`, not one mega-handler.
6. Mobile: `apps/mobile/src/modules/<name>/` — screens, hooks only; import shared types.
7. Feature flag in `service_zones` or remote config to enable per zone.
8. Reuse the shared job services above (register the new `job_kind`).

## Folder convention (when mobile exists)

```
apps/mobile/src/
  modules/
    pabili/
    padeliver/
    core/          # auth, map shell, rider picker
  components/      # design system only
packages/shared/src/
  domain/
  config/          # pilot + per-zone overrides
  integrations/    # maps, payments clients (interfaces)
```

## Configuration over branching

- Bogo locked values: `packages/shared/src/config/pilot-bogo.ts`.
- Production: load zone overrides from DB; **defaults stay tested** against locked doc.
- Never hardcode fees (₱55, service-fee bands), credit minimums or tier caps in UI — import `PHASE1_BOGO` or read the zone config / quote.

## API stability

- Treat Zod schemas as **contracts** — breaking change = version bump + migration guide.
- `errandRequestSchema` discriminated union grows with new `kind` literals.

## Maintainability

- One concern per Edge Function; shared validation imported from bundled shared package.
- Postgres: `errands` table with `kind`, `settlement_mode`, `status`, `zone_id` (see `ErrandStatus` enum and `docs/DATABASE.md`).
- New Realtime-heavy or write-heavy features: read **`docs/SCALABILITY.md`** before shipping.
- Observability: correlate `errand_id` across logs (Sentry tags later).