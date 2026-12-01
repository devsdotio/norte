# Testing strategy

Tests guard **domain rules** and **API contracts** so two devs + AI tools do not drift from `docs/PAYMENTS.md` and `PHASE1_LOCKED.md`.

## Principles

1. **No untested domain logic in `@norte/shared`** — payment, settlement, fare, validation must have unit tests in the same PR.
2. **Server is authoritative** — mobile tests do not replace Edge Function / RPC tests for float reserve and settlement.
3. **Tests are part of Definition of Done** — see `CONTRIBUTING.md`.
4. **Prefer fast unit tests** for rules; integration tests for Supabase RLS and webhooks (policies must match **`docs/DATABASE.md`**).
5. **Migrations** that add hot-path queries: document `EXPLAIN` or deferral in PR per `DATABASE.md` checklist.

## Pyramid (by package)

| Layer | Tool (target) | What |
|-------|----------------|------|
| Domain | **Vitest** (`packages/shared`) | `resolveSettlementMode`, float, Zod schemas, `PHASE1_BOGO` |
| Edge Functions | Vitest + Supabase local | float reserve/release, idempotent Xendit webhook, accept errand race |
| Database / RLS | Supabase local + SQL tests | customer/rider/admin row access; match RPC smoke |
| Mobile | Jest/Vitest + RNTL (when scaffolded) | hooks, form validation wired to shared Zod |
| Web admin | Vitest + Playwright (later) | KYC queue smoke |
| E2E | Detox / Maestro (post-MVP) | Pabili happy path on staging |

## Commands

```bash
pnpm test                 # all packages via Turborepo
pnpm --filter @norte/shared test
pnpm --filter @norte/shared test:watch
```

## CI (GitHub Actions)

Workflow: **`.github/workflows/ci.yml`** runs on:

- **Push** to `main` or `staging`
- **Pull requests** (skips when the diff is **markdown-only**, to save free minutes)

Steps: `pnpm install --frozen-lockfile` → `pnpm typecheck` → `pnpm test`.

| Plan | Cost |
|------|------|
| **Public repo** | Unlimited Linux minutes |
| **Private repo (GitHub Free)** | 2,000 min/month — this job is typically **&lt;5 min** per run |

**Not in CI yet:** `pnpm lint` (web-admin prompts for ESLint setup; mobile/shared need eslint config). Run lint locally until configured.

Optional on GitHub: **branch protection** → require status check **CI / verify** before merge.

## Verify before push / PR

CI mirrors local verify; run the same commands when iterating:

```bash
pnpm install
pnpm typecheck
pnpm test
```

## When adding a module (`docs/MODULES.md`)

- Export types/schemas from `@norte/shared` or new `packages/<module>` if large.
- Add `*.test.ts` for every exported pure function.
- Add at least one fixture errand JSON in tests matching `docs/FEATURES.md` IDs.

## Coverage targets (pilot)

| Area | Minimum |
|------|-----------|
| `packages/shared` domain + config | **90%** lines (target; run coverage locally when changing domain) |
| Edge Functions critical paths | Happy + one failure path per function |

## Drift prevention checklist

- [ ] Feature ID in PR title
- [ ] If payment/float/fare changed: `PHASE1_LOCKED.md` + tests updated
- [ ] If new enum: `docs/FEATURES.md` or `PRODUCT.md` reference
- [ ] If migration: `docs/DATABASE.md` checklist (RLS, indexes, money types)
- [ ] `pnpm test` passes locally