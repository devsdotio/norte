# Modular architecture

Norte must add **Sakay**, new settlement rules, zones, and partner APIs without rewriting Pabili. Use **layers**, not a single “god” app folder.

## Layer model

```
┌─────────────────────────────────────────────────┐
│  apps/mobile, apps/web-admin (UI + hooks)        │
├─────────────────────────────────────────────────┤
│  packages/shared — domain, config, Zod, pure fn  │
├─────────────────────────────────────────────────┤
│  packages/<optional> — e.g. @norte/maps-google   │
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
| **rides** | sakay, barkada | 2 | extend enums + new schemas folder |
| **zones** | config | 1 | `serviceZoneSchema`, `PHASE1_BOGO` → `zones/bogo.ts` later |

### Adding a new vertical (checklist)

1. ADR in `docs/DECISIONS.md` + feature rows in `docs/FEATURES.md`.
2. Enums + Zod in `packages/shared/src/domain/`.
3. Unit tests **before** UI.
4. DB migration + RLS per **`docs/DATABASE.md`** (indexes, money types, `zone_id`); verticals via `module`/`kind` column or namespaced tables — not duplicated business columns in JSON only.
5. Edge Function per use case: `reserve-float`, `complete-errand`, not one mega-handler.
6. Mobile: `apps/mobile/src/modules/<name>/` — screens, hooks only; import shared types.
7. Feature flag in `service_zones` or remote config to enable per zone.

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
- Never hardcode `55` or tier caps in UI — import `PHASE1_BOGO` or zone DTO.

## API stability

- Treat Zod schemas as **contracts** — breaking change = version bump + migration guide.
- `errandRequestSchema` discriminated union grows with new `kind` literals.

## Maintainability

- One concern per Edge Function; shared validation imported from bundled shared package.
- Postgres: `errands` table with `kind`, `settlement_mode`, `status`, `zone_id` (see `ErrandStatus` enum and `docs/DATABASE.md`).
- New Realtime-heavy or write-heavy features: read **`docs/SCALABILITY.md`** before shipping.
- Observability: correlate `errand_id` across logs (Sentry tags later).