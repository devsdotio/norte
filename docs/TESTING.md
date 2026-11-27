# Testing strategy

Tests guard **domain rules** and **API contracts** so two devs + AI tools do not drift from `docs/PAYMENTS.md` and `PHASE1_LOCKED.md`.

## Principles

1. **No untested domain logic in `@sugo/shared`** — payment, settlement, fare, validation must have unit tests in the same PR.
2. **Server is authoritative** — mobile tests do not replace Edge Function / RPC tests for float reserve and settlement.
3. **Tests are part of Definition of Done** — see `CONTRIBUTING.md`.
4. **Prefer fast unit tests** for rules; integration tests for Supabase RLS and webhooks.

## Pyramid (by package)

| Layer | Tool (target) | What |
|-------|----------------|------|
| Domain | **Vitest** (`packages/shared`) | `resolveSettlementMode`, float, Zod schemas, `PHASE1_BOGO` |
| Edge Functions | Vitest + Supabase local | float reserve/release, idempotent Xendit webhook |
| Mobile | Jest/Vitest + RNTL (when scaffolded) | hooks, form validation wired to shared Zod |
| Web admin | Vitest + Playwright (later) | KYC queue smoke |
| E2E | Detox / Maestro (post-MVP) | Pabili happy path on staging |

## Commands

```bash
pnpm test                 # all packages via Turborepo
pnpm --filter @sugo/shared test
pnpm --filter @sugo/shared test:watch
```

## CI

GitHub Actions runs on every PR:

- `pnpm install`
- `pnpm typecheck`
- `pnpm test`

## When adding a module (`docs/MODULES.md`)

- Export types/schemas from `@sugo/shared` or new `packages/<module>` if large.
- Add `*.test.ts` for every exported pure function.
- Add at least one fixture errand JSON in tests matching `docs/FEATURES.md` IDs.

## Coverage targets (pilot)

| Area | Minimum |
|------|-----------|
| `packages/shared` domain + config | **90%** lines (enforced when CI coverage gate enabled) |
| Edge Functions critical paths | Happy + one failure path per function |

## Drift prevention checklist

- [ ] Feature ID in PR title
- [ ] If payment/float/fare changed: `PHASE1_LOCKED.md` + tests updated
- [ ] If new enum: `docs/FEATURES.md` or `PRODUCT.md` reference
- [ ] `pnpm test` passes locally