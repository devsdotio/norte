# Test hardening and real-life risk scenarios — design

**Date:** 2026-12-07 · **Feature:** cross-cutting (ADR-012) · **Phase:** 1 (Bogo)
**Status:** Draft for approval · **Build order:** first of three (tests → Pabili ordering v2 → rewards)

## Why

Two developers and their AI tools change this repo every day. Money and trust rules live in SQL
(ADR-016), but nothing checks *systematically* that each role can only do what it should. The tests
we have prove the happy paths and the cases someone thought of. The developer's worries, all in
scope:

1. **Permission bugs:** a customer or rider able to do something they weren't supposed to.
2. **Money going wrong:** wrong totals at the door, float or credit off, rewards abused.
3. **The app failing mid-errand:** no signal in Bogo, a dead phone, the app killed, double taps,
   Google down.
4. **People misbehaving:** fake orders, no-shows, rider–customer collusion, wrong pins on purpose.
5. **Regressions:** a change breaking something that worked; an ops setting breaking a flow.

The next two projects (Pabili ordering v2, rewards) add money and outside services. They should land
on a safety net, so this goes first.

## What exists today

| Layer | Today |
|-------|-------|
| Shared domain | Vitest, 225 tests (`packages/shared`) |
| Mobile | Vitest for pure helpers, 88 tests; **no screen tests** |
| Web-admin | Vitest, 23 tests; **no browser tests** |
| Database | 18 pgTAP files in `supabase/tests`, run locally (`supabase test db`) or on hosted rolled back (`scripts/test-db-hosted.mjs`) |
| E2E | `scripts/e2e/rider-flow.mjs` over HTTP, fresh local stack, in CI |
| Guard | `scripts/check-tests.mjs`: no existing test removed, renamed or skipped |
| CI | `.github/workflows/ci.yml`: typecheck, check-tests, unit tests, SQL tests, rider e2e. **No lint** |

Gaps: no permission sweep, no concurrency tests, no tests for an outside service failing, no
whole-flow tests through the real screens, and no written list of the real-life cases we guard against.

## Goals

1. Every callable database function and table grant has an expected answer per role, and CI fails
   when a new one has none.
2. Money math (fare, service fee, door total, starter cap, later rewards) is tested over many generated
   inputs, not only hand-picked ones, and the shared and SQL versions agree.
3. The known races are tested: two riders accepting one job, double submits, reused or expired
   quotes, a hold released twice.
4. Whole flows run through the real apps on a schedule: Pabili and Padeliver for the customer and rider,
   key admin pages.
