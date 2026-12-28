# Initial project layout — gap analysis

> **Archived snapshot** from project setup (before any code existed). Most rows are resolved.
> Current gaps live in `docs/PHASE1_STATUS.md` → "Known lapses"; concept-PDF gaps in `docs/BLUEPRINT_ALIGNMENT.md`.

Snapshot after consolidating `details.md` / `features.md` / `suggestions.md`.

## Documentation

| Gap | Severity | Resolution |
|-----|----------|------------|
| Duplicate `features.md` and `suggestions.md` | High | Merged into `docs/FEATURES.md`; originals removed |
| No single agent/human onboarding doc | High | `AGENTS.md`, `CLAUDE.md`, `CONTRIBUTING.md` |
| Decisions implicit in prose | Medium | `docs/DECISIONS.md` ADRs |
| No compliance / privacy track | High | `docs/COMPLIANCE.md` |
| No explicit open decisions | Medium | `docs/OPEN_QUESTIONS.md` |

## Engineering

| Gap | Severity | Notes |
|-----|----------|-------|
| No codebase / monorepo | High | Turborepo + `packages/shared` scaffolded |
| No shared domain types | High | Enums in `@norte/shared` — apps not yet wired |
| No DB schema / migrations | High | Next: Supabase `supabase/` folder |
| No RLS design | High | **`docs/DATABASE.md`** — implement with first migration |
| No DB optimization / scale playbook | High | **`docs/DATABASE.md`** + **`docs/SCALABILITY.md`** (ADR-014, ADR-015) |
| Dispatch race conditions | High | Spec in `ARCHITECTURE.md`; implement in F5.2 |
| Offline conflict resolution | Medium | F5.4 needs sync protocol ADR |
| Financial idempotency | High | PayMongo webhooks + ledger before F6.2 prod |
| Maps cost / provider TBD | Medium | ADR-003 interface only |
| CI/CD | Low | **`.github/workflows/ci.yml`** — typecheck + `@norte/shared` tests; lint/E2E later |
| Observability | Medium | Sentry not configured |
| i18n | Low | Not in original docs; see OPEN_QUESTIONS |

## Scale (4th District)

| Gap | Severity | Notes |
|-----|----------|-------|
| Single-city narrative (Bogo) | Medium | Addressed: zone-based rollout |
| Realtime at higher driver count | Medium | **`docs/SCALABILITY.md`** tiers; throttle + narrow subscriptions |
| Per-municipality LGU/SOS | High | COMPLIANCE before each zone enable |
| Support & ops staffing | Medium | Not in tech docs |

## Team / AI drift

| Gap | Severity | Resolution |
|-----|----------|------------|
| No shared AI context | High | Tool-agnostic `AGENTS.md` + `docs/` |
| No feature ID workflow | Medium | `FEATURES.md` + branch naming in CONTRIBUTING |
| No CODEOWNERS | Low | Template added — fill handles |

## MVP realism (2 developers)

**Updated:** Pilot slice defined in `docs/PILOT.md` (Pabili + Padeliver, pasabuy-first). Remaining risk: prefund + float reservation in Sprint 2–3 must be server-enforced early.