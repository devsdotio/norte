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

`scripts/check-tests.mjs` enforces point 3 (run by `pnpm verify`). It fails when a test title disappears, and when a Vitest / node:test test keeps its title but makes fewer assertions (`expect`, `assert`) than at the merge-base, unless `TEST_CHANGES.md` lists it with a reason. A test whose body changed otherwise is printed as a warning when it isn't logged. It counts assertions, not what they check: an assertion loosened in place (a weaker matcher, a changed expected value) still only shows as a warning, so reviewers check the diff. pgTAP files are compared by title, and each pgTAP assertion is its own title.

## Pyramid (by package)

| Layer | Tool (target) | What |
|-------|----------------|------|
| Domain | **Vitest** (`packages/shared`) + **fast-check** property tests (`*.property.test.ts`, ADR-034) | `resolveSettlementMode`, float, Zod schemas, `PHASE1_BOGO`; fare, door total, cap and reward math over generated inputs, mirrored against SQL by a generated fixture |
| Edge Functions | Vitest + Supabase local | float reserve/release, idempotent PayMongo webhook, accept errand race |
| Database / RLS | Supabase local + SQL tests | customer/rider/admin row access; match RPC smoke. `permission_matrix.test.sql` (ADR-034): every `public` function/table grant has an expected answer per role (a new one without an entry fails), plus per-actor behaviour checks for trust/money and client-callable RPCs |
| Races (ADR-034) | `scripts/e2e/races.mjs` (`pnpm test:e2e:races`), local stack, two calls at once, HTTP result + DB end state, a setup failure is retried once with new actors; a failed check never is | pick vs pick + accept, quote reuse, expired quote, double receipt, cancel vs settle, double top-up approval |
| Mobile | Vitest for pure helpers in `src/lib`; RNTL for screens (not set up) | hooks, form validation wired to shared Zod, splash timing (`splash-timeline.test.ts`) |
| Web admin | Vitest + **Playwright** nightly (`apps/web-admin/e2e`, `.github/workflows/nightly-e2e.yml`; fresh local stack seeded by `scripts/e2e/seed-devices.mjs`, ADR-034) | KYC queue, Customers suspend/reinstate, cancel cases, Settings |
| E2E | HTTP flows in CI, by hand (ADR-047) (`scripts/e2e/flows/run.mjs`, `pnpm test:e2e:flows`; each flow asserts the door total, commission ledger, credit and float at the end) + **Maestro** nightly (`apps/mobile/.maestro`: Android customer and rider release builds via `expo prebuild` + Gradle, emulator) — all on a **fresh local Supabase stack in CI**, test phones with fixed codes in the local `config.toml` only; no shared test project (ADR-034) | Pabili (COD, pay the store), Padeliver, cancel → "to settle", over-cap receipt, suspend |