5. A living catalogue of real-life scenarios, each tied to the test that proves it (or marked "no
   test yet").
6. Lint runs in CI.

## Non-goals

- 100% coverage numbers. Coverage is reported, not gated.
- Load testing beyond what `docs/SCALABILITY.md` already plans for the pilot tier.
- Testing third-party services themselves (Google, Supabase Auth); only our behaviour when they fail.

## Anti-goals

- Tests that pass by asserting nothing, or that mock the server and call it a permission test.
- A slow suite that devs skip. Unit and SQL suites stay under the current CI time; device e2e runs
  nightly and on demand, not on every PR.
- Weakening an existing test to make a new one fit (`docs/TESTING.md`, `TEST_CHANGES.md` rules still apply).

## Approaches considered

| Approach | Trade-off | Decision |
|----------|-----------|----------|
| API-level e2e only (extend the HTTP script) | Cheapest, fast in CI; never catches a screen that offers an action the server refuses, or a broken button | Kept as the CI layer |
| **Maestro (mobile, Android) + Playwright (web-admin)** nightly on a local stack in CI, plus API-level flows on every PR | Real screens and taps; Maestro uses plain YAML flows and works with Expo builds; costs a nightly emulator run | **Chosen** (developer, 2026-12-07) |
| Detox for mobile | Strong but needs native test builds and more setup per flavor | Rejected |

## Design

### 1. Permission matrix (SQL, CI)

A new `supabase/tests/permission_matrix.test.sql` with two parts.

- **Grant sweep:** reads `pg_proc` and `information_schema` for every function and table in `public`
  and compares the `EXECUTE` and table privileges for `anon`, `authenticated` and `service_role`
  against an expected list in the same file. A function or table missing from the list **fails**,
  so whoever adds an RPC has to say who may call it. This also catches `SECURITY DEFINER` functions
  without `set search_path`.
- **Scope:** the grant sweep covers **every** function and table. The behaviour checks cover an agreed
  list: every RPC that changes trust or money state, plus any RPC a client role can call. The list
  lives at the top of the file.
- **When it finds a real hole:** it is fixed in this project with a migration, after an
  `rls-reviewer` pass. Tests are never written to pass around it.
- **Behaviour per role:** for each RPC on that list, a row of calls made as
  each actor. The actors are anon, customer A, customer B (not the owner), rider X (picked), rider Y
  (not picked), a suspended customer, a pending rider, an admin through `service_role` with
  `p_admin_id`, and a non-admin through `service_role`. Each call expects success or a specific
  refusal. Fixtures follow the current convention: fixed UUIDs and `639990…` phones.
- **RLS reads:** each actor selects from every table holding personal or money data. They should see
  their own rows and nothing else: `profiles`, `errands`, `errand_receipts`, `job_proofs`,
  `rider_credit_ledger`, `errand_cancel_cases`, `customer_status_events`, `delivery_quotes`, storage
  objects. New tables from later projects are added to this file.

### 2. Property tests (shared, Vitest + fast-check)

`fast-check` is added as a dev dependency of `packages/shared` only.

- `computeDeliveryFeeCentavos` for all three pricing models. Over random configs and distances, the
  fee is never negative, stays within min/max, is a multiple of the rounding step, and never decreases
  as distance grows.
- `doorGoodsCentavos` and the door total: goods are due at the door only for `rider_fronts_cod`
  Pabili, and the total equals the sum of its parts.
- `newCustomerGoodsLimit` and `isOverGoodsCap`: the boundaries hold for any settings.
- **Mirror check:** a generated table of (config, distance) cases is written as a fixture that
  `fares.test.sql` reads, so the SQL `fare_for_distance()` and the shared function are compared on
  the same cases. This extends what ADR-026 already requires.
  - The fixture is a committed SQL file generated by a script. CI regenerates it and fails if it
    differs, so it can't drift.
  - If the first run shows the two sides disagree, the SQL version is correct (the server is
    authoritative) and shared is fixed to match.

### 3. Race and idempotency tests (SQL)

pgTAP runs one session, so the races run in a small Node script, `scripts/e2e/races.mjs`, against a
fresh local stack, alongside the rider e2e in CI. Each case starts two clients at the same moment
with `Promise.all`:

- two riders confirm the same pick: exactly one succeeds;
- the same quote is used for two errands: one succeeds;
- an expired quote is refused;
- a receipt is submitted twice: one row, and the float is held once;
- cancel and settle at the same time: one wins, and no hold is left behind or released twice;
- top-up approval clicked twice: one ledger row.

### 4. Failure and offline behaviour (mobile, Vitest)

Pure helpers get tests for:

- a timeout or network error leading to a retry state, not a crash;
- an RPC error mapped by `friendlyError` (production allowlist kept);
- a quote expiring mid-form leading to re-quoting;
- a Realtime channel dropping and coming back (`use-live-errands` already covers reuse).

Later projects add cases for Google failing, which must fall back to the estimate.

### 5. Whole-flow tests

- **CI, every PR:** grow `scripts/e2e/rider-flow.mjs` into `scripts/e2e/flows/`. Each flow covers
  customer, rider and admin over HTTP on a fresh local stack:
  - Pabili, cash on delivery;
  - Pabili, pay the store;
  - Padeliver;
  - cancel after shopping started, leading to a "to settle" case;
  - the over-cap receipt;
  - suspend a customer.
- **Nightly and on demand:** a separate GitHub workflow runs on a **fresh local Supabase stack in
  CI** (developer, 2026-12-07: no shared test project; real data stays untouched). Test users sign in
  with Supabase test phone numbers that have fixed codes, set only in the local `config.toml`.
  - The **Android** customer and rider apps are built in the job (`expo prebuild` + Gradle, no EAS)
    and run on an Android emulator pointed at the local stack. iOS is not covered in the pilot.
  - **Maestro** flows under `apps/mobile/.maestro/`: customer sign-up, Pabili order, rider accept →
    receipt → drop-off photo → settle, Padeliver.
  - **Playwright** under `apps/web-admin/e2e/`: sign in, KYC queue, Customers suspend/reinstate,
    resolve a cancel case, Settings save.
  - A failure opens a GitHub issue. Race and device flows get one automatic retry; a test that
    fails twice is a failure, never quarantined silently.

### 6. Lint in CI

ESLint configs for `packages/shared`, `apps/mobile` (Expo preset) and `apps/web-admin` (Next preset).
`pnpm lint` is added to the CI verify job and blocks PRs. Default recommended presets, plus
`no-floating-promises` in shared. Errors are fixed in this project; existing warnings are listed
once in a baseline and never silenced file-wide.

### 7. Real-life scenario catalogue

A new `docs/RISK_SCENARIOS.md`. Each row has: ID · scenario · what goes wrong · expected behaviour
· test that proves it · status (covered / partial / no test). The first version is written during
this project with at least these sections and seed rows.

- **Money:**
  - goods total typed wrong;
  - a receipt photo of another store;
  - a rider pockets change;
  - cash-on-delivery goods over the rider's float;
  - commission held but never charged;
  - a fee changed after the quote;
  - a reward used twice.
- **Permissions:**
  - a customer reads another's errand or receipt;
  - a rider sees a customer's record for a job that isn't theirs;
  - a pending or suspended rider accepts;
  - a client sends its own fee or discount.
- **Phone and network:**
  - no signal at the drop-off;
  - the app killed mid-upload;
  - a double tap on Settle;
  - a clock set wrong on the phone;
  - an old app version after a migration.
- **Outside services:**
  - Google Routes slow, erroring, or over its ceiling;
  - Supabase Realtime dropping;
  - an SMS code not arriving.
- **Misuse:**
  - a fake order and no-show;
  - rider–customer collusion to lift the starter cap or farm rewards;
  - wrong pins on purpose;
  - harassment in chat (later);
  - one person with two accounts.
- **Ops mistakes:**
  - a fare config typo (₱5,500 instead of ₱55);
  - a zero cap;
  - suspending the wrong customer;
  - approving a top-up twice.
- **Growth:**
  - a second zone;
  - merchants added later;
  - 10× riders online.
  - Growth rows are catalogue entries only ("no test yet"); load testing stays out of scope.

Each section maps to the test layers above, and the status column shows what's still uncovered.

## Tests and docs to update

- `docs/TESTING.md`: the pyramid with the new layers (permission matrix, property, race, Maestro,
  Playwright, lint), the nightly workflow, and test-account rules.
- `docs/DECISIONS.md`: new ADR "Test strategy v2" amending ADR-012.
- `docs/RISK_SCENARIOS.md`: new.
- `docs/team/TEST_CHANGES.md`: only if an existing test changes.

## Left to the builder

- The exact Maestro and Playwright folder layout and how test accounts are seeded on the local stack.
- Whether the races run in the existing CI database job or a new job.
- Splitting the permission matrix into several files if it grows past what is readable.
