# WORKBOARD

> What is happening **right now**. Keep each section short — details belong in `sessions/`.
> Status per feature lives in `../PHASE1_STATUS.md`. Rules: `README.md` in this folder.

**Last updated:** 2026-12-03 · by Torresypther with Claude Code (rider registration + unit photo; hosted deploy)

## Dev A — Rendyll · in progress

<!-- Only Dev A edits this block. One line per item: ID · branch · state · note -->
- F1.4/F1.5 · `feat/rendyll-phase2` · KYC v2 + `kyc-upload` Edge Function done locally · not deployed to hosted Supabase yet
- F1.8 · `feat/F1.8-rider-trust-lock` · merged to staging (PRs 9, 10); follow-up audit + pending-rider fix in PR 14 · on hosted
- F3.1 / F3.3 / F7.5 · `docs/maps-distance-fees` · started 2026-12-03 · OpenFreeMap maps + distance-based fares configured per zone (ADR-025/026, `docs/plans/maps-distance-fees.md`) · step 1 docs (PR 15) · step 2 fare config + admin editor done on `feat/F7.5-fare-config` (PR open) · step 3 quotes (server) on `feat/F3.3-delivery-quotes` (PR 17) · step 4 app map + pins + quote UI on `feat/F3.3-map-ui` (PR 18) · fare + quote migrations applied to hosted 2026-12-03

## Dev B — _(set name + GitHub handle)_ · in progress

<!-- Only Dev B edits this block. -->
- F1.8 UI · `xyp-frontend` · done locally · web-admin Riders: suspend (reason) / reinstate + remark history; mobile review screen: rider's own history; shared `kyc-events` labels + tests
- ~~F3.3 fare zones · `xyp-frontend`~~ · dropped 2026-12-04 when staging was merged: staging's per-zone fare config + quotes (ADR-025/026) kept instead; our ₱55 / 3 km + ₱7/km can be set as a per-km zone fare in the Zones editor
- F1.7 unit photo · `xyp-frontend` · committed (`90f22c7`), not pushed · `vehicle_photo` on the Unit step for every tier, make/model/color dropped · **on hosted** 2026-12-03 (see below) · SQL tests not run (no Docker)

## Up next (shared, ordered)

<!-- Claim by moving a line into your own block. Strike through (~~) instead of deleting. -->
0. Rider flow (ADR-022), in order: ~~F1.8 trust lock~~ → KYC experience (remark history, admin rider page, suspend UI, OTP resend, **F1.7 clearances**) → F1.9 profile + edit requests → live operations (Realtime, hide busy/stale riders) → push alerts
1. ~~Run `node setup/claude-code/install.mjs`~~ (done 2026-12-01, Rendyll) — **commit `.claude/` + `.mcp.json` + `.github/`**; Dev B just pulls. Both: set `SUPABASE_PROJECT_REF`, review ADR-019/020/021
2. Infra: ~~apply migrations to hosted, deploy `kyc-upload`~~ (done 2026-12-02, Rendyll; `20251202120000`–`20251203100000` + `kyc-upload` v2 done 2026-12-03, Torresypther) · fill `supabase/seed.sql`
3. F2.4 settlement-mode selector + server eligibility
4. F6.5 receipt-mismatch approval
5. F2.2 show rider name/avatar in picker
6. F3.1–F3.4 Padeliver end-to-end (Sprint 3)
7. `ledger_entries` + `payment_intents` migrations (F6.3/F6.4), then F6.2 manual GCash proof
8. RLS/RPC integration tests for float reserve/release + rider-pick races; lint in CI
9. F1.7 extra clearances (Barangay / NBI-Police / tier-1 vehicle photos) — ADR-021
10. Brand follow-through (old-palette hexes done 2026-12-01): ~~load Figtree in mobile~~ (done 2026-12-02, `xyp-frontend`), replace hard-coded slate grays in mobile screens with tokens, final logo/app-icon assets

## Blocked / needs the other dev

- **Palette:** `xyp-frontend` keeps Sunset Coral / Graphite Navy (ADR-024) instead of ADR-020's Volt Lime / Midnight Ink — confirm before this merges to staging
- ~~Git remote still `devsdotio/sugo`~~ — repo is now `devsdotio/norte` (GitHub redirects); update local `origin` URLs when convenient
- `supabase/config.toml` `site_url` uses port 3000; web-admin runs on 3001
- CODEOWNERS / CONTRIBUTING still have placeholder handles

## Recently finished (last ~2 weeks, newest first)

- 2026-12-03 · Torresypther · Rider registration: ID number formatted per ID type, sample placeholders, pending-review dialog after submit, step-strip / a11y fixes
- 2026-12-03 · Torresypther · Hosted: applied `20251202120000_customer_addresses`, `20251203090000`, `20251203100000`; `kyc-upload` v2 (accepts `vehicle_photo`)
- 2026-12-03 · Torresypther · F1.7 unit photo for every tier, make/model/color dropped (`90f22c7`)
- 2026-12-03 · Torresypther · Rider registration: inputs kept on Back, pinned step strip, save-time validation (`20251203090000`), friendly RPC errors (`dc8f5e2`)
- 2026-12-01 · Rendyll · F1.8 trust lock: one account per person, KYC gates, RPC-only rider writes, SQL tests (173), e2e script, test guard in CI
- 2026-12-01 · Rendyll · Verified the blueprint-alignment tree: typecheck/tests pass, fixed `app.config.ts`, removed remaining old-palette colors, heading weights
- 2026-12-01 · Claude · Blueprint ↔ repo alignment (ADR-019/020/021), blueprint brand applied, AI workflow (`setup/claude-code/`, `docs/team/`, Obsidian index)
- 2026-12-01 · Rendyll · KYC v2 (per-document review, in-app camera, unit details, duplicate flags) + `kyc-upload` re-encode (ADR-017/018)
