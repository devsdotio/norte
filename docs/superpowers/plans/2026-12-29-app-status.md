# App status (minimum version + outage notice) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Phones learn from a Vercel-hosted setting, which works while Supabase is down, whether to show "Update Norte"
or an outage/info banner. The check never blocks the app by itself.

**Architecture:**
- **Shared:** a pure rule in `@norte/shared` parses the status and decides what to show.
- **Admin:** a public admin route reads one Vercel Global Config item, sanitises it with that rule and serves it
  CDN-cached, with no Supabase involved.
- **App:** the mobile app fetches the route when it opens or returns to the foreground, and renders a full-screen
  update gate or a banner.

**Tech Stack:** TypeScript, Vitest, Next.js 15 App Router (web-admin), `@vercel/global-config` 1.5.x, Expo Router /
React Native (mobile), `expo-constants` (already installed).

**Spec:** `docs/superpowers/specs/2026-12-29-app-status-design.md`

## Global Constraints

- Branch `feat/app-status-check` (cut from `origin/staging`); the PR goes `--base staging` (ADR-052).
- **Item:** the Global Config item key is `appStatus`, with value `{ "minAppVersion": "0.0.1", "notice": null }` or
  `notice: { "level": "outage" | "info", "message": "…", "riderMessage": "…" }`.
- **Notice text:** messages are trimmed and capped at 280 characters. `riderMessage` is optional.
- **Route:** `GET /api/app-status` with `Cache-Control: public, s-maxage=30, stale-while-revalidate=300`. When Global
  Config can't be read it answers `{ minAppVersion: null, notice: null }` with `s-maxage=5`. It is excluded from
  `apps/web-admin/src/middleware.ts`.
- **App fetch:** when the app opens and each time it returns to the foreground, at most once a minute, with a 5 s
  timeout. Nothing is persisted on the phone, and prototype mode answers "no notice".
- **Failure = show nothing:** a failed, timed-out or invalid answer never blocks or shows anything.
- **App version** is `Constants.expoConfig?.version`.
- **Play Store link:** `market://details?id=com.norte`, falling back to `https://play.google.com/store/apps/details?id=com.norte`.
- **Copy:**
  - Update screen title: "Update Norte to keep using it".
  - Update screen body: "This version of Norte is too old to work with our servers. Update from the Play Store,
    then open Norte again."
  - Update screen button: "Update Norte".
- **Numbers live in `PHASE1_BOGO`:** `appStatusCheckSeconds: 60`, `appStatusTimeoutMs: 5000`,
  `appStatusNoticeMaxChars: 280` (ADR non-negotiable 3: no magic numbers in UI).
- The default URL `https://norte-admin-weld.vercel.app/api/app-status` can be overridden by
  `EXPO_PUBLIC_APP_STATUS_URL`.
- Tests with domain changes in the same PR (ADR-012). Run `pnpm check:tests` before the PR.

## Review Focus

1. A `minAppVersion` that isn't `x.y.z` (`"1.2"`, `"v1.0.0"`, `"1.0.0-beta"`, a number) is ignored, so no phone is
   blocked by a typo in the dashboard. Task 1 test `ignores a minimum version that isn't x.y.z`.
2. An app version that's unknown (`null`: dev client, missing config) never blocks. Task 1 test
   `never blocks when the app version is unknown`.
3. A notice whose message is empty or only spaces, or whose level is unknown, shows no banner. Task 1 test
   `drops a notice without a usable message or level`.
4. The route answering HTML, a 404 page or a hang still lets the app carry on. Task 3 test
   `answers no status when the response isn't JSON or times out`.
5. Global Config not set up (local dev, preview deploys with no `GLOBAL_CONFIG` env) answers 200 with the empty
   status, not 500. Task 2 test `answers the empty status when Global Config can't be read`.

---

### Task 1: Shared rule `app-status`

**Files:**
- Create: `packages/shared/src/domain/app-status.ts`
- Create: `packages/shared/src/domain/app-status.test.ts`
- Modify: `packages/shared/src/index.ts` (add `export * from "./domain/app-status";`)
- Modify: `packages/shared/src/config/pilot-bogo.ts` (the three numbers in Global Constraints, each with a one-line comment)

**Interfaces:**
- Produces:
  - `type AppNoticeLevel = "outage" | "info"`
  - `interface AppNotice { level: AppNoticeLevel; message: string; riderMessage: string | null }`
  - `interface AppStatus { minAppVersion: string | null; notice: AppNotice | null }`
  - `const EMPTY_APP_STATUS: AppStatus` (`{ minAppVersion: null, notice: null }`)
  - `parseAppStatus(value: unknown): AppStatus`: lenient, never throws.
  - `compareAppVersions(a: string, b: string): -1 | 0 | 1`: numeric per segment, for `x.y.z` only.
  - `appStatusVerdict(status: AppStatus, appVersion: string | null, side: AppSide | null): { mustUpdate: boolean; notice: { level: AppNoticeLevel; message: string } | null }`
    - A rider (`side === "rider"`) gets `riderMessage` when it is set.
    - Everyone else, including `null`, gets `message`.

