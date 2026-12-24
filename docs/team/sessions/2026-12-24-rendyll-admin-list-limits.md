---
date: 2026-12-24
dev: Rendyll
agent: claude-code
branch: fix/F7.4-admin-list-limits
features: [F7.4, F1.8]
---

# Launch-readiness audit + admin list limits

## Goal
Audit the codebase and the hosted project for launch gaps and scale limits (about 1k users), then fix the first
item: admin lists that silently dropped rows.

## Done
- **Audit** (code and read-only hosted queries, no docs). Findings that still need work are listed below under
  *Not done*.
- **PR #120** (`fix/F7.4-admin-list-limits` → `staging`, commit `1674c24`), admin only, no migration:
  - `apps/web-admin/src/lib/admin/paged.ts`: shared `allRows` paged reader, which `dashboard.ts` also uses now.
    PostgREST stops at 1,000 rows a request without an error.
  - `kyc-duplicates.ts`: the vehicle, identity and document reads are paged, ordered by `rider_id` / `id`.
    Before, reuse matches past 1,000 rows (about 140 riders of documents) were missed.
  - `errands.ts` `fetchOpsErrands()` plus `errand-list.ts`:
    - the Errands page lists every open errand (`OPEN_ERRAND_STATUSES`, including `disputed`), stuck ones first,
      then the latest 50 closed;
    - the header shows Open now and Stuck;
    - `fetchReceipts` asks in chunks of 100 ids;
    - the dashboard `fetchRecentErrands(10)` is unchanged.
  - `riders.ts` `fetchRiders(filter)` / `fetchRiderTotals()` plus `riders-filter.ts` plus
    `components/riders/riders-filter-form.tsx`:
    - name-or-phone search, KYC status filter and pages of 50;
    - fleet-wide header counts;
    - a page past the end (`PGRST103`) shows the last page.

## Decisions
- `disputed` counts as open on the Errands page, because ops still has to settle it.
- Phone search cuts a leading `0` / `63` / `+63`, so 0912…, +63 912… and 63912… match the stored `639…` number.
- Search text keeps only letters, digits, spaces and `. ' + -`, so it can't change the PostgREST `or` filter.
- Riders "Low credit" stays per page, labelled "on this page": credit is a per-rider ledger sum.

## Not done / loose ends
- `pnpm verify` not run: the admin `next build` was skipped because another dev server was using this checkout's
  `.next`. Run it before merging #120.
- Audit findings, roughly in order:
  1. Hosted is on the **Free** plan: no backups, 200 Realtime connections, 1 GB storage, pauses after inactivity.
     Needs a Pro production project.
  2. `send-sms` and the 3 Xendit functions are **not deployed**; `xendit_settings` is empty; support contact is not set.
  3. No crash reporting, no OTA updates, no production EAS profile.
  4. No background rider location (riders go stale after 5 min); no in-app account deletion (Play Store requires it).
  5. Order and chat photos are never purged; the 12-month KYC retention job is missing; photos are about 1.5–2 MB each.
  6. Later: running rider credit balance instead of a ledger sum per candidate; cache nearby riders on Home; host
     the map library and add a backup tile provider; CI is manual only; 42 unindexed FKs; leaked-password
     protection is off.
- Architecture ideas, kept to the modular monolith:
  - an order state-machine table (`rider_settle_errand` has been redefined 6 times);
  - module schemas;
  - a general outbox;
  - TanStack Query plus generated DB types in the app;
  - split `request.tsx` (1,307 lines);
  - zone as data instead of hardcoded Bogo.
- `pnpm audit --prod` finds 19 vulnerabilities (1 critical: `cross-spawn` <7.1.1 via the Expo CLI); not addressed.

## Verification
- `pnpm typecheck`: 3/3 packages pass.
- Vitest:
  - shared 726/726, run with `--testTimeout 20000`: `commission-rate.test.ts` "rounds like the database" times out
    at the default 5 s when all suites run at once, and passes alone in about 1 s;
  - mobile 487/487;
  - admin 123/123, including 16 new tests (`paged`, `errand-list`, `riders-filter`).
- `eslint src --max-warnings 2` (admin): 0 errors, the 2 known warnings. `scripts/check-tests.mjs`: all 3,145 existing
  tests in place.
- Browser, against hosted data:
  - `/riders`: a name search, a phone search ("0912 345" finds 639123456789), no-match, the status filter,
    page 9 falling back to the last page, a search full of filter characters;
  - `/errands`, `/kyc` and `/` all load without errors.

## For Torresypther
- `fetchRiders()` now takes a `RidersFilter` and returns `{ rows, total, window }`; `fetchRecentErrands` is unchanged.
  Use `allRows` from `lib/admin/paged.ts` for any admin read that must see every row.
- No migration, env var or RPC change.
