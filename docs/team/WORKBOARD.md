# WORKBOARD

> What is happening **right now**. Keep each section short — details belong in `sessions/`.
> Status per feature lives in `../PHASE1_STATUS.md`. Rules: `README.md` in this folder.

**Last updated:** 2026-12-19 · by Rendyll with Claude Code (F7.4 support contact; Padeliver parcel cases merged)

## Dev A — Rendyll · in progress

<!-- Only Dev A edits this block. One line per item: ID · branch · state · note -->
- Pabili flow v3 (F2.1 / F2.5 / F2.6 / F3.4) · `docs/pabili-flow-v3-spec` · 2026-12-19 · spec drafted, not approved · `docs/superpowers/specs/2026-12-19-pabili-flow-v3-design.md`: 4-step order stepper + recent orders + Order again, item photos, rider fast receipt (camera → total → swipe), "I'm here" within 200 m + 4-digit handoff code checked on the server + 5-min fallback for ops review · no new errand status, code check behind an ops switch so installed builds keep working · decisions 2026-12-19: rider-picks-store keeps the fixed no-store fee, no customer trip fee, code on every errand, abono repayment deferred · **PR 1 touches `request.tsx`: coordinate with Dev B**
- F7.4 support contact (pilot-safety PR 4) · `feat/F7.4-support-contact` · 2026-12-19 · merged to staging (#80) · ops sets a support phone / Facebook link in admin Settings; Call Norte / Message on Facebook buttons wherever the app says to contact Norte, before sign-in too · migration `20251226090000` on hosted 2026-12-19 · **ops must enter the real phone / Facebook link in admin Settings** · no button until ops enters a value · not tried on a phone
- F3.4 / F7.4 Padeliver parcel cases (ADR-049) · `fix/padeliver-cancel-case` · 2026-12-19 · merged to staging (#78) · an ops cancel of a Padeliver in `picking_up`/`in_transit` opens a parcel "to settle" case (custody only, no amounts; reuses `errand_cancel_cases` with `kind`); admin To settle list shows it and offers parcel outcomes · migration `20251225090000` on hosted 2026-12-19
- Photo leftovers · `fix/photo-leftovers` · 2026-12-19 · merged to staging (#76) · riders' retaken/refused receipt photos and replaced drop-off photos are removed once the real one is recorded; a retried chat send uploads its photo once · migration `20251224090000` on hosted 2026-12-19, app change ships with the next build · not tried on a phone
- Tooling guards · `chore/tooling-guards` · 2026-12-19 · merged to staging (#77) · admin server client is `server-only` (a client import fails the build); `pnpm verify` now builds the admin and bundles the app (`build:check`, ~3 min); check-tests also fails a test that kept its title but asserts less · no migration, no app change
- Settle amount · `fix/settle-receipt-lookup` · 2026-12-19 · merged to staging (#72) · a failed receipt lookup no longer shows fees alone as the amount to collect; the settle step shows Retry and Complete stays off · app only, no migration · not tried on a phone
- No give-back after pickup (ADR-048) · `fix/padeliver-pickup-proof` · 2026-12-19 · merged to staging (#75) · a Padeliver can't be given back once the rider taps Head to pickup (rider or 30-min timeout); a stalled pickup is flagged Stuck · migration `20251223090000` on hosted 2026-12-19 · no app build needed
- Offline sign-out · `fix/rider-offline-sign-out` · 2026-12-19 · merged to staging (#74) · riders (and customers) can sign out without signal; the phone signs out locally and an online rider is cleaned up by `expire_stale_jobs` · app only, no migration · not tried on a phone
- Payment choice · `fix/payment-choice-reset` · 2026-12-19 · merged to staging (#73) · the Pabili form no longer resets the customer's own payment pick when their record loads late or a reload fails; it re-suggests only when the budget crosses the limit · app + shared rule, no migration · not tried on a phone
- CI by hand only (ADR-047) · `chore/actions-manual-only` · 2026-12-19 · merged to staging (#71) · Actions minutes for the month ran out; `ci.yml` and `nightly-e2e.yml` only run when started by hand; run `pnpm verify` before a PR (+ `pnpm test:db:hosted` for SQL)
- Rider photo uploads · `fix/rider-photo-uploads` · 2026-12-19 · merged to staging (#70) · photos shrunk to 1600 px and re-saved without EXIF/GPS before upload; a re-submitted receipt or drop-off photo is uploaded once · app only, no migration · not tried on a phone
- Audit fixes · #62, #63, #64, #66, #67, #68 merged to staging 2026-12-17 · receipt photo check, no tips, errand-bound rider list (#62), rider location checks (#63), job timeouts + admin Stuck badge (#64), riders can't cancel (#66), 12% commission pinned (#67), suspended-customer notice (#68) · migrations `20251219090000`–`20251222090000` **on hosted 2026-12-17**; cron `expire-stale-jobs` running, first run cancelled 7 unpicked Pabili requests from 3–10 Dec · **next: deploy admin (Errands page needs `status_changed_at`) and ship a new app build — installed builds can't pick a rider until updated (#62)**
- Pilot safety (plan `docs/superpowers/plans/2026-12-13-pilot-safety.md`, 4 PRs) · started 2026-12-13 · PR 1 (#54) and the KYC query fix (#57) merged to staging · PR 2 F5.2 (#58) merged and migration `20251217090000` on hosted 2026-12-16 · rider gives a job back before buying, riders with a location older than 10 min not offered · PR 3 F6.5 (#60) merged and migration `20251218090000` + `send-push` v4 on hosted 2026-12-16 · the customer approves a receipt above 110% of the budget · **next: phone check of giving a job back and going over budget, then PR 4 F7.4 support contact**
- F1.13 / F1.14 / F5.7 / F6.4 / F5.5 · **merged to staging 2026-12-12** (PRs 48, 49, 50, 51), migration `20251212090000` and `send-push` on hosted · one app "Norte" (ADR-043), welcome choice (ADR-044), rider tabs + earnings, in-errand chat (ADR-038) · nightly emulator flows pass, chat included · **next: phone check with the dev build** (`pnpm live`): customer account, repeated sign-in/out, a push each way, a chat with a photo, reports in admin · logs `sessions/2026-12-12-rendyll-{one-app,welcome,rider-tabs,chat}.md`
- F5.6 part 2 · merged to staging (PRs 45, 46) · **on in hosted 2026-12-11** (migration, `send-push`, secret, `push_settings`); rider dev build done, **push seen arriving on a phone 2026-12-11** · push with the app closed (ADR-032): EAS build setup (`eas.json`, dev client), `push_tokens` + `send-push` Edge Function, token registration + tap routing
- F1.12 · `feat/F1.12-app-lock` · built 2026-12-10, PR to staging · app lock: one SMS per phone, then PIN/fingerprint; riders required (ADR-042, spec `docs/superpowers/specs/2026-12-10-app-lock-design.md`) · not yet tried on a phone
- ~~F1.4/F1.5 · `feat/rendyll-phase2`~~ · merged; `kyc-upload` v2 on hosted
- F1.8 · `feat/F1.8-rider-trust-lock` · merged to staging (PRs 9, 10); follow-up audit + pending-rider fix in PR 14 · on hosted
- F3.1 / F3.3 / F7.5 · `docs/maps-distance-fees` · started 2026-12-03 · OpenFreeMap maps + distance-based fares configured per zone (ADR-025/026, `docs/plans/maps-distance-fees.md`) · step 1 docs (PR 15) · step 2 fare config + admin editor merged (PR 16) · step 3 quotes (server) merged (PR 17) · step 4 app map + pins + quote UI on `feat/F3.3-map-ui` (PR 18) · fare + quote migrations applied to hosted 2026-12-03
- ~~Pilot hardening docs · `docs/pilot-hardening`~~ · merged (PR 20) · ADR-027…032 (fastest rider, commission credit, service fee, Google Routes later, fare guards + proof of delivery, push), `docs/PILOT_CHECKLIST.md`, `docs/plans/pilot-hardening.md`
- ~~F1.10 · `feat/F1.10-admin-send-back`~~ · merged to staging (PR 23) · admin "Send back" for a pending rider (reason), missing photos called out in the KYC queue · migration `20251204110000` applied to hosted 2026-12-04 · the tier-2 test rider was not stuck (unit photo on file, all 7 photos approved): just approve them
- F5.6 · `feat/F5.6-push-live-status` · part 1 merged to staging (PR 24) 2026-12-04 · live errand status (Realtime), Activity list, customer Cancel, in-app pick alert · migration `20251204120000` applied to hosted 2026-12-04 · customers can no longer cancel once shopping starts (migration `20251204130000`, applied to hosted) · F7.4 admin Errands → Cancel with a reason (migration `20251204140000`, applied to hosted) · "To settle" cases for goods the rider paid for on a cancelled errand (migration `20251204150000`, applied to hosted) · receipt photo camera-only · part 2 (push) needs an Expo/EAS project + FCM + dev build
- F6.3 / F6.4 / F7.6 · `feat/F6.3-rider-credit` · P4 rider commission credit (ADR-028) built: ledger, GCash top-up + admin Top-ups page, Riders → Adjust, Settings, rider Commission credit screen, online/accept guards, hold → charge / release · merged (PR 25); migrations on hosted 2026-12-04 · ops still to set Norte GCash in Settings and give riders credit. Then P6, P7, P8 in order, each its own PR
- F3.3 / F2.9 · `feat/F3.3-fare-guards` · started 2026-12-04 · P6: fare guards (pins in zone, short-trip minimum, max distance, no-store fee), Pabili service fee by budget band (ADR-029), revoke old `create_errand` from apps · built + tested (SQL 545 on hosted, rolled back) · merged (PR 26) · migration `20251204180000` on hosted 2026-12-04
- F3.4 · `feat/F3.4-proof-of-delivery` (stacked on PR 26) · started 2026-12-04 · P7: drop-off photo before settling, rider "Pin was wrong" report, ops review in web-admin · built + tested (SQL on hosted, rolled back) · merged (PR 27) · migration `20251204190000` on hosted 2026-12-04
- ~~F3.1 / F3.4 · `feat/F3.1-padeliver-form`~~ · P8 Padeliver form, rider pickup flow, optional seller-paid proof · merged (PR 28) · migration `20251205090000` on hosted 2026-12-05 · not yet tried on a phone
- ~~F7.x admin UI · `feat/admin-ui-refresh`~~ · merged to staging (PR 30) · started 2026-12-05 · web-admin visual pass to match the mobile kit (graphite page headers, stat tiles), dashboard charts on Recharts · no behaviour, schema or RPC changes
- ~~F1.2 / F1.11 / F2.4 (partial) · `feat/F1.2-customer-trust`~~ · merged to staging (PR 32) 2026-12-05 · customer name + privacy consent, ₱300 starter cap with "I'll pay the store myself", rider-visible track record, customer suspend + no-show marking (ADR-033) · 4 migrations `20251206090000`–`20251206120000` **on hosted** 2026-12-05 · **next: redeploy web-admin from staging, then ship the mobile build** · not tried on a phone or in the browser · open: final privacy notice text (launch blocker), per-customer total cap vs per errand, seller proof on pay-the-store Pabili
- Design round 2026-12-07 · `docs/design-round-2026-12-07` · specs approved (`docs/superpowers/specs/2026-12-07-*`), ADR-034…040, docs updated, `docs/RISK_SCENARIOS.md` · build order, each its own plan and PRs:
  1. ~~**Test hardening** (ADR-034)~~ · **merged to staging (PR 36) 2026-12-10**: permission matrix + per-actor SQL, property tests, races, HTTP flows on every PR, nightly Playwright (admin, daily) and Maestro (mobile, Mon/Thu; scheduled runs start only once `nightly-e2e.yml` is on `main` and check out `staging`, until then run it with `workflow_dispatch`), lint ratchet (`--max-warnings` mobile 168, web-admin 2, shared 0; `docs/team/LINT_BASELINE.md`), `docs/RISK_SCENARIOS.md` · adds migration `20251207090000_permission_fixes.sql` (revokes EXECUTE on 35 internal triggers/helpers, found by SQL `permission_matrix`) · **on hosted** 2026-12-10 · next: get `nightly-e2e.yml` onto `main` so the schedule starts
  2. **Pabili ordering v2** (F3.1 Google maps, F3.3 road distance, F2.7 store list, F5.5 cancel by agreement; ADR-035–038) · claimed · **touches the Pabili form (`request.tsx`): coordinate with Dev B's Request-screen work on `xyp-frontend` before starting**
  3. **Rewards and ratings** (F9.1–F9.4, F7.3; ADR-039/040) · claimed
- Staging check · `docs/staging-check-2026-12-10` · started 2026-12-10 · no new features: refresh stale status docs, open `staging` → `main` (starts nightly e2e), redeploy web-admin from staging, click through `PILOT_CHECKLIST.md` in admin + app
- F1.1 · `feat/F1.1-semaphore-sms-hook` · started 2026-12-10 · P2 real SMS OTP: Supabase Send SMS Hook → Semaphore Edge Function, built and tested without credits; goes live once Semaphore credits + sender name are in place
- F7.5 follow-up · not started · Bogo fare locked per-km ₱5 + ₱2/km (2026-12-09, `PHASE1_LOCKED.md`), but "Delivery from ₱55" still shows in the customer app (home banner, store page, `StoreCard`) and the web-admin sidebar, read from `PHASE1_BOGO.deliveryFeeBasePhp`; make them follow the zone's fare config

## Dev B — _(set name + GitHub handle)_ · in progress

<!-- Only Dev B edits this block. -->
- F1.8 UI · `xyp-frontend` · done locally · web-admin Riders: suspend (reason) / reinstate + remark history; mobile review screen: rider's own history; shared `kyc-events` labels + tests
- ~~F3.3 fare zones · `xyp-frontend`~~ · dropped 2026-12-04 when staging was merged: staging's per-zone fare config + quotes (ADR-025/026) kept instead; our ₱55 / 3 km + ₱7/km can be set as a per-km zone fare in the Zones editor
- F1.7 unit photo · `xyp-frontend` · committed (`90f22c7`), not pushed · `vehicle_photo` on the Unit step for every tier, make/model/color dropped · **on hosted** 2026-12-03 (see below) · SQL tests not run (no Docker)
- Customer app UI · `xyp-frontend` · staging (to PR 33) merged in 2026-12-06 (`4cc218b`), not pushed · Request screen hides the form while an errand is active, now with the pay-the-store choice · not checked in the app
- Logo + splash · `xyp-frontend` · committed `7ee62b1`, not pushed · winged-F mark in Electric Blue (`packages/shared/src/brand/logo.ts`, assets, app icons) wired into the mobile auth hero, splash and the admin sidebar/login · adds `react-native-svg` + `expo-splash-screen` · animated launch splash built (`docs/superpowers/plans/2026-12-09-splash-screen.md`); splash → sign-in flight hand-off and header lockup checked by the developer on a phone (Expo Go); native splash/icons still need a dev build · log `sessions/2026-12-09-torresypther-logo.md`
- Auth flow + splash → Home · `xyp-frontend` · committed `88da810`, not pushed · one entry rule (`src/lib/entry-route.ts`) for launch, Code and Name steps; riders skip the gate; signed-in launch flies the splash into the Home header mark · not checked on a phone · log `sessions/2026-12-10-torresypther-auth-flow-splash.md`
- ~~F5.2 Home map · `xyp-frontend`~~ · merged to `main` via PR 43 · interactive rider map fills the customer Home header (place button on the logo row, live pill, recenter), "Riders are ready now" card above the tab bar, stores scroll sideways; no search/delivery price (`HomeHeaderMap`) · collapsing map header · Request form shortcuts (quick items, auto category, budget presets) · F5.3 location push filter + position watch (not tried on a phone) · fix: name/location no longer asked on every sign-in · Home map centres on the customer, one-finger pan, no page scroll while panning · migration `20251210090000` on hosted, migration `20251210090000_nearby_riders_preview.sql` on hosted 2026-12-10 (SQL test 10/10 on hosted, rolled back); branch now also carries `20251207090000_permission_fixes.sql` copied from `main` · rls-reviewer findings fixed
- UI/UX plan · `docs/plans/2026-12-10-ui-ux-enhancements.md` · W1–W6 from 3 audits · **needs both devs on D1–D5** before W1.1/W1.2/W4.6
- ~~Tab bar · `xyp-frontend`~~ · merged to `main` via PR 43 · only the active tab is labelled, in blue
- F7.3 ratings part 1 + tracker fixes · `xyp-frontend` · built 2026-12-14, committed `dbe57c7`, not pushed · taken over from Dev A's "Rewards and ratings" claim with the developer's OK (tell Rendyll) · migration `20251214090000_errand_ratings.sql` **on hosted 2026-12-14** (SQL `errand_ratings` 34/34 + `permission_matrix` 11/11 there first, rolled back) · app code still uncommitted · customer "How was your rider?" card, Activity "Rate rider" pill, ★ average in the picker · status-card stepper no longer overflows (kit `StepProgress`, also the rider job card and onboarding header) · opening an errand no longer flashes the order form · plan `docs/superpowers/plans/2026-12-14-rider-rating-and-tracker-fixes.md` · log `sessions/2026-12-14-torresypther-ratings.md`
- Chat motion polish (F5.5 files, Rendyll's) · `xyp-frontend` · committed `ceaae65` on `xyp-frontend`, not pushed · bubbles spring in, send/seen/report motions, reduced-motion aware · tell Rendyll
- F9.5 suki riders · `xyp-frontend` · **built 2026-12-14, committed `dbe57c7`, not pushed** · ADR-045: customer saves a rider after 3 delivered errands (max 10), books them in one tap (nickname removed by `20251216090000`, on hosted); rider list stays nearest first · migration `20251215090000_customer_sukis.sql` **on hosted 2026-12-14** (SQL `customer_sukis` 40/40 + `permission_matrix` 11/11 on hosted, rolled back) · F9.x is Dev A's claim: taken as new F9.5 (tell Rendyll) · plan `docs/superpowers/plans/2026-12-14-suki-riders.md` · checked in the browser prototype (suki card, Home row, one-tap booking, Your suki screen) · next: rider notice text → phone check
- EAS (F5.6) · `xyp-frontend` · own project `@xy_pher/norte` in `apps/mobile/app.config.ts` + own Firebase `norte-mo` in `google-services.json`, **both uncommitted, don't merge** · FCM V1 key on EAS · first build failed (run from repo root) · next: `EXPO_PUBLIC_SUPABASE_ANON_KEY` on EAS, `development` build from `apps/mobile` · log `sessions/2026-12-13-torresypther-main-sync-eas.md`

## Up next (shared, ordered)

<!-- Claim by moving a line into your own block. Strike through (~~) instead of deleting. -->

**Pilot hardening (decided 2026-12-04, `docs/plans/pilot-hardening.md`; each its own PR):**

- P1. ~~F1.10 admin "Send back"~~ · merged (PR 23), on hosted
- P2. F1.1 real SMS OTP (Semaphore)
- P3. F5.6 push notifications, live errand status, Activity list, customer cancel
- P4. F6.3 / F6.4 / F7.6 rider commission credit: ledger, GCash top-up approval, online/accept guards, hold → deduct / release
- P5. F2.8 Fastest rider offers
- P6. F3.3 fare guards + F2.9 service fee bands; revoke `create_errand`
- P7. F3.4 proof of delivery + "Pin was wrong"
- P8. F3.1 Padeliver form

**Earlier list** (still valid unless struck; folded items point to P-numbers):

0. Rider flow (ADR-022), in order: ~~F1.8 trust lock~~ → KYC experience (remark history, admin rider page, suspend UI, OTP resend, **F1.7 clearances**) → F1.9 profile + edit requests → live operations (Realtime, hide busy/stale riders) → push alerts (→ P3)
1. ~~Run `node setup/claude-code/install.mjs`~~ (done 2026-12-01, Rendyll) — **commit `.claude/` + `.mcp.json` + `.github/`**; Dev B just pulls. Both: set `SUPABASE_PROJECT_REF`, review ADR-019/020/021
2. Infra: ~~apply migrations to hosted, deploy `kyc-upload`~~ (done 2026-12-02, Rendyll; `20251202120000`–`20251203100000` + `kyc-upload` v2 done 2026-12-03, Torresypther) · fill `supabase/seed.sql`
3. F2.4 settlement-mode selector + server eligibility
4. F6.5 receipt-mismatch approval
5. F2.2 show rider name/avatar in picker
6. F3.1–F3.4 Padeliver end-to-end (Sprint 3) (→ P7, P8)
7. ~~`ledger_entries` + `payment_intents` migrations (F6.3/F6.4)~~ (→ P4, `rider_credit_ledger`), then F6.2 manual GCash proof
8. RLS/RPC integration tests for float reserve/release + rider-pick races; lint in CI
9. F1.7 extra clearances (Barangay / NBI-Police) — ADR-021; unit photo done
10. Brand follow-through (old-palette hexes done 2026-12-01): ~~load Figtree in mobile~~ (done 2026-12-02, `xyp-frontend`), replace hard-coded slate grays in mobile screens with tokens, final logo/app-icon assets

## Blocked / needs the other dev

- **Palette:** docs now follow ADR-024 (Sunset Coral / Graphite Navy) — Rendyll to confirm or say otherwise
- **Top-ups:** which Norte GCash account receives rider top-ups, and who approves them (`OPEN_QUESTIONS.md` #10)
- ~~Git remote still `devsdotio/sugo`~~ — repo is now `devsdotio/norte` (GitHub redirects); update local `origin` URLs when convenient
- `supabase/config.toml` `site_url` uses port 3000; web-admin runs on 3001
- CODEOWNERS / CONTRIBUTING still have placeholder handles

## Recently finished (last ~2 weeks, newest first)

- 2026-12-13 · Torresypther · `xyp-frontend` fast-forwarded to `main` (PR 53); deps installed, typecheck + 896 tests pass
- 2026-12-12 · Rendyll · One app "Norte" with a welcome choice, rider tabs + earnings and in-errand chat (PRs 48–51). Dev B: the hold on `entry-route.ts`, `rider-entry.tsx`, `launch-ready.ts`, `auth-context.tsx` and the `(auth)` screens is over
- 2026-12-10 · Rendyll · Merged Dev B's winged-F logo + launch splash into staging (PR 39); `xyp-frontend` has nothing left that staging lacks
- 2026-12-10 · Rendyll · Test hardening (ADR-034, PR 36): permission matrix, wrong-actor SQL, property + generated fare tests, races, whole-flow scripts, lint ratchet, nightly Playwright + Maestro; migration `20251207090000` on hosted. Bogo delivery fee locked per-km ₱5 + ₱2/km (`PHASE1_LOCKED.md`)
- 2026-12-09 · Torresypther · Winged-F logo + launch splash (draw → converge → fly into the sign-in header), committed `7ee62b1`

- 2026-12-06 · Torresypther · Tab bar: active tab labelled in blue, others icon-only (`ede529b`, not pushed)
- 2026-12-06 · Torresypther · Merged staging (customer trust, PR 32–33) into `xyp-frontend`; Request-screen conflict resolved

- 2026-12-05 · Rendyll · Customer trust (F1.2 / F1.11 / F2.4 partial, PR 32): name + privacy consent, ₱300 starter cap, rider track record, admin Customers page; migrations on hosted
- 2026-12-05 · Rendyll · Realtime fix: rider errands channel crash (PR 31)
- 2026-12-05 · Rendyll · Admin UI refresh, dashboard charts (PR 30)
- 2026-12-03 · Torresypther · Rider registration: ID number formatted per ID type, sample placeholders, pending-review dialog after submit, step-strip / a11y fixes
- 2026-12-03 · Torresypther · Hosted: applied `20251202120000_customer_addresses`, `20251203090000`, `20251203100000`; `kyc-upload` v2 (accepts `vehicle_photo`)
- 2026-12-03 · Torresypther · F1.7 unit photo for every tier, make/model/color dropped (`90f22c7`)
- 2026-12-03 · Torresypther · Rider registration: inputs kept on Back, pinned step strip, save-time validation (`20251203090000`), friendly RPC errors (`dc8f5e2`)
- 2026-12-01 · Rendyll · F1.8 trust lock: one account per person, KYC gates, RPC-only rider writes, SQL tests (173), e2e script, test guard in CI
- 2026-12-01 · Rendyll · Verified the blueprint-alignment tree: typecheck/tests pass, fixed `app.config.ts`, removed remaining old-palette colors, heading weights
- 2026-12-01 · Claude · Blueprint ↔ repo alignment (ADR-019/020/021), blueprint brand applied, AI workflow (`setup/claude-code/`, `docs/team/`, Obsidian index)
- 2026-12-01 · Rendyll · KYC v2 (per-document review, in-app camera, unit details, duplicate flags) + `kyc-upload` re-encode (ADR-017/018)