- [ ] **Step 1: Write the failing tests** in `app-status.test.ts`:
  - `parses a full status`: `parseAppStatus({ minAppVersion: "1.2.3", notice: { level: "outage", message: "  Norte is down.  ", riderMessage: "Settle later." } })` equals `{ minAppVersion: "1.2.3", notice: { level: "outage", message: "Norte is down.", riderMessage: "Settle later." } }`.
  - `ignores a minimum version that isn't x.y.z`: each of `"1.2"`, `"v1.0.0"`, `"1.0.0-beta"`, `120`, `""` gives `minAppVersion: null`.
  - `drops a notice without a usable message or level`: `{ level: "outage", message: "   " }`, `{ level: "panic", message: "x" }` and `"down"` each give `notice: null`.
  - `caps messages at 280 characters`: a 300-char message parses to length 280.
  - `returns the empty status for anything that isn't an object`: `null`, `"x"`, `[]` each equal `EMPTY_APP_STATUS`.
  - `compares versions per number`: `compareAppVersions("0.0.10", "0.0.9")` is `1`; `("1.0.0", "1.0.0")` is `0`; `("0.9.9", "1.0.0")` is `-1`.
  - `blocks only below the minimum`: with min `"0.1.0"`, app `"0.0.9"` gives `mustUpdate: true`, and `"0.1.0"` / `"0.2.0"` give `false`.
  - `never blocks when the app version is unknown`: min `"9.9.9"` with app `null` gives `mustUpdate: false`.
  - `gives riders their own message when there is one`: rider gets `riderMessage`; customer and `null` side get `message`; with `riderMessage: null` the rider gets `message`.
  - `PHASE1_BOGO` has `appStatusCheckSeconds === 60`, `appStatusTimeoutMs === 5000`, `appStatusNoticeMaxChars === 280`.

- [ ] **Step 2: Run** `pnpm --filter @norte/shared exec vitest run src/domain/app-status.test.ts`. Expected: FAIL (module not found).

- [ ] **Step 3: Implement** the Interfaces above. The 280 cap reads `PHASE1_BOGO.appStatusNoticeMaxChars`. The version regex is `^\d+\.\d+\.\d+$`.

- [ ] **Step 4: Run** the same command. Expected: PASS. Then `pnpm --filter @norte/shared exec tsc --noEmit`.

- [ ] **Step 5: Commit** `feat(app-status): shared rule for the minimum version and notice`.

### Task 2: Admin route `/api/app-status`

**Files:**
- Create: `apps/web-admin/src/lib/admin/app-status.ts` (no `assertAdmin`: public by design)
- Create: `apps/web-admin/src/lib/admin/app-status.test.ts`
- Create: `apps/web-admin/src/app/api/app-status/route.ts`
- Modify: `apps/web-admin/src/middleware.ts`: add `api/app-status` to the negative lookahead in `matcher`
- Modify: `apps/web-admin/package.json`: `pnpm --filter @norte/web-admin add @vercel/global-config@^1.5.1`

**Interfaces:**
- Consumes: `parseAppStatus`, `EMPTY_APP_STATUS`, `AppStatus` (Task 1).
- Produces: `readAppStatus(read: () => Promise<unknown>): Promise<{ status: AppStatus; ok: boolean }>`.
  - `ok` is `false` when `read` throws or rejects.
  - The route calls it with `() => get("appStatus")` from `@vercel/global-config`. When `process.env.GLOBAL_CONFIG`
    is unset it calls `read` that rejects, without touching the SDK.
  - The route sets the header from Global Constraints: `s-maxage=30` when `ok`, `s-maxage=5` otherwise. It is
    `export const dynamic = "force-dynamic"`, and the CDN header does the caching.

- [ ] **Step 1: Write the failing tests** in `app-status.test.ts`:
  - `sanitises what Global Config holds`: `read` resolves `{ minAppVersion: "1.0.0", notice: { level: "info", message: "Hi" }, extra: 1 }` → `ok: true`, and the status has no `extra`.
  - `answers the empty status when Global Config can't be read`: `read` rejects → `{ status: EMPTY_APP_STATUS, ok: false }`.
  - `answers the empty status when the item is missing`: `read` resolves `undefined` → `EMPTY_APP_STATUS`, `ok: true`.
  - `the middleware leaves the route alone`: read `src/middleware.ts` as text and assert the matcher string contains `api/app-status`.

