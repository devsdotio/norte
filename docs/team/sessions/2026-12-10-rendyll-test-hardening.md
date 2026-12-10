---
date: 2026-12-10
dev: Rendyll
agent: claude-code
branch: feat/test-hardening
features: [ADR-034, F7.5]
---

# Test hardening built and merged (PR 36)

## Goal
Build the test-hardening plan (`docs/superpowers/plans/2026-12-07-test-hardening.md`, spec `docs/superpowers/specs/2026-12-07-test-hardening-design.md`, ADR-034). Each of its 12 tasks was built by a subagent and reviewed per task, then the whole branch was reviewed before merging.

## Done
- **Shared e2e helpers:** `scripts/e2e/lib.mjs`, used by `rider-flow.mjs`, the races, the flows and the seed. Root scripts: `test:e2e:flows`, `test:e2e:races`, `test:e2e:seed`.
- **Permission matrix** (`supabase/tests/permission_matrix.test.sql`):
  - Every `public` function overload is classed client / service / internal / public, and its grants are checked against that class.
  - Also checked: SECURITY DEFINER functions set `search_path`, every table has RLS, and anon has no table writes.
  - A new function with no row fails CI.
- **Migration `20251207090000_permission_fixes.sql`:** revokes EXECUTE on 35 internal triggers and helpers from anon, authenticated and service_role. No app, web-admin, `kyc-upload` or cron caller. **On hosted (41/41).**
- **Wrong-actor SQL** (`supabase/tests/permission_actors.test.sql`): a refusal changes no state, the right actor still succeeds, and RLS reads are checked. 314 assertions on hosted, rolled back.
- **Property tests** (fast-check, `packages/shared/src/test/arbitraries.ts`, `*.property.test.ts`) for fares, payments and customer trust.
- **Generated fare cases:** 236 cases (seed 20261207) checked in both TS (`fares.generated.test.ts`) and SQL (`supabase/tests/fares_generated.test.sql`). CI runs `node scripts/gen-fare-cases.mjs --check`.
- **Races** (`scripts/e2e/races.mjs`, CI):
  - two riders confirm one pick;
  - one quote used for two errands;
  - expired quote refused;
  - receipt submitted twice;
  - cancel vs settle;
  - top-up approved twice.

  Only setup failures are retried, and a retry prints `::warning::RETRY`. A wrong outcome fails at once. Phones `6399902…` use a free tag, so a rerun on the same stack works.
- **Whole flows** (`scripts/e2e/flows/`, CI): Pabili COD and pay-store, Padeliver, cancel to settle, over-cap receipt, suspend. Phones `6399903…`.
- **Mobile:** `apps/mobile/src/lib/network-errors.ts`. Offline and timeout errors now read "No connection. Check your signal and try again."
- **Lint in CI:** ESLint 9 flat configs for shared, mobile and web-admin, capped with `--max-warnings` (mobile 168, web-admin 2, shared 0). Three react-hooks v7 rules are at warn; see `docs/team/LINT_BASELINE.md`.
- **Nightly** (`.github/workflows/nightly-e2e.yml`):
  - **admin** (daily): Playwright, `apps/web-admin/e2e/`.
  - **mobile** (Mon/Thu): Maestro on an Android emulator, `apps/mobile/.maestro/` and `scripts/e2e/maestro-android.sh`. Flows: customer Pabili, the rider job (with receipt and drop-off photos) and Padeliver. Green on run 48315898457.
  - Both seed with `scripts/e2e/seed-devices.mjs`, which writes `scripts/e2e/.seed.json` (git-ignored).
  - A failing job opens one deduped issue.
- **Docs:** `docs/RISK_SCENARIOS.md` statuses, `docs/TESTING.md`, `docs/team/TEST_CHANGES.md` (two test edits logged), PHASE1_STATUS, AGENTS and DATABASE (migration head and count).

