# Testing strategy

Tests guard **domain rules** and **API contracts** so two devs + AI tools do not drift from `docs/PAYMENTS.md` and `PHASE1_LOCKED.md`.

## Principles

1. **No untested domain logic in `@norte/shared`** — payment, settlement, fare, validation must have unit tests in the same PR.
2. **Server is authoritative** — mobile tests do not replace Edge Function / RPC tests for float reserve and settlement.
3. **Tests are part of Definition of Done** — see `CONTRIBUTING.md`.
4. **Prefer fast unit tests** for rules; integration tests for Supabase RLS and webhooks (policies must match **`docs/DATABASE.md`**).
5. **Migrations** that add hot-path queries: document `EXPLAIN` or deferral in PR per `DATABASE.md` checklist.

## Database tests without Docker

`scripts/test-db-hosted.mjs` sends each `supabase/tests/*.sql` file to the linked project as one request: `BEGIN`, any not-yet-applied migrations (`--with-migration <file>`), the tests, a summary — and no `COMMIT`, so Postgres rolls it all back (verified: the transaction reports `aborted`; no tables, users or extensions are left). Use it to test a migration on real hosted data **before** pushing it:

```bash
node scripts/test-db-hosted.mjs --with-migration supabase/migrations/<new>.sql
```

Rules: a test file must never `COMMIT` (the runner refuses it); fixtures use fixed test UUIDs and `639990…` phones; tests that touch shared rows (e.g. setting every rider offline) hold row locks for the few seconds the request runs. The HTTP flow (`scripts/e2e`) creates real users, so it only runs against a local or CI stack.

## Never break what works

Existing tests are the record of what already works. When you change anything:

1. **Run every suite first**, so you know it was green before you started.
2. **Add tests for the new behaviour**, in the existing file for that area or a new one.
3. **Edit an existing test only when the behaviour it checks was deliberately changed**, and log it in `docs/team/TEST_CHANGES.md`. A red test means the code is wrong until shown otherwise; never loosen, skip or delete one to get a green build.
4. **Run every suite again** before handing off.

`scripts/check-tests.mjs` enforces point 3 in CI by test title. It cannot see an assertion loosened under the same title, so reviewers check that in the diff.

## Pyramid (by package)

| Layer | Tool (target) | What |
|-------|----------------|------|
| Domain | **Vitest** (`packages/shared`) + **fast-check** property tests (planned, ADR-034) | `resolveSettlementMode`, float, Zod schemas, `PHASE1_BOGO`; fare, door total, cap and reward math over generated inputs, mirrored against SQL by a generated fixture |
| Edge Functions | Vitest + Supabase local | float reserve/release, idempotent Xendit webhook, accept errand race |
| Database / RLS | Supabase local + SQL tests | customer/rider/admin row access; match RPC smoke. **Planned (ADR-034):** `permission_matrix.test.sql` — every `public` function/table grant has an expected answer per role (a new one without an entry fails), plus per-actor behaviour checks for trust/money and client-callable RPCs |
| Races (ADR-034) | `scripts/e2e/races.mjs` (`pnpm test:e2e:races`), local stack, two calls at once, HTTP result + DB end state, one retry with new actors | pick vs pick + accept, quote reuse, expired quote, double receipt, cancel vs settle, double top-up approval |
| Mobile | Vitest for pure helpers in `src/lib`; RNTL for screens (not set up) | hooks, form validation wired to shared Zod |
| Web admin | Vitest + **Playwright** nightly (`apps/web-admin/e2e`, `.github/workflows/nightly-e2e.yml`; fresh local stack seeded by `scripts/e2e/seed-devices.mjs`, ADR-034) | KYC queue, Customers suspend/reinstate, cancel cases, Settings |
| E2E | HTTP flows on every PR (`scripts/e2e/flows/run.mjs`, `pnpm test:e2e:flows`; each flow asserts the door total, commission ledger, credit and float at the end) + **Maestro** nightly (Android customer and rider builds via `expo prebuild` + Gradle, emulator) — all on a **fresh local Supabase stack in CI**, test phones with fixed codes in the local `config.toml` only; no shared test project (ADR-034) | Pabili (COD, pay the store), Padeliver, cancel → "to settle", over-cap receipt, suspend |

## Commands

```bash
pnpm test                 # all packages via Turborepo
pnpm --filter @norte/shared test
pnpm --filter @norte/shared test:watch
pnpm check:tests          # no existing test was removed, renamed or skipped
npx supabase test db      # SQL tests in supabase/tests (local stack, needs Docker)
pnpm test:db:hosted       # same tests on the linked hosted project, in a transaction that is never committed (no Docker)
pnpm test:e2e             # rider flow over HTTP — FRESH local stack only, it creates users
pnpm test:e2e:races       # concurrency races — local stack, after test:e2e (phones 6399902xxxxx)
pnpm test:e2e:flows       # whole-flow tests — local stack, after the races (phones 6399903xxxxx); add a flow name to run one
```

## CI (GitHub Actions)

Workflow: **`.github/workflows/ci.yml`** runs on:

- **Push** to `main` or `staging`
- **Pull requests** (skips when the diff is **markdown-only**, to save free minutes)

Job **verify**: `pnpm install --frozen-lockfile` → `pnpm typecheck` → `pnpm lint` → `check-tests` → `pnpm test`. Job **database**: local Supabase from zero → `supabase test db` → `scripts/e2e/rider-flow.mjs` → `scripts/e2e/races.mjs` → `scripts/e2e/flows/run.mjs`.

| Plan | Cost |
|------|------|
| **Public repo** | Unlimited Linux minutes |
| **Private repo (GitHub Free)** | 2,000 min/month — this job is typically **&lt;5 min** per run |

**Lint is in CI (ADR-034):** `pnpm lint` runs in the verify job after typecheck. Errors block PRs; recommended presets plus `no-floating-promises` in `packages/shared`. Existing warnings are in a one-time baseline, `docs/team/LINT_BASELINE.md` — do not add new ones.

**Retries:** race and device flows get one automatic retry (`scripts/e2e/races.mjs` does; device flows when they land); failing twice is a failure, never silently quarantined. Real-life cases and the test that covers each: **`docs/RISK_SCENARIOS.md`**.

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