- [ ] **Step 2: Run** `pnpm --filter @norte/web-admin exec vitest run src/lib/admin/app-status.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** `readAppStatus`, the route and the matcher change.

- [ ] **Step 4: Run** the test, then `pnpm --filter @norte/web-admin build`. Expected: PASS, and the build lists `/api/app-status`.

- [ ] **Step 5: Commit** `feat(app-status): public admin route reading Vercel Global Config`.

### Task 3: App check, update screen and banner

**Files:**
- Create: `apps/mobile/src/lib/app-status.ts` and `apps/mobile/src/lib/app-status.test.ts`
- Create: `apps/mobile/src/components/app-status/AppStatusGate.tsx` (gate + banner, one file)
- Modify: `apps/mobile/app/_layout.tsx`: wrap `<HideWhileLocked>…</HideWhileLocked>` in `<AppStatusGate>`,
  inside `<CustomerPlaceProvider>` so `useSide()` is available

**Interfaces:**
- Consumes: Task 1 (`parseAppStatus`, `appStatusVerdict`, `EMPTY_APP_STATUS`, `PHASE1_BOGO`), `useSide()` from `@/lib/side-context`, `PROTOTYPE_MODE`.
- Produces:
  - `APP_STATUS_URL: string`: the env override, else the default from Global Constraints.
  - `fetchAppStatus(fetchImpl?: typeof fetch, now?: () => number): Promise<AppStatus>`.
    - It never rejects, and answers `EMPTY_APP_STATUS` on any failure.
    - It aborts after `PHASE1_BOGO.appStatusTimeoutMs`.
    - It returns the last answer, without a request, when called again within `appStatusCheckSeconds`.
  - `useAppStatus(): AppStatus`: fetches on mount and on each AppState change to `"active"`.
  - `AppStatusGate({ children })`:
    - Renders the update screen instead of `children` when `mustUpdate`, but only after the launch splash
      (`SplashOverlay`) is gone, so the brand animation isn't cut off.
    - Otherwise renders the banner, when a notice is set, above `children`.
    - The banner sits under the status bar via `useSafeAreaInsets`. It uses `danger` tones for `outage` and `info`
      tones for `info`, taken from the shared design tokens.

- [ ] **Step 1: Write the failing tests** in `app-status.test.ts`, with a fake `fetchImpl`:
  - `returns the parsed status`: the fake returns a JSON 200 response → the parsed `AppStatus`.
  - `answers no status when the response isn't JSON or times out`: an HTML 200 body, a 404, a rejected fetch and a
    fetch that never resolves (with fake timers, advance 5,000 ms) each give `EMPTY_APP_STATUS`.
  - `asks at most once a minute`: two calls 30 s apart make one request; a call at 61 s makes a second one.
  - `asks nothing in prototype mode`: `vi.mock` the mode to `true` → no request, `EMPTY_APP_STATUS`.

- [ ] **Step 2: Run** `pnpm --filter @norte/mobile exec vitest run src/lib/app-status.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** the lib, the gate and the `_layout.tsx` wrap. Use the copy from Global Constraints.
  The button tries the `market://` link with `Linking.openURL` and falls back to the https link.

- [ ] **Step 4: Run** the test, then `pnpm --filter @norte/mobile exec tsc --noEmit` and the full mobile Vitest
  suite. Expected: PASS.

- [ ] **Step 5: Commit** `feat(app-status): update gate and notice banner in the app`.

### Task 4: Runbook and docs

**Files:**
- Modify: `docs/SCALABILITY.md`: new section "Outages and backups" after "Break-glass options"; tick the
  checklist's runbook line only if it now covers payment and float incidents too (it does: riders settle later).
- Modify: `docs/COMPLIANCE.md` → "Testing before district expansion": note the outage banner next to "Failover if
  Realtime degraded".
- Modify: `docs/PHASE1_STATUS.md` → Known lapses, `docs/team/WORKBOARD.md` (Dev A line), `docs/DECISIONS.md`: a
  new ADR "App status from Vercel Global Config", with the three approaches from the spec.

The runbook section covers, one short paragraph or list each:
- **Signs:** the admin Monitoring page and https://status.supabase.com.
- **Notice on and off:** the exact Vercel dashboard path, plus ready-made JSON for an outage and for clearing it.
  - Customer message: "Norte is having problems right now. We're working on it. Orders already under way continue."
  - Rider message: "Norte is having problems. Hand over the goods and collect cash as usual; settle in the app once
    it's back."
- **Orders under way:** goods and cash change hands in person, and `rider_settle_errand` runs when the server is back.
- **Raising `minAppVersion`:** bump `version` in `app.config.ts`, make a store build, wait for it to be live,
  then raise the minimum.
- **Backups:** daily on Pro; point-in-time restore is a paid add-on; who restores, and that restoring loses data
  written since the backup.

- [ ] **Step 1: Write the docs** as above.
- [ ] **Step 2: Run** `pnpm check:tests` and `pnpm typecheck`. Expected: OK.
- [ ] **Step 3: Commit** `docs(app-status): outage and backup runbook, ADR`.

### Task 5: Vercel setup (needs Rendyll's OK, it changes the Vercel account)

- [ ] **Step 1:** Create a Global Config store named `norte-app-status` and connect it to the `norte-admin` project. This sets `GLOBAL_CONFIG`.
- [ ] **Step 2:** Add the item `appStatus` = `{ "minAppVersion": "0.0.1", "notice": null }`.
- [ ] **Step 3:** After the next `staging` → `main` release, open `https://norte-admin-weld.vercel.app/api/app-status` and expect that JSON. Turn an `info` notice on, see it on a phone within about a minute, then clear it.

Then `pnpm verify`, `rls-reviewer` is not needed (no SQL), push and open the PR to `staging`.
