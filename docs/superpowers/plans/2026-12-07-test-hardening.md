# Test Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give Norte a safety net before the next two builds:
- a permission matrix over every database function and table;
- property tests and a generated shared ↔ SQL fare mirror;
- race tests and whole-flow HTTP tests in CI;
- nightly Playwright (web-admin) and Maestro (Android) runs on a local stack;
- lint in CI;
- a risk catalogue whose statuses match reality.

**Architecture:**
- **Database permission and behaviour checks** are pgTAP files in `supabase/tests/`, run by the existing CI `database` job and by `pnpm test:db:hosted`.
- **Multi-client tests** (races, flows, seeding for device tests) are Node scripts in `scripts/e2e/` sharing one helper module. They talk to a fresh local Supabase stack over HTTP, like today's `rider-flow.mjs`.
- **Device and admin browser tests** run in a separate nightly workflow, also against a fresh local stack.

**Tech Stack:**
- pgTAP, Vitest, fast-check (new, `packages/shared` dev only);
- Node 20 scripts, GitHub Actions;
- ESLint 9 flat config (`eslint-config-expo`, `eslint-config-next`, typescript-eslint);
- Playwright, Maestro, Android emulator (`reactivecircus/android-emulator-runner`).

**Spec:** `docs/superpowers/specs/2026-12-07-test-hardening-design.md` (ADR-034). Real-life cases: `docs/RISK_SCENARIOS.md`.

## Global Constraints

- Every test runs against a **fresh local Supabase stack** or a **rolled-back hosted transaction**. No shared test project; real data is never touched (ADR-034).
- Test phones and fixed codes exist **only** in the local `supabase/config.toml` `[auth.sms.test_otp]` (currently `639171234567`–`639171234570` = `123456`). Never `config push`.
- SQL fixtures use fixed UUIDs (`00000000-0000-4000-8000-…`) and `639990…` phones; a test file never `COMMIT`s (`docs/TESTING.md`).
- Never weaken, skip, rename or delete an existing test. An edit is allowed only when the behaviour was deliberately changed, and is logged in `docs/team/TEST_CHANGES.md`. `pnpm check:tests` must stay green.
- **Fixing permission holes:**
  - a hole found by the matrix is fixed in this project with a new migration (`YYYYMMDDHHMMSS_*.sql`, next after `20251206120000`), after an `rls-reviewer` subagent pass on that migration;
  - the matrix's expected value states the **intended** rule, never the buggy current state.
- **SQL vs shared:** when they disagree, the SQL version is correct and shared is fixed to match.
- **Retries:** race and device flows get one automatic retry; failing twice is a failure; nothing is quarantined silently.
- **Lint** blocks PRs. Use recommended presets, plus `@typescript-eslint/no-floating-promises` in `packages/shared`. Errors are fixed; existing warnings are listed once in a baseline and never disabled file-wide.
- **CI time:** unit and SQL suites run on every PR. Device and admin-browser e2e run nightly and on `workflow_dispatch`, not on PRs.
- **Growth scenarios** (second zone, merchants, 10× riders, rides) stay catalogue rows marked 📋; no load tests.
- Docker is not available on the developer's machine. Local verification of SQL uses `node scripts/test-db-hosted.mjs [--with-migration <file>] <test file>`; scripts that need a local stack are verified in CI on the PR.

## Review Focus

1. **A function created later with Supabase's default grants.** Supabase grants `EXECUTE` to `anon` and `authenticated` on new `public` functions unless revoked. The sweep must flag a function that **is** executable when the expected list says it isn't, not only functions missing from the list. *Test:* Task 2 creates a throwaway function inside the test transaction and asserts the sweep reports it.
2. **Trigger and internal helper functions callable over PostgREST.** These include `customer_order_gate`, `customer_track_record`, `rider_credit_lock` and `float_reserve_centavos`. If `authenticated` can call one, a client can probe or move state. *Test:* Task 2's expected list marks every `returns trigger` function and every helper `internal`, with no `anon`/`authenticated` execute, and asserts it.
3. **A second customer acting on the first customer's errand by id.** Every customer RPC that takes `p_errand_id` must refuse a customer who doesn't own the errand, with an error and no state change. *Test:* Task 3, one row per such RPC, also asserting the errand's status is unchanged.
4. **Generated fare inputs at the edges:** 0 m, exactly `included_meters`, exactly `max_distance_meters`, `max + 1`, a fee equal to `max_fee`, rounding step 1 and a large step. *Test:* Task 4's arbitraries include these as constants mixed into the random ones (`fc.oneof(fc.constantFrom(...edges), fc.integer(...))`), and Task 5's generated cases include them.
5. **Two parallel calls that both look valid.** Two riders confirming one pick, or two settles of one errand, must leave exactly one state change and ledger sums that are never negative. *Test:* Task 6 asserts both the HTTP results (exactly one 2xx) and the database end state (ledger sum, errand status, hold count).

---

### Task 1: Shared e2e helpers and fixtures