Each package has its own `vitest.config.ts`, so Vitest never picks up a `vite.config.ts` from a parent folder
(a stray one in the home folder broke the mobile and admin suites before 2026-12-09).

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
pnpm test:e2e:seed        # seed the nightly device/admin users into a local stack (writes scripts/e2e/.seed.json)
pnpm test:functions       # Edge Function logic, node --test on the .ts files (Node 22.18+; CI job `functions`)
node scripts/gen-fare-cases.mjs          # regenerate the fare cases the SQL test `fares_generated` compares against shared
node scripts/gen-fare-cases.mjs --check  # fail if the generated fixture is stale (CI)
```

## Before you open a PR: `pnpm verify`

**GitHub Actions runs nothing on its own since 2026-12-19 (ADR-047).** The private repo's 2,000 free minutes a month ran out: every PR push and every merge ran three CI jobs, plus the nightly e2e. Run the PR checks on your own machine instead:

```bash
pnpm verify          # typecheck, lint, check-tests (against origin/staging), unit tests, fare fixture, Edge Function tests, build:check
pnpm build:check     # admin `next build` + an Android bundle of the app (`expo export`), ~3 min: catches what typecheck can't (server-only imports, bundler errors)
pnpm test:db:hosted  # SQL tests on hosted, rolled back: when a PR touches SQL, RPCs or migrations (add --with-migration <file> for a new one)
```

Say in the PR's test plan that you ran them. The e2e scripts (`scripts/e2e/`) need a local Supabase stack (Docker); without one, start CI by hand.

## CI (GitHub Actions) — by hand only

Both workflows run only when started from the Actions tab ("Run workflow") or with `gh workflow run ci.yml --ref <branch>` / `gh workflow run nightly-e2e.yml --ref <branch>`. Each run uses Actions minutes; the free 2,000 reset on the 1st of the month. Start CI by hand for a change the local checks can't cover (the e2e flows, a clean install).

Workflow **`.github/workflows/ci.yml`**:

Job **verify**: `pnpm install --frozen-lockfile` → `pnpm typecheck` → `pnpm lint` → `check-tests` → `pnpm test`. Job **database**: local Supabase from zero → `supabase test db` → `scripts/e2e/rider-flow.mjs` → `scripts/e2e/races.mjs` → `scripts/e2e/flows/run.mjs` → `scripts/e2e/sms-hook.mjs` (the job turns the `send-sms` hook on in log mode before `supabase start`; a non-test number gets its code through the real hook and signs in, phones `6399904xxxxx`, ADR-041). Job **functions**: `pnpm test:functions` on Node 22.

| Plan | Cost |
|------|------|
| **Public repo** | Unlimited Linux minutes |
| **Private repo (GitHub Free)** | 2,000 min/month. One CI run bills three jobs (about 6–8 min); the month ran out on 2026-12-16 with ~170 CI runs and ~30 e2e runs |

**Lint (ADR-034):** `pnpm lint` runs in `pnpm verify` and in CI's verify job after typecheck. Errors block PRs; recommended presets plus `no-floating-promises` in `packages/shared`. Existing warnings are in a one-time baseline, `docs/team/LINT_BASELINE.md` — do not add new ones.

**Retries:** device flows get one automatic retry (`scripts/e2e/maestro-android.sh`). Races retry only a failed *setup* (a fixture call that threw, printed `::warning::RETRY <name> (setup)`); a failed invariant or assertion fails at once, because a retry could hide an intermittent money bug. The HTTP flows never retry. Failing twice is a failure, never silently quarantined. Real-life cases and the test that covers each: **`docs/RISK_SCENARIOS.md`**.

### Nightly e2e (`.github/workflows/nightly-e2e.yml`)

**By hand only since 2026-12-19 (ADR-047):** `gh workflow run nightly-e2e.yml --ref <branch>` runs both jobs. The jobs keep their schedule conditions so the crons can be put back. When they were on: GitHub runs a schedule from the default branch's copy of the file, but each job's checkout takes `staging` on scheduled runs (`ref: ${{ github.event_name == 'schedule' && 'staging' || github.ref }}`), so the nightly tests staging, where features merge, not a rarely updated `main`. **admin** runs every night at 02:00 Manila; **mobile** only on Monday and Thursday at 02:30 Manila (its own cron). The repo is private (2,000 free Actions minutes a month), and two release builds plus an emulator run cost far more than the admin job. Two jobs, each on its own fresh local stack seeded by `node scripts/e2e/seed-devices.mjs` (mobile seeds after its builds, just before the emulator run):

- **admin**: Playwright against web-admin (`apps/web-admin/e2e`).
- **mobile**: builds one release APK, `dist/norte.apk` (`expo prebuild --platform android --clean`, then `./gradlew assembleRelease`, signed with the debug keystore, Supabase URL `http://10.0.2.2:54321` and the local anon key; `NORTE_E2E_CLEARTEXT=1` lets only this build use http, see `apps/mobile/app.config.ts`), boots an API 34 emulator whose back camera is the virtual scene, and runs `scripts/e2e/maestro-android.sh`: `customer-pabili.yaml` → `rider-job.yaml` → `padeliver.yaml`, in that order (the rider accepts the customer's errand), each retried once. All three run even if one fails: `rider-job` is skipped when `customer-pabili` failed, since it needs that errand, and the script exits non-zero if any flow failed.

**Known gap:** the spec's Maestro customer sign-up (name + privacy consent screen) is not driven on a device: `seed-devices.mjs` completes the device customer's profile, so the flows start signed in. The consent columns are covered by SQL `customer_profile_trust` only. Maestro is pinned to the version of the last green run (`MAESTRO_VERSION` in `scripts/e2e/maestro-android.sh`).

**Retries resume rather than restart.** The customer flows first open an errand still in progress from Activity, matched by its description, rather than placing a second one, and pick a rider only while it is waiting for one. Each rider step (Accept, Start shopping / Head to pickup, Picked up, receipt, drop-off photo, settle) runs only if the job is at that stage. Limits:

- The receipt photo is held in the app's memory until Submit, so a retry takes it again.
- A pick the rider doesn't accept within five minutes goes back to the customer. A `rider-job` retry after that can't continue: the customer flow has to pick again. The failure then shows as no "Delivered" row in Activity.
- An errand that ended (delivered or cancelled) in a failed attempt is not reused: a `padeliver` retry then places and completes a new one.

A failing job uploads its report (Playwright's, or Maestro's `maestro-out/` with screenshots) and opens one issue per job, "Nightly e2e failed: admin" or "Nightly e2e failed: mobile"; later failures comment on the open issue.

**Seeded credentials are per run.** The seed writes them to `scripts/e2e/.seed.json` (git-ignored): the admin's generated email and password, and the device phones (customer, rider, Padeliver customer). The device phones sign in with code `123456` (`[auth.sms.test_otp]` in the local `supabase/config.toml` only). Nothing is shared between runs or with the hosted project.

**Run one Maestro flow locally**. You need an Android emulator running, the APK built as above and installed, and [Maestro](https://maestro.dev) installed:

```bash
npx supabase start && node scripts/e2e/seed-devices.mjs
adb emu geo fix 124.0057 11.0517          # GPS in Bogo
maestro test -e CUSTOMER_PHONE=9171234567 apps/mobile/.maestro/customer-pabili.yaml
# rider-job.yaml needs RIDER_PHONE=9171234568; padeliver.yaml needs PADELIVER_PHONE=9171234569 and RIDER_PHONE
bash scripts/e2e/maestro-android.sh       # all three in order, with retries (APK in dist/)
```

Phones go without the 63 prefix (the app's field already shows +63). Run `rider-job` right after `customer-pabili`: a rider has five minutes to accept a pick.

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