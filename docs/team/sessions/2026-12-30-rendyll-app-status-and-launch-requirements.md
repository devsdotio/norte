---
date: 2026-12-30
dev: Rendyll
agent: claude-code
branch: feat/app-status-check, docs/app-status-store-created, docs/launch-requirements
features: []
---

# App status check and launch requirements

## Goal
Two pieces of work. First, a way to tell phones "update Norte" or "Norte is down" that keeps working
when Supabase is down. Second, one sourced list of what Norte must file, write or set up in the
Philippines before paid orders and the public launch. It includes pasahero, for research only.

## Done
- **App status, ADR-068 (#171, #172):**
  - **Shared rule:** `packages/shared/src/domain/app-status.ts` (`parseAppStatus`, `appStatusVerdict`) plus tests. New `PHASE1_BOGO` keys: `appStatusCheckSeconds` 60, `appStatusTimeoutMs` 5000, `appStatusNoticeMaxChars` 280.
  - **Admin route:** a public `/api/app-status` reads `appStatus` from Vercel Global Config. Code is in `apps/web-admin/src/lib/admin/app-status.ts` and `app/api/app-status/route.ts`. The middleware skips this route.
  - **App:** `apps/mobile/src/lib/app-status.ts` and `components/app-status/AppStatusGate.tsx` show an update screen or a notice banner. Both are wired into `app/_layout.tsx`.
  - **Vercel:** store `norte-app-status` created in team `norte-d6ad`. A read token is linked to `norte-admin` as `EDGE_CONFIG` (encrypted) for production, preview and development. `appStatus` = `{"minAppVersion":"0.0.1","notice":null}`.
  - **Checked:** the `staging` deploy answers 200 with that value.
  - **Docs:** the runbook is in `SCALABILITY.md` → Outages and backups.
- **Launch requirements (#173):**
  - **`docs/LAUNCH_REQUIREMENTS.md`:** 68 items in 8 sections: business set-up, data privacy, online-business and consumer rules, terms and policies, payments, riders, pasahero, Google Play. Each item has who issues it, what it blocks, the lead time, a source checked 2026-12-30, who confirms it, and a status. 53 links checked, 6 marked unreachable.
  - **Links to it:** from `COMPLIANCE.md` and `PILOT_CHECKLIST.md`.
  - **Design and plan:** `docs/superpowers/specs/2026-12-30-launch-requirements-design.md` and `plans/2026-12-30-launch-requirements.md`.
  - **A private Word memo for the lawyer and accountant** (32 questions) is kept outside the repo on the developer's machine, on purpose: the repo is public (ADR-059).

## Decisions
- The app status lives in Vercel Global Config, edited in the dashboard, so it still works when Supabase is down (ADR-068).
- Launch requirements are split in two: a public checklist in the repo and a private memo outside it. No owner names, IDs, shares or agreement terms go in `docs/`.
- Pasahero is documented only. Building it needs both developers to agree (AGENTS.md rule 6).

## Not done / loose ends
- **App status:** not live until the next `staging` → `main` release (held on Rendyll's call) plus an OTA update or a new build. It hasn't been checked on a phone yet. Deferred minors from review:
  - a failed check is cached for 60 s with no retry while the app is in the foreground;
  - staging and preview builds read the production URL by default;
  - the backup figures are unverified.
- **Launch requirements, 10 wording fixes left from review:**
  - L1.9: "only on request" wording.
  - BSP 1166 is marked unreachable, though it was read.
  - L3.4, L3.6 and L3.7 apply only if Norte is an e-retailer.
  - L6.7: the 2026 warning was about trucks and vans.
  - L7.1: add the Hemos PH link.
  - L2.1: "one of the owners" wording.
  - L8.6: account deletion isn't in a shipped build yet.
  - Memo Q10, Q18 and Q23 need small corrections.
- **Unconfirmed:** the NPC, LTFRB and DOLE sites refused automated access and Bogo City has no website, so many rows rest on secondary sources.
- **Owner actions:**
  - barangay clearance → Bogo Mayor's permit → **BIR by 2027-01-20**;
  - lawyer on L3.2, L5.5, L6.1 and L6.7;
  - Google Play account (D-U-N-S takes up to 30 days; a personal account needs 12 testers for 14 days);
  - public privacy-policy and account-deletion pages.

## Verification
- `pnpm typecheck`: clean. `pnpm test`: all pass (shared 793, mobile 608, admin 218), run 2026-12-30 on `staging` at `3a54362`.
- `pnpm verify` passed twice on the app-status branch before #171.
- Launch docs:
  - privacy pattern check on all added lines: no matches;
  - row check: 68 rows, all sourced or `unconfirmed`;
  - link check: 53 URLs.
- A fresh reviewer checked both pieces. Its important findings are fixed (`96114d7`, `33e5cee`).

## For Dev B
- **New public route `/api/app-status`** on the admin, excluded from the auth middleware. Don't put it back behind the login.
- **New env var `EDGE_CONFIG`** on Vercel `norte-admin`. Nothing is needed locally: without it the route answers "no status".
- **The mobile app** checks the status when it opens and when it comes back to the foreground. A failed check shows nothing.
- **No migrations and no Edge Function changes** this session.
- **`LAUNCH_REQUIREMENTS.md`** is the list to work from before launch. The questions about ownership and the owners' agreement are in the private memo, not the repo.