**Files:**
- Create: `scripts/e2e/lib.mjs`
- Modify: `scripts/e2e/rider-flow.mjs` (import from `lib.mjs` instead of its own copies; no change to what it checks)
- Modify: `package.json` (scripts)

**Interfaces:**
- Produces, all exported from `scripts/e2e/lib.mjs`:
  - `stack(): { url, anon, service, psql(sql: string): string }`
    - Reads `supabase status -o env` (honours `SUPABASE_CLI`, `SUPABASE_WORKDIR`, `SUPABASE_DB_CONTAINER`).
    - Throws unless the URL is `127.0.0.1` or `localhost`.
  - `api(path, { token, key, method, body, raw, headers }) → Promise<{ status: number, j: any }>`
  - `rpc(token, fn, body?)` and `srpc(fn, body)` (service role)
  - `login(phone) → Promise<{ t: string, id: string }>`: OTP with code `123456`. Only for the 4 phones in `[auth.sms.test_otp]` (used by `rider-flow.mjs` and device tests).
  - `makeUser(phone) → Promise<{ t, id }>`: creates a confirmed phone user through the GoTrue admin API (`POST /auth/v1/admin/users`, service key, `phone_confirm: true`, a random per-run password) and signs in with `grant_type=password`. Races and flows use this with any `639990…` phone, so they never run out of OTP test phones.
  - `png(seed, w?, h?) → Buffer`
  - `check(name, ok, extra?)` and `failures() → number`: process exit is the caller's job.
  - `makeAdmin(phone) → Promise<{ t, id }>`: `makeUser`, then `role = 'admin'` via psql.
  - `makeCustomer(phone, name?) → Promise<{ t, id }>`: `makeUser`, then `customer_complete_profile` with `CUSTOMER_PRIVACY_VERSION`. Read the value from `packages/shared/src/domain/customer-trust.ts` with a regex; do not hard-code it.
  - `makeReadyRider(phone, { tier = 2, cashPhp = 2000, creditCentavos = 100000 }) → Promise<{ t, id }>`: a rider who can accept a ₱2,000 Pabili. It runs:
    1. `makeUser`, register, identity, vehicle, consent, the 7 KYC uploads, submit (as `rider-flow.mjs` does today);
    2. admin approves every document and the rider (`admin_review_kyc_document`, `admin_set_rider_status`);
    3. adds an `adjustment` credit with a reason;
    4. `rider_update_declared_cash`, `rider_set_service_toggles` (pabili, padeliver), `rider_update_location` at the Bogo zone centre, `rider_set_online(true)`.
  - `bogoPins() → { dropoff: { lng, lat }, store: { lng, lat } }`: two points inside `bogo-city` more than 150 m apart.
  - `freshStack(tableCheck = "select count(*) from public.profiles")`: throws if the stack already has rows, as `rider-flow.mjs` does today.
- New root scripts:
  - `"test:e2e:flows": "node scripts/e2e/flows/run.mjs"`
  - `"test:e2e:races": "node scripts/e2e/races.mjs"`
  - `"test:e2e:seed": "node scripts/e2e/seed-devices.mjs"`
  - These are created in later tasks; they only need to exist by the end of the plan.

- [ ] **Step 1:** Move the helpers out of `rider-flow.mjs` into `lib.mjs` with the signatures above. Keep `rider-flow.mjs`'s checks and their order exactly. Its "fresh stack" guard stays on `rider_profiles`.
- [ ] **Step 2:** Add `makeAdmin`, `makeCustomer`, `makeReadyRider`, `bogoPins`. Read exact RPC parameter names from `scripts/e2e/rider-flow.mjs` and `supabase/tests/errand_lifecycle.test.sql` / `rider_credit.test.sql`.
- [ ] **Step 3:** Add `makeUser`. Check that `supabase/config.toml` has `[auth.sms] enable_signup = true` and phone + password sign-in allowed on the local stack; if a setting must change, change it only in the local config and note it in the comment above `[auth.sms.test_otp]`.
- [ ] **Step 4:** `node --check scripts/e2e/lib.mjs scripts/e2e/rider-flow.mjs`. Expected: no output. The CI `database` job running `rider-flow.mjs` unchanged is the real check (Step 6).
- [ ] **Step 5:** Commit: `test(e2e): shared helpers and ready-rider fixtures for HTTP tests`.
- [ ] **Step 6:** After pushing the branch, confirm the CI `database` job's "Rider flow end to end" step passes.

---

### Task 2: Permission matrix: grants, RLS on, definer search_path

**Files:**
- Create: `supabase/tests/permission_matrix.test.sql`
- Create (only if the sweep finds holes): `supabase/migrations/20251207090000_permission_fixes.sql`
- Modify: `docs/RISK_SCENARIOS.md` (P1 → ✅)

**Interfaces:**
- Produces: the expected table at the top of the test file. Later projects add rows to it, and Task 3 reads the same classes.

```sql
-- class: 'client'   = authenticated may execute, anon may not
--        'service'  = service_role only (admin_* and server-side helpers)
--        'internal' = nobody outside the database (triggers, helpers called by other functions)
--        'public'   = anon may execute (expected: none today)
create temp table expected_fn (name text primary key, class text not null check (class in ('client','service','internal','public')));
```

