---
date: 2026-12-23
dev: Rendyll
agent: claude-code
branch: feat/F7.5-fare-lock
features: [F7.5]
---

# F7.5 fare change confirmation (#102)

## Goal
The Bogo fare isn't final, so it stays configurable in admin — but changing it must not be one click, for the admin or a developer. Also replace the stale "Delivery from ₱55" labels with the zone's real fare.

## Done
- **Migration `20260105090000_fare_change_confirmation.sql`**: `admin_set_zone_fare(p_admin_id, p_zone_id, p_config, p_note, p_expected_version_id, p_confirm_zone_name)`; the old 4-argument version is **dropped**. Check order: admin → reason (trimmed, 10–500 chars, now required) → zone row `for update` → zone name equals trimmed input (case-sensitive) → expected id equals the zone's newest `zone_fare_config` version (`created_at desc, id desc`; null = stale) → existing validation → refuse a config identical to the current one. Pricing (`fare_for_distance`, quotes, errands) unchanged; `service_zones.delivery_fee_base_centavos` still set to the 0 m fee.
- **SQL tests**: new `supabase/tests/fare_change_confirmation.test.sql`; 18 existing files updated to the new signature (setup calls that set the seed fare skip only "This is the same as the current fare."), logged in `docs/team/TEST_CHANGES.md`.
- **Admin** (`apps/web-admin`): `lib/admin/fare-review.ts` (`fareChangeReview`, `FARE_REVIEW_KM`, reason limits); `components/zones/fare-editor.tsx` + `fare-review-step.tsx` — read-only → **Change fare** → edit with reason → review (rules highlighted, fees old → new → diff, red warnings: ≥50% change, ₱0 fee incl. shortest trip, shorter max distance) → type zone name → **Save new fare**; **Start again from the latest fare** after a stale refusal. `setZoneFare`/`saveZoneFareAction` take note, expected version and zone name; friendly errors for each SQL message (`lib/friendly-error.ts`).
- **"Delivery from" labels**: mobile `src/lib/zone-fare.ts` (`fetchDeliveryFromCentavos`, `deliveryFromLabel`) used by `app/(customer)/store/[id].tsx`; admin sidebar via `fetchDeliveryFromCentavos` in `lib/admin/fares.ts`. Both hidden if unreadable. `PHASE1_BOGO.deliveryFeeBasePhp` is now only the shared seed + prototype backend.
- **Race** in `scripts/e2e/races.mjs`: two saves on the same version at once → exactly one lands (local stack only).
- **Docs**: ADR-026 addendum, PHASE1_LOCKED, PHASE1_STATUS, FEATURES, DATABASE, AGENTS (head `20260105090000`, 69 files), PILOT_CHECKLIST O1 → needs re-check.
- Spec `docs/superpowers/specs/2026-12-23-fare-change-confirmation-design.md`, plan `docs/superpowers/plans/2026-12-23-fare-change-confirmation.md`.

## Decisions
- Confirmation only (Rendyll): no waiting period and no second approver while there is one admin; a change applies at once. Recorded as an ADR-026 addendum. A second-approver step can slot into the same flow when a second admin exists.
- The review warns on a ₱0 fee at 0 m too, since that's the "Delivery from" fee.
- A zone with no fare version can't get its first one through this function (every zone is seeded); a future new-zone flow needs a seed step.

## Not done / loose ends
- Not on hosted; not tried in a browser; the new race hasn't run (needs local Docker).
- Deferred minors still open after #104: no Playwright test of the fare flow (needs the migration on hosted); no red warning for Pabili no-store fee jumps (the row is still highlighted).

## Verification
- `pnpm verify` passed before merge; after merge on `staging`: `pnpm typecheck` clean, `pnpm test` shared 700, mobile 459, web-admin 94.
- Hosted SQL, rolled back, with all 7 unpushed migrations (`20260103*`, `20260104*`, `20260105090000`): 44/45 files ok incl. `fare_change_confirmation` 35/35 and all 18 edited files; `permission_matrix` fails only on the 22 voucher functions already on hosted.
- rls-reviewer: no blocking findings. Per-task reviews + final whole-branch review + fix re-review.

## For Torresypther
- `admin_set_zone_fare` has a **new 6-argument signature**; the 4-argument one is gone. Any new caller needs a reason, the expected version id and the zone name.
- Order: your voucher branch into `staging` → `db push` (audit, Xendit, this migration; Rendyll's OK) → **admin deploy** → app build. Between the push and the admin deploy the old admin can't save fares.
- Tests that set a fare must change it to something different from the current fare, or catch only "This is the same as the current fare."

## Later the same day: admin polish (#104)
- Branch `fix/F7.5-fare-admin-polish`, merged to `staging`. Admin and tests only, no SQL.
- `components/zones/fare-editor.tsx`, `fare-review-step.tsx`: focus moves to each step's heading (now `h3`) or the Saved notice on step change, not on page load; the edit preview uses `components/credit/money` `peso` like the review; zone-name mismatch hint + `aria-invalid`; `th scope="col"`.
- `lib/admin/fare-review.ts` `fareReasonLength`: code points after trimming, as Postgres `char_length` counts; used by the counter and `setZoneFare`. New test.
- `lib/friendly-error.ts`: the stale message points to **Start again from the latest fare**; `friendly-error-fares.test.ts` edited to match, logged in `docs/team/TEST_CHANGES.md`.
- `scripts/e2e/races.mjs`: the fare race restores the starting fare in `finally`. `apps/mobile/src/lib/zone-fare.test.ts`: checks the `service_zones` / Bogo slug / `enabled` filters.
- Checks: admin typecheck, 95 tests, lint (2 existing warnings), build; mobile typecheck; `check-tests` 2971 in place. After merge on `staging`: `pnpm typecheck` clean, `pnpm test` shared 700, mobile 460, web-admin 95. Race only `node --check`; not tried in a browser.

## Later the same day: release to main (#106)
- `staging` → `main` release PR #106 merged (ADR-052): audit fixes, F6.3 Xendit (#98, #100), F7.5 (#102, #104) and handoff docs (#97–#105). `main` and `staging` have identical files; `main` is 2 merge commits ahead (no file changes).
- Hosted is unchanged: the seven migrations (`20260103*`, `20260104*`, `20260105090000`) still wait for `xyp/customer-vouchers` → staging, then `db push` (Rendyll's OK). **Don't deploy the admin from `main` before the push** — the Top-ups page and fare saving need the new functions.
- Docs only since #104, so no new test run.