## Decisions
- **Bogo delivery fee re-locked per-km, ₱5 base + ₱2/km** (2026-12-09), matching hosted. The migration seed stays flat ₱55 for local and CI, because the tests rely on it. Recorded in `docs/PHASE1_LOCKED.md`, PHASE1_STATUS F7.5 and FEATURES.
- Three react-hooks v7 rules (`refs`, `set-state-in-effect`, `purity`; 164 sites) are lowered to warnings rather than rewriting working screens mid-pilot.
- Races retry only setup failures. A failure in a non-raced pre-race step (accept, advance, receipt) can still pass on its retry, with a warning.
- `supabase/config.toml`:
  - test OTP phones `639171234567`–`70`, code `123456`;
  - sign-in rate limit 300.

  Both are **local only**; never run `supabase config push`.
- Mobile build: `app.config.ts` allows cleartext HTTP only when `NORTE_E2E_CLEARTEXT=1`, so the nightly release APK can reach `10.0.2.2`. Normal and EAS builds are unchanged.

## Not done / loose ends
- **The nightly schedule hasn't started.** GitHub runs `schedule` only from `main`, which was last updated 2 Dec. Scheduled runs check out `staging` once the file is on `main`; until then, use `workflow_dispatch` (also only from `main`).
- **"Delivery from ₱55"** labels (customer home banner, store page, `StoreCard`, web-admin sidebar) read `PHASE1_BOGO.deliveryFeeBasePhp` and no longer match the per-km fare. On the WORKBOARD as an F7.5 follow-up.
- **Rider-job scroll fix** (`273464a`, scroll to "Submit receipt & head out") hasn't run on the emulator yet. The rider flow passed on its retry before it.
- **Risk rows still 🔶:**
  - N1: no test cuts the network mid-errand.
  - N2: a killed app or lost photo isn't tested.
  - N4: no end-to-end quote re-request.
  - The device sign-up screen (name + privacy consent) isn't driven by Maestro.
- **Open product questions:**
  - `customer_expire_rider_confirm` and `ensure_user_profile` are client-callable with no app caller.
  - Customers can't read their own cancel cases.
  - Suspended customers can still act on errands already in progress.
  - Fare and service-fee bands may go down as distance or goods total goes up.
- **Deferred test minors:**
  - `no_anon_table_writes` misses column grants and TRUNCATE.
  - `assert_admin_profile` should be classed internal.
  - No flow coverage for `customer_select_rider_v2`.
  - Lint skips root config files.
  - Duplicate typescript-eslint versions in the lockfile.

## Verification
- **Locally:**
  - `pnpm typecheck` and `pnpm lint` pass;
  - `pnpm test`: shared 478, mobile 93, web-admin 23;
  - `pnpm check:tests` passes (239 existing);
  - `node scripts/gen-fare-cases.mjs --check` is up to date.
- **`node scripts/test-db-hosted.mjs --with-migration supabase/migrations/20251207090000_permission_fixes.sql`:** all files ok (rolled back).
- **CI on `273464a`:** green. SQL, rider flow, races 6/6 first try, whole flows.
- **Nightly 48315898457:** admin ✅, mobile ✅.
- This handoff touches only markdown, so no tests were re-run for it.

## For Torresypther
- **Pull `staging`.** CI now runs ESLint, and the warning caps fail a PR that adds warnings. Run `pnpm lint` before pushing `xyp-frontend`, and expect to fix new warnings or raise the cap with a reason in `docs/team/LINT_BASELINE.md`.
- **Migration `20251207090000` is on hosted.** It only revokes EXECUTE on internal helpers, and no app call changes.
- **Request screen:** if your work changes `apps/mobile/app/(customer)/request.tsx` labels, the Maestro flows in `apps/mobile/.maestro/` match visible text ("Create request", "Pin your drop-off", "Confirm pin"…) and the testIDs `request-budget`, `request-dropoff-landmark` and `receipt-total`. Keep those, or update the flows.
- **Seeded test phones:** don't reuse `6391712345xx` (devices), `6399902`/`03`/`04…` (races, flows, seed) or `639990000000` (KYC admin) in local data.