- [ ] **Step 1: Write the sweep tests.**
  - `fn_all_listed`: every function in schema `public` (from `pg_proc` joined to `pg_namespace`, excluding functions owned by extensions via `pg_depend` `deptype = 'e'`) has a row in `expected_fn`. The failure message lists the missing names.
  - `fn_no_stale_rows`: every row in `expected_fn` exists, so renamed or dropped functions get cleaned up.
  - `fn_grants_match`: for each function and each of `anon`, `authenticated`, `service_role`, `has_function_privilege(role, oid, 'EXECUTE')` equals the class rule:

    | class | anon | authenticated | service_role |
    |-------|------|---------------|--------------|
    | client | f | t | t |
    | service | f | f | t |
    | internal | f | f | f |
    | public | t | t | t |

    A function can have several overloads (`create_errand`, `customer_select_rider`). Check each overload by `oid`, so a leftover old signature is caught too.
  - `definer_has_search_path`: every `prosecdef` function in `public` has `proconfig` containing `search_path=""` or `search_path=`.
  - `rls_on_every_table`: every table in `public` has `relrowsecurity = true`.
  - `no_anon_table_writes`: `has_table_privilege('anon', t, 'INSERT,UPDATE,DELETE')` is false for every `public` table.
  - `sweep_catches_default_grant` (Review Focus 1): inside the test, `create function public.zz_probe() returns int language sql as 'select 1'`, then assert that a query using the same logic as `fn_grants_match` reports `zz_probe` as unlisted and executable by `anon`. Drop it after.
- [ ] **Step 2: Fill `expected_fn` with the intended class for each function**, using these rules. Each row gets a one-line SQL comment only where the rule isn't obvious.
  - `admin_*`, `assert_admin_actor`, `assert_admin_profile`, `purge_delivery_quotes`, `expire_stale_rider_confirms` → `service`.
  - Functions returning `trigger` → `internal`.
  - **Helpers only other functions call** → `internal`. These include:
    - `assert_quote_rate`, `customer_order_gate`, `customer_track_record`;
    - `float_reserve_centavos`, `tier_cap_centavos`, `commission_for_delivery_fee`;
    - `rider_credit_lock`, `credit_release_job_hold`, `fare_for_config`, `pricing_meters`, `estimate_road_meters`;
    - `point_or_null`, `kyc_match_key`, `rider_assert_*`, `rider_kyc_is_editable`, `rider_required_kyc_kinds`;
    - `rider_name_is_valid`, `ensure_rider_presence_row`, `match_riders_nearby`, `customer_zone_at`, `zone_current_fare`, `service_fee_for_goods`.
    Check each against its migration: a helper the apps call through `.rpc(...)` is `client`. Use `graphify explain "<name>"` or grep in `apps/` for `rpc("<name>"`.
  - **Everything the apps call** (grep `\.rpc\(` in `apps/mobile/src` and `apps/web-admin/src`) → `client`, or `service` when only web-admin calls it through `createServiceClient()`.
  - `create_errand` (old) → `service` (revoked from apps, ADR-031).
- [ ] **Step 3:** Run `node scripts/test-db-hosted.mjs supabase/tests/permission_matrix.test.sql`. Expected: the structural tests pass. Any `fn_grants_match`, `definer_has_search_path` or `rls_on_every_table` failure is a **finding**.
- [ ] **Step 4: For each finding**, decide whether it is a real hole (the expected class is right) or a wrong expectation (prove it from the app code, then fix the row).
  - Fix real holes in `20251207090000_permission_fixes.sql`, using `revoke execute … from anon, authenticated` and `grant … to service_role`, and `alter function … set search_path = ''`.
  - Run the `rls-reviewer` subagent on that migration and act on its findings.
  - Re-run with `--with-migration supabase/migrations/20251207090000_permission_fixes.sql`. Expected: all pass.
  - Run every SQL test file the same way to prove nothing that worked broke: `pnpm test:db:hosted --with-migration supabase/migrations/20251207090000_permission_fixes.sql`.
- [ ] **Step 5:** Update `docs/RISK_SCENARIOS.md` P1 to ✅ (test: `permission_matrix`). If a migration was added, update the migration count and head in `AGENTS.md`, `docs/DATABASE.md` and `docs/PHASE1_STATUS.md`, and note in the WORKBOARD line that it must be `db push`ed after the PR is approved.
- [ ] **Step 6:** Commit: `test(db): permission matrix over every public function and table` (plus `fix(db): …` for the migration, as its own commit).

---

### Task 3: Permission matrix: behaviour per actor and RLS reads

**Files:**
- Create: `supabase/tests/permission_actors.test.sql`
- Modify: `docs/RISK_SCENARIOS.md` (P2, P6 → ✅ where covered)

