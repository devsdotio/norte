# App status: minimum version and outage notice — design

**Date:** 2026-12-29 · **Owner:** Rendyll (Dev A) · **Size:** small change (short design)

## Why
Norte needs a way to tell phones two things, from somewhere that still works when Supabase is down:
1. **"Update Norte"** — this app version is too old for the current database (old builds can't be forced to update
   today; `delete-account` had to send its message twice for builds that predate a new code).
2. **"Norte is having problems"** — an outage or maintenance notice, instead of the generic "can't connect".

## Goals / non-goals
- Goals: a hard update screen below a minimum version; a banner on every screen when a notice is on; switched
  from the Vercel dashboard with no deploy; works while Supabase is down; never locks anyone out by itself.
- Non-goals: a toggle in the admin pages (later, if ops want it), soft "update available" nudges, iOS (pilot is
  Android), a second backend or failover.
- Anti-goal: a broken or unreachable status source must never block the app.

## Approaches considered
- **A. Vercel Global Config (formerly Edge Config), read by a public admin route — chosen (Rendyll).** Edited in
  the Vercel dashboard, no deploy; phones see it within about a minute; independent of Supabase.
- B. A JSON file in the repo served by the admin site — simpler, but every change is a commit + deploy to `main`,
  which during an outage means skipping the `staging` → `main` rule (ADR-052).
- C. Expo update channel — no new service, but a notice is an app update and shows only after phones download it.

## Design
- **Store:** one Vercel Global Config store on the admin project with a single item `appStatus`:
  `{ "minAppVersion": "0.0.1", "notice": null }`, or a notice
  `{ "level": "outage" | "info", "message": "…", "riderMessage": "…" }` (`riderMessage` optional).
  Edited in Vercel → Storage → the store → Items. Who edits: whoever is on call (Rendyll for the pilot).
- **Route:** `GET /api/app-status` on the admin site (`apps/web-admin/src/app/api/app-status/route.ts`):
  - reads `appStatus` with `@vercel/global-config`, and returns the sanitised JSON;
  - `Cache-Control: public, s-maxage=30, stale-while-revalidate=300`, so the CDN answers most reads and Global
    Config reads stay low;
  - **excluded from `middleware.ts`**, which calls Supabase on every request and would hang during an outage;
  - no auth, no personal data: the values are public by nature;
  - if Global Config can't be read, it answers `{ minAppVersion: null, notice: null }` with a short cache.
- **Shared rule:** `packages/shared/src/domain/app-status.ts` (Vitest):
  - `parseAppStatus(json)` is lenient. Unknown or invalid fields are dropped, a version must look like `1.2.3`, and
    messages are trimmed and capped at 280 characters.
  - `appStatusVerdict(status, appVersion, side)` returns `{ mustUpdate, notice }`. The `side` is customer or
    rider; a rider sees `riderMessage` when it is set.
  - The admin route and the app both use it.
- **App:**
  - `apps/mobile/src/lib/app-status.ts` fetches the route when the app opens and each time it returns to the
    foreground, at most once a minute. It uses a 5 s timeout, and nothing is kept on the phone. Prototype mode
    returns "no notice".
  - **Below `minAppVersion`:** a full screen "Update Norte to keep using it", with a Play Store button
    (`market://details?id=com.norte`, falling back to the web URL). It is not shown on the sign-in screens'
    splash animation.
  - **A notice:** a banner on every screen, red for `outage` and blue for `info`.
  - **Fetch fails, times out or the answer is invalid:** nothing is shown, and the app carries on.
  - The app version is `Constants.expoConfig.version`. The runtime version follows the app version, so raising
    the minimum also means a new store build: bump `version` in `app.config.ts` when a database change breaks
    old builds.
  - **Shipping:** the check is JavaScript only (`expo-constants` is already in every build), so it can reach
    existing builds by an OTA update.
- **Runbook** in `docs/SCALABILITY.md` → "Outages and backups":
  - Signs: the Monitoring page and Supabase's status page.
  - Turning the notice on and off, with ready-made text.
  - What riders do with an order under way: hand over and collect cash as usual, then settle in the app once
    it is back.
  - When to raise `minAppVersion`.
  - Backups: daily on Pro, and point-in-time restore is a paid add-on. Who restores, and how.

## Constraints
- PRs to `staging`; the route reaches the live admin only with the next `staging` → `main` release, and the app
  check with the next OTA update or build.
- Copy via `PHASE1_BOGO`-style constants where numbers appear (fetch interval, cap).

## Left to the builder
- Exact banner and update-screen styling (match the app's flat look, ADR-065).
- Plan limits for Global Config on the current Vercel plan: confirm in the dashboard; the CDN cache keeps reads to
  roughly two a minute per region regardless of phone count.

## Separate project (next)
- `docs/LAUNCH_REQUIREMENTS.md`: what running Norte for the public needs in the Philippines (business
  registration, BIR, Bogo City permit, Data Privacy Act/NPC, the Internet Transactions Act, terms for customers
  and riders, Play Store policies, whether rider commission credit falls under BSP e-money rules). Researched with
  sources; items for a lawyer or accountant marked. Not legal advice.