**Interfaces:**
- Consumes: the `client` and `service` classes from Task 2. The list of RPCs checked here goes at the top of the file: every `client` RPC plus every `service` RPC whose name starts with `admin_`.
- Actors, fixed UUIDs in the `…00000017xx` range (unused today; check by grep first):

  | Actor | Who |
  |-------|-----|
  | `anon` | signed out |
  | `c_own` | owns the errands |
  | `c_other` | another customer |
  | `c_susp` | suspended customer |
  | `r_pick` | approved, online, picked rider |
  | `r_other` | approved rider, not picked |
  | `r_pend` | pending KYC |
  | `adm` | admin, called through a `pg_temp` wrapper owned by `service_role` with `p_admin_id = adm` |
  | `notadm` | the same wrapper with a customer id as `p_admin_id` |

- [ ] **Step 1: Fixtures.** One Pabili errand per lifecycle state the RPCs need (`awaiting_confirm`, `confirmed`, `purchasing` with a receipt, `in_transit`, `delivered`), owned by `c_own` and picked by `r_pick`. Build them with the same `pg_temp` wrapper and `act_as` pattern as `customer_track_record.test.sql`. Pin Bogo's fare to flat ₱55 and the trust settings to 30000/2/2 as that file does.
- [ ] **Step 2: Wrong-actor tests.** For each listed RPC that takes an errand, customer, rider or document id, call it as every actor who must be refused. Assert:
  - `throws_ok` (any error), **and**
  - the target row is unchanged (`is((select status from errands where id = …), '<before>')`). This covers Review Focus 3.
  Name each test `<rpc> refuses <actor>`.
- [ ] **Step 3: Right-actor smoke.** One `lives_ok` per RPC for the intended actor, on its matching fixture, so a refusal test can't pass only because the call is broken for everyone.
- [ ] **Step 4: RLS reads.** As each actor, `select count(*)` from:
  - `profiles`, `errands`, `errand_receipts`, `job_proofs`, `rider_credit_ledger`, `errand_cancel_cases`;
  - `customer_status_events`, `delivery_quotes`, `customer_addresses`, `rider_kyc_documents`;
  - `storage.objects` in the private buckets.
  Assert each actor sees only their own rows. For example, `c_other` sees 0 of `c_own`'s errands, and `r_other` sees 0 receipts of the picked errand.
- [ ] **Step 5:** `node scripts/test-db-hosted.mjs supabase/tests/permission_actors.test.sql` (add `--with-migration` for Task 2's fix if one exists). Expected: all pass. Any failure is a finding, handled as in Task 2 Step 4, in the same fix migration or a follow-up `20251207091000_*`.
- [ ] **Step 6:** Update RISK_SCENARIOS P2 and P6. Commit: `test(db): wrong-actor and RLS read checks for every client and admin RPC`.

---

### Task 4: Property tests in shared

**Files:**
- Modify: `packages/shared/package.json` (devDependency `fast-check`)
- Create: `packages/shared/src/domain/fares.property.test.ts`
- Create: `packages/shared/src/domain/payments.property.test.ts`
- Create: `packages/shared/src/domain/customer-trust.property.test.ts`
- Create: `packages/shared/src/test/arbitraries.ts`

**Interfaces:**
- Consumes:
  - `computeDeliveryFeeCentavos(config: FareConfig, meters: number): number | null` and `FARE_LIMITS` (`fares.ts`);
  - `doorGoodsCentavos`, `doorSettlementDueCentavos`, `commissionOnDeliveryCentavos` (`payments.ts`);
  - `newCustomerGoodsLimit`, `isOverGoodsCap` (`customer-trust.ts`);
  - `serviceFeeCentavos` (`service-fee.ts`).
- Produces, exported from `arbitraries.ts`:
  - `arbFareConfig(): fc.Arbitrary<FareConfig>`: valid configs only. It filters with `validateFareConfig(c)` returning `{}`, and covers all three models.
  - `arbMeters(config): fc.Arbitrary<number>`: mixes `fc.constantFrom(0, config.includedMeters, config.maxDistanceMeters, config.maxDistanceMeters + 1)` with `fc.integer({ min: 0, max: config.maxDistanceMeters + 5000 })` (Review Focus 4).
  - Task 5 imports these two.

- [ ] **Step 1: Write the property tests.** Use `fc.assert(fc.property(...), { numRuns: 300 })`.
  - **Fares:**
    - `fee is null beyond max distance`;
    - otherwise `fee ≥ 0`;
    - `fee ≥ minFeeCentavos`, and `≤ maxFeeCentavos` when set;
    - `fee % roundingStepCentavos === 0` unless the fee is capped by max or raised to min — read `fares.ts` for the order of min, max and rounding, and assert that order;
    - `fee never decreases as distance grows` (for `m1 ≤ m2`, both within max).
  - **Payments:**
    - `goods are due at the door only for pabili + rider_fronts_cod`;
    - `door total equals goods-due + delivery fee + service fee + tip`, for random non-negative inputs;
    - `commission is 12% of the delivery fee` (rounding as `commissionOnDeliveryCentavos` defines), never negative, and never more than the fee.
  - **Customer trust:**
    - `limit applies only below the delivered threshold`;
    - `isOverGoodsCap is false for a null cap and strict above it`, for random caps and totals.
  - **Service fee:** `never decreases as goods grow`, for valid bands (valid when `serviceFeeBandsProblem(bands) === null`).
- [ ] **Step 2:** `pnpm --filter @norte/shared test`. Expected: PASS. A failure is a real disagreement: shrink to the counterexample, read the SQL version (`fare_for_config` in the latest migration that defines it), fix shared to match SQL, and add the counterexample to `fare-cases.json` **only through Task 5's generator**.
- [ ] **Step 3:** Commit: `test(shared): property tests for fares, door totals, commission, starter cap, service fee`.

---

### Task 5: Generated fare cases checked in shared and SQL

**Files:**
- Create: `scripts/gen-fare-cases.mjs`
- Create: `packages/shared/src/domain/fare-cases.generated.json`
- Create: `supabase/tests/fares_generated.test.sql` (fully generated; header says "do not edit")
- Create: `packages/shared/src/domain/fares.generated.test.ts`
- Modify: `.github/workflows/ci.yml` (verify job step)

**Interfaces:**
- Consumes: `arbFareConfig`, `arbMeters` (Task 4); `computeDeliveryFeeCentavos`.
- Produces:
  - `node scripts/gen-fare-cases.mjs` writes the JSON and SQL files deterministically (`fc.sample` with a fixed `seed: 20261207`, 200 cases + the edge constants).
  - `node scripts/gen-fare-cases.mjs --check` exits 1 if either file on disk differs from what it would write.
  - The JSON has the same shape as `fare-cases.json`: `{ name, config, meters, fee }`.
  - The SQL embeds the cases the way `supabase/tests/fares.test.sql` does, and asserts `fare_for_config(config, meters)` equals `fee` for each. Read that file for the exact call and the JSON-to-config mapping.
- The script runs the TypeScript source. Use `pnpm --filter @norte/shared exec tsx`, or compile with the existing tsconfig; add `tsx` as a shared devDependency if needed.

- [ ] **Step 1:** Write `fares.generated.test.ts`: each JSON case gives `computeDeliveryFeeCentavos(config, meters) === fee`, named `generated: <name>`.
- [ ] **Step 2:** Write the generator, then run it. Expected: the two files are created; `pnpm --filter @norte/shared test` passes.
- [ ] **Step 3:** `node scripts/test-db-hosted.mjs supabase/tests/fares_generated.test.sql`. Expected: all pass.
  - A failure means SQL and shared disagree: fix **shared** to match SQL (Global Constraints), regenerate, and re-run both.
  - If the SQL behaviour itself is wrong by the spec (ADR-026), stop and report it: that's a fare change, not a test fix.
- [ ] **Step 4:** Add a CI verify step after "Test": `node scripts/gen-fare-cases.mjs --check`. Edit `fares_generated.test.sql` by hand and confirm `--check` exits 1, then revert.
- [ ] **Step 5:** Commit: `test(fares): generated shared ↔ SQL fare cases with a drift check in CI`.

---

### Task 6: Race tests

**Files:**
- Create: `scripts/e2e/races.mjs`
- Modify: `.github/workflows/ci.yml` (database job step after the rider flow)
- Modify: `docs/RISK_SCENARIOS.md` (M7, M13, N2, N3)

**Interfaces:**
- Consumes: `lib.mjs` (Task 1).
- Each race uses `Promise.all` over two `rpc(...)` calls started together. It asserts the HTTP outcomes **and** the end state read with `psql` (Review Focus 5).

- [ ] **Step 1: Write these races.** Each is a named `check`:

  | Race | Expect |
  |------|--------|
  | `two riders confirm one pick` | exactly one 2xx; `errands.rider_id` is that rider; the loser's float and credit holds are untouched |
  | `one quote used for two errands` (`create_errand_v2` twice) | one errand created; quote `used_at` set once |
  | `expired quote refused` | set `expires_at` in the past via psql, then `create_errand_v2` fails |
  | `receipt submitted twice` | one `errand_receipts` row; one float hold |
  | `cancel and settle at once` (`cancel_active_errand` vs `rider_settle_errand` on an `in_transit` errand with a drop-off proof) | exactly one wins; the commission hold ends as either `release` or `commission`, never both; ledger sum ≥ 0 |
  | `top-up approved twice` (`admin_review_topup` ×2) | one `topup` ledger row |

  Use a fresh customer and rider per race, so a failure in one doesn't cascade.
- [ ] **Step 2: Retry rule.** Wrap each race in a function. On failure, run it once more with new actors and print `RETRY <name>`. Two failures count as one failure. Exit 1 if `failures() > 0`.
- [ ] **Step 3:** `node --check scripts/e2e/races.mjs`, then add the CI step `node scripts/e2e/races.mjs` (env `SUPABASE_CLI: supabase`) after the rider flow. Actors come from `makeUser` with `639990…` phones in a range no other script uses (races: `6399902xxxxx`, flows: `6399903xxxxx`), because they share the stack.
- [ ] **Step 4:** Push and confirm the CI `database` job passes. A real race found here is a finding: fix it with a migration (rls-reviewer, Task 2 Step 4 rules).
- [ ] **Step 5:** Update RISK_SCENARIOS M7, M13 → ✅; N2, N3 → ✅ if covered. Commit: `test(e2e): concurrency races for accept, quotes, receipts, cancel vs settle, top-ups`.

---

### Task 7: Whole-flow HTTP tests

**Files:**
- Create: `scripts/e2e/flows/run.mjs`
- Create: `scripts/e2e/flows/pabili-cod.mjs`
- Create: `scripts/e2e/flows/pabili-pay-store.mjs`
- Create: `scripts/e2e/flows/padeliver.mjs`
- Create: `scripts/e2e/flows/cancel-to-settle.mjs`
- Create: `scripts/e2e/flows/over-cap-receipt.mjs`
- Create: `scripts/e2e/flows/suspend.mjs`
- Modify: `.github/workflows/ci.yml` (database job step)
- Modify: `docs/RISK_SCENARIOS.md`

**Interfaces:**
- Consumes: `lib.mjs`.
- Each flow module exports `default async function (ctx)`, where `ctx = { admin, phones: string[] }`. It uses `check` for every step and returns nothing.
- `run.mjs`:
  - creates one admin;
  - runs flows in order, giving each its own phones;
  - prints a summary and exits 1 on any failure.
  - `node scripts/e2e/flows/run.mjs pabili-cod` runs one flow.

- [ ] **Step 1: Write each flow.** It must assert the money at the end, not only the status.
  - **`pabili-cod`:**
    1. `quote_delivery` → `create_errand_v2` (`rider_fronts_cod`, ₱250 goods) → `customer_select_rider_v2`;
    2. the rider accepts → `rider_submit_receipt` (₱240) → advances to `in_transit` → `rider_submit_dropoff_proof` → `rider_settle_errand`.
    - Expect: status `delivered`; the door total equals the shared `doorSettlementDueCentavos` for the same inputs (import from `packages/shared` source via `tsx`, or recompute and comment the formula's source); the ledger has a `commission` of 12% of ₱55; the float is released.
  - **`pabili-pay-store`:** the same with `customer_paid_seller` and ₱800 goods for a new customer. Expect: accepted with no cap error; the door total excludes goods; no float hold.
  - **`padeliver`:** pickup → drop-off; the delivery fee only.
  - **`cancel-to-settle`:** cancel after a receipt. Expect: an `errand_cancel_cases` row is open; then `admin_resolve_cancel_case` with `customer_at_fault = true` makes `customer_track_record` show 1 no-show.
  - **`over-cap-receipt`:** a new customer's ₱300-cap errand. A receipt of ₱350 without confirm is refused with `over_new_customer_cap`; with `p_confirm_over_cap = true` it succeeds and `receipt_over_cap_confirmed_at` is set.
  - **`suspend`:** `admin_set_customer_status` → suspended. `create_errand_v2` is refused with "Your account is on hold. Contact Norte support."; an already confirmed errand still settles; reinstating restores ordering.
- [ ] **Step 2:** `node --check` each file. Add the CI step `node scripts/e2e/flows/run.mjs` after races.
- [ ] **Step 3:** Push and confirm CI passes. Update RISK_SCENARIOS N6 (deploy-order flows), and A3/A4 where now covered. Commit: `test(e2e): whole-flow HTTP tests for Pabili, Padeliver, cancel, over-cap and suspend`.

---

### Task 8: Mobile offline and failure helpers

**Files:**
- Modify: `apps/mobile/src/lib/friendly-errors.ts`
- Modify: `apps/mobile/src/lib/friendly-errors.test.ts` (add tests only)
- Create: `apps/mobile/src/lib/network-errors.ts`
- Create: `apps/mobile/src/lib/network-errors.test.ts`
- Modify: `docs/RISK_SCENARIOS.md` (N1, N4, O5)

**Interfaces:**
- Produces: `classifyNetworkError(error: unknown): "offline" | "timeout" | "server" | "other"` in `network-errors.ts`.
  - `"offline"`: `TypeError` with message `Network request failed` (React Native fetch) or `Failed to fetch` (web).
  - `"timeout"`: `AbortError`, or a message containing `timed out` / `timeout`.
  - `"server"`: an object with `status >= 500`, or code `PGRST` 5xx / `503`.
- Consumes: `friendlyError` keeps its signature. It maps the `"offline"` and `"timeout"` classes to `"No connection. Check your signal and try again."`, and that sentence is added to the production allowlist.

- [ ] **Step 1: Write the failing tests:**
  - `classifies RN and web offline errors`;
  - `classifies aborts as timeout`;
  - `classifies 5xx as server`;
  - `friendlyError shows the no-connection sentence in production builds` (stub `__DEV__ = false` as the existing test does);
  - `quote is re-requested after expiry`. The test drives the pure decision `quoteIsFresh(expiresAt)` from shared with a frozen clock at `expiresAt` minus 1 s and plus 1 s. If `delivery-quote.ts` has no pure decision to test, add `needsNewQuote(quote: { expiresAt: string } | null, now: Date): boolean` there and test it.
- [ ] **Step 2:** `pnpm --filter @norte/mobile test`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement `classifyNetworkError` and the friendlyError mapping (and `needsNewQuote` if added, used by `request.tsx`'s existing re-quote check).
- [ ] **Step 4:** `pnpm --filter @norte/mobile test` and `pnpm --filter @norte/mobile typecheck`. Expected: PASS.
- [ ] **Step 5:** Update RISK_SCENARIOS N1 → 🔶 (helper ✅, device check comes in Task 11), N4 → ✅, O5 → ✅. Commit: `feat(mobile): name offline and timeout errors plainly; tests`.

---

### Task 9: Lint in CI

**Files:**
- Create: `packages/shared/eslint.config.mjs`
- Create: `apps/mobile/eslint.config.js` (generated by `pnpm --filter @norte/mobile exec expo lint`, which installs `eslint-config-expo`)
- Create: `apps/web-admin/eslint.config.mjs` (`next/core-web-vitals` + `next/typescript` via `FlatCompat`)
- Modify: `packages/shared/package.json` (`lint` script, devDependencies `eslint`, `typescript-eslint`)
- Modify: `.github/workflows/ci.yml` (verify job: `pnpm lint` after typecheck; update the header comment)
- Create: `docs/team/LINT_BASELINE.md` (only if warnings remain)

**Interfaces:**
- Produces: `pnpm lint` (turbo) exits 0 on a clean tree. The shared config enables `@typescript-eslint/no-floating-promises: "error"` with type information (`parserOptions.projectService: true`).

- [ ] **Step 1:** Add the three configs and the shared lint script `eslint src`.
- [ ] **Step 2:** `pnpm lint`. Fix every **error** in the code it reports (behaviour-preserving fixes only). List every remaining **warning** once in `docs/team/LINT_BASELINE.md` (file · rule · count). Never use file-wide `eslint-disable`; a single-line disable needs a reason comment.
- [ ] **Step 3:** `pnpm typecheck && pnpm test && pnpm check:tests`. Expected: all green (the fixes changed no behaviour). Revert `apps/web-admin/tsconfig.tsbuildinfo` if it changed.
- [ ] **Step 4:** Add `- name: Lint` / `run: pnpm lint` to the verify job. Update `docs/TESTING.md` ("Not in CI yet" → lint is in CI).
- [ ] **Step 5:** Commit: `ci: lint shared, mobile and web-admin on every PR`.

---

### Task 10: Playwright for web-admin (nightly)

**Files:**
- Modify: `apps/web-admin/package.json` (devDependency `@playwright/test`, script `"e2e": "playwright test"`)
- Create: `apps/web-admin/playwright.config.ts`
- Create: `apps/web-admin/e2e/admin.spec.ts`
- Create: `scripts/e2e/seed-devices.mjs`
- Create: `.github/workflows/nightly-e2e.yml`
- Modify: `apps/web-admin/vitest.config.*` or `vitest` include, so Vitest ignores `e2e/`

**Interfaces:**
- Consumes: `lib.mjs`.
- Produces:
  - `seed-devices.mjs` creates, on a fresh local stack:
    - an admin **email/password** user through the GoTrue admin API with the service key. The values are generated per run and written to `scripts/e2e/.seed.json` (git-ignored); never printed or committed;
    - a pending rider with KYC submitted;
    - a customer with one delivered errand;
    - an open "to settle" case.
  - It writes `{ adminEmail, adminPassword, customerPhone, riderPhone, ... }` to `.seed.json`. Task 11 reads the same file.
  - `playwright.config.ts`:
    - `webServer` runs `pnpm --filter @norte/web-admin dev` with `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` from `supabase status -o env`;
    - `baseURL: "http://localhost:3001"`;
    - `retries: 1`.

- [ ] **Step 1: Write `admin.spec.ts` tests:**
  - `admin signs in`;
  - `KYC queue shows the pending rider and approves a document`;
  - `Customers: suspend with a reason, then reinstate` (assert the status label changes both times);
  - `Errands: resolve the to-settle case with customer at fault` (assert the case leaves the open list);
  - `Settings: save new-customer trust numbers` (assert the saved value after reload).
  Use role- and label-based locators from the existing pages; read the components under `apps/web-admin/src/app/(admin)`.
- [ ] **Step 2: Write `nightly-e2e.yml`.**
  - Triggers: `schedule: cron "0 18 * * *"` (02:00 Asia/Manila) and `workflow_dispatch`.
  - Job `admin`:
    1. install pnpm and Node;
    2. install the Supabase CLI 2.118.0;
    3. `supabase start -x logflare,vector,studio,mailpit,imgproxy,supavisor,realtime,postgres-meta`;
    4. `node scripts/e2e/seed-devices.mjs`;
    5. `pnpm --filter @norte/web-admin exec playwright install --with-deps chromium`;
    6. `pnpm --filter @norte/web-admin e2e`.
  - On failure, upload the Playwright report and open an issue with `gh issue create --title "Nightly e2e failed: admin" --body "<run url>"` (`permissions: issues: write`).
- [ ] **Step 3:** `pnpm --filter @norte/web-admin test` still passes (Vitest ignores `e2e/`). Push, run the workflow with `gh workflow run nightly-e2e.yml --ref <branch>`, and confirm the `admin` job passes.
- [ ] **Step 4:** Update RISK_SCENARIOS A3 → ✅. Commit: `test(admin): nightly Playwright checks for KYC, customers, cancel cases and settings`.

---

### Task 11: Maestro on Android (nightly)

**Files:**
- Create: `apps/mobile/.maestro/customer-pabili.yaml`
- Create: `apps/mobile/.maestro/rider-job.yaml`
- Create: `apps/mobile/.maestro/padeliver.yaml`
- Modify: `.github/workflows/nightly-e2e.yml` (job `mobile`)
- Modify: `apps/mobile` screens only to add `testID`s where Maestro can't find an element by its visible text (no behaviour changes)
- Modify: `docs/TESTING.md`, `docs/RISK_SCENARIOS.md`

**Interfaces:**
- Consumes: `.seed.json` from `seed-devices.mjs` (Task 10) for phones, plus the fixed code `123456`.
- Builds:
  - The Android customer and rider apps from one prebuild per flavor:
    `EXPO_PUBLIC_APP_FLAVOR=<flavor> EXPO_PUBLIC_PROTOTYPE=0 EXPO_PUBLIC_SUPABASE_URL=http://10.0.2.2:54321 EXPO_PUBLIC_SUPABASE_ANON_KEY=<local anon> npx expo prebuild --platform android --clean`, then `./gradlew assembleRelease`, signed with the debug keystore.
  - Read `apps/mobile/app.config.ts` for each flavor's `android.package`. The two APKs must be installable side by side.

- [ ] **Step 1: Write the flows.**
  - **`customer-pabili.yaml`:**
    1. sign in with the customer phone and code `123456`;
    2. complete the Name step if shown;
    3. open Pabili, enter items, budget ₱250, drop-off landmark, place pins (tap the map centre);
    4. pick the seeded rider.
    - Assert the "waiting for rider" state.
  - **`rider-job.yaml`:**
    1. sign in as the rider;
    2. accept the job;
    3. submit a receipt (camera: use the emulator's virtual scene);
    4. advance, take the drop-off photo, settle.
    - Assert "Delivered".
  - **`padeliver.yaml`:** customer creates a Padeliver; rider completes it.
  The workflow runs them in the order customer → rider (the rider flow depends on the customer's errand).
- [ ] **Step 2: Add the `mobile` job** to `nightly-e2e.yml`:
  1. start the local stack and seed (as the `admin` job);
  2. set up the JDK 17 + Android SDK;
  3. build both APKs (Step above);
  4. `reactivecircus/android-emulator-runner@v2` (API 34, `x86_64`), whose script:
     - installs both APKs;
     - installs Maestro with `curl -fsSL "https://get.maestro.mobile.dev" | bash`;
     - runs `maestro test apps/mobile/.maestro/customer-pabili.yaml` then `rider-job.yaml`, then `padeliver.yaml`;
     - retries a failed flow once.
  - On failure, upload Maestro's output and open an issue, as in the `admin` job.
- [ ] **Step 3:** Push, run `gh workflow run nightly-e2e.yml --ref <branch>`, and confirm the `mobile` job passes. If the camera step can't run on the emulator, stop and report it; don't add a test-only bypass in the app.
- [ ] **Step 4: Update the docs.**
  - `docs/TESTING.md`:
    - the nightly workflow;
    - how to run one flow locally (`maestro test …` with an emulator and a local stack);
    - that the seeded credentials are per run, in `.seed.json`.
  - RISK_SCENARIOS N1 → ✅.
- [ ] **Step 5:** Commit: `test(mobile): nightly Maestro flows for Pabili, rider job and Padeliver on Android`.

---

### Task 12: Close out the catalogue and docs

**Files:**
- Modify: `docs/RISK_SCENARIOS.md`
- Modify: `docs/TESTING.md`
- Modify: `docs/PHASE1_STATUS.md`
- Modify: `docs/team/WORKBOARD.md`

- [ ] **Step 1:** Go through every RISK_SCENARIOS row. Each ✅ must name a test that exists (grep its file and test name). Rows for planned features stay ⬜. Update the status counts in the intro if any are quoted.
- [ ] **Step 2:** TESTING.md: the pyramid rows marked "planned (ADR-034)" become current; add the commands `pnpm test:e2e:flows`, `pnpm test:e2e:races`, `pnpm test:e2e:seed` and `node scripts/gen-fare-cases.mjs [--check]`.
- [ ] **Step 3:** Final verification: `pnpm typecheck && pnpm lint && pnpm test && pnpm check:tests && node scripts/gen-fare-cases.mjs --check`, then `pnpm test:db:hosted` (with `--with-migration` for any new migration). Expected: all green; paste the summary lines into the PR body.
- [ ] **Step 4:** Update the WORKBOARD line (test hardening built; any migration to `db push` after approval) and PHASE1_STATUS (Infrastructure checklist: test layers). Commit: `docs: test hardening built; risk catalogue statuses`.
