---
date: 2026-12-30
dev: Rendyll
agent: claude-code
branch: feat/F4.1-pasakay-foundations
features: [F4.1, F4.5]
---

# Pasakay Part 1: ride settings, official fares, ride permits (off by default)

## Goal
Lay the groundwork for Pasakay passenger rides, tricycle and motorcycle, without anyone being able to book one.
That means switches per zone, official fare tables, the Pasakay commission and discount, and ride permits with admin review.
Booking and the trip (Part 2) and the tricycle terminal queue (Part 3) come later, each with its own plan.

## Done
- **Concept agreed with Rendyll:**
  - Both tricycles and motorcycles, each switched off per zone until its permits exist.
  - Official fares: the city ordinance for tricycles, LTFRB for motorcycles. Norte earns a commission from rider credit and charges no booking fee.
  - TODA queue at terminals; Fastest rider / Pick my rider elsewhere.
  - Rides are their own job kind (not a third errand kind).
  - Discount (senior, PWD, student) ticked by the passenger and ID-checked by the driver, with commission on the discounted fare.
  - One booking holds the tricycle (regular or special trip).
  - Drivers who rent their unit are allowed with an operator authorisation.
- **Design and plan:**
  - `docs/superpowers/specs/2026-12-30-pasakay-design.md`
  - `docs/superpowers/plans/2026-12-30-pasakay-part1-foundations.md`
- **PR [#190](https://github.com/devsdotio/norte/pull/190)** → `staging`, **open, not merged**: "Merge only after both developers accept ADR-069".
- **Shared:** `packages/shared/src/domain/rides.ts` and `ride-fares.ts` (+ tests, `ride-fare-cases.json`), plus `PHASE1_BOGO` ride defaults.
  - Commission in permille: default 120, max 300. Discount: default 200.
  - Tricycle up to 6 passengers (`TRICYCLE_MAX_PASSENGERS`), motorcycle 1.
  - Expiry is valid through the date in Asia/Manila.
  - `rideApplicationNeedsReview` decides when a rider's changes send permits back to review.
- **Migration `20260120090000_pasakay_ride_settings_fares.sql`:**
  - Tables `zone_ride_settings` and `zone_ride_fare_config` (append-only); column `payment_settings.ride_discount_permille`.
  - Functions `ride_fare_for`, `ride_commission_for`, `admin_set_zone_ride_fare`, `admin_set_zone_ride_settings`, `admin_set_ride_discount`, `zone_ride_types`.
  - A motorcycle can't be switched on without `platform_authorized`; no type can be switched on without a fare.
- **Migration `20260121090000_pasakay_ride_permits.sql`:**
  - Tables `rider_ride_profiles` and `rider_ride_permits`.
  - Functions `rider_apply_ride_type`, `ride_permit_record_upload`, `admin_review_ride_permit` and `rider_ride_eligible`.
    - `admin_review_ride_permit` has **six arguments**: the last, `p_expected_uploaded_at`, pins the review to the upload the admin saw.
  - Permit photos are covered by the KYC purge.
- **Edge Function `ride-permit-upload`** (`index.ts`, `permit.ts`, + test). It shares the new `supabase/functions/_shared/kyc-image.ts` with `kyc-upload`, which now imports it.
- **Admin:**
  - Zones → Passenger rides card: switches, fares and commission.
  - Settings → Passenger discount card.
  - New Ride permits page with a sidebar badge.
  - Code in `apps/web-admin/src/lib/admin/rides.ts` and `components/rides/*`.
- **App:** a rider Passenger rides screen (`app/(rider)/ride-permits.tsx`, `src/lib/ride-permits.ts`, `src/modules/rides/*`), plus the prototype backend. It is shown only to KYC-approved riders.
- **Docs:**
  - **ADR-069 (Proposed)** in `DECISIONS.md`.
  - `AGENTS.md` rule 6 and repo map (91 files, head `20260121090000`, not on hosted).
  - `BLUEPRINT_ALIGNMENT.md` K3.
  - `FEATURES.md` and `PHASE1_STATUS.md` (F4.4 not started).
  - `DATABASE.md` §3d, `MODULES.md`, notes in `PHASE1_LOCKED.md` and `PRODUCT.md`.
- **Merged `staging` (#175–#188) into the branch.** The one conflict was `apps/web-admin/src/app/(admin)/zones/page.tsx`: I kept Dev B's `ZonesWorkspace` layout and put the Passenger rides cards below it.

## Decisions
- ADR-069 moves Pasakay into Phase 1, switched off per zone. It stays **Proposed** until both devs accept it.
- **Motorcycles:** eligibility ignores the franchise zone, and the vehicle tier isn't checked; the admin checks the OR/CR.
- **Changes that send permits back to review:** a change of town, passenger limit, or tricycle ownership. A motorcycle ownership-only change doesn't.
- **Admin review:**
  - Refused if the permit changed since the admin opened it.
  - Approve is disabled when the photo can't be signed.
  - Permit photo links last 15 minutes.

## Not done / loose ends
- **#190 waits for ADR-069 acceptance.** After merge, `npx supabase db push --linked` for the two migrations (after `pnpm test:db:hosted --with-migration …`).
- **Deploy gate for `ride-permit-upload`:**
  - run `deno check` on both `ride-permit-upload/index.ts` and `kyc-upload/index.ts`;
  - smoke-test both;
  - **redeploy `kyc-upload` with it**, because they share the image code.
- **Manual after the migrations are on hosted:**
  - the admin click-through: switch-on rules, discount, permit approve and reject, the badge;
  - confirm the PostgREST foreign-key embed hints.
- **Before Part 2 (from `rls-reviewer`):**
  - commission and discount changes keep no history, so snapshot the rate on each ride or add an append-only log;
  - `rider_ride_eligible` doesn't check the zone switch or `platform_authorized`, so matching must check it, or the function should join `zone_ride_settings`;
  - the upload function needs a P0001 allow-list;
  - `zone_ride_types` should honour `service_zones.enabled`.
- **Deferred minor items:**
  - **Admin:**
    - Approve stays on if a signed photo fails to load in the browser.
    - `expires_on` has no upper bound.
    - Fare inputs give raw errors outside their ranges.
    - Literals duplicate shared limits, and the ride type labels are duplicated in the admin and app.
  - **App:** the permit list goes blank if the towns list fails to load.
  - **Server:**
    - Riders can read `reviewed_by`.
    - `created_by on delete set null` trips the append-only trigger, the same as `zone_fare_config`.
    - A leftover operator authorisation can stay in the queue.
- **Not ours:** `supabase/tests/stores.test.sql` fails 52/54 on hosted with or without this branch (checks 20–21, store visibility; likely hosted store data).
- **Rendyll, outside the code:**
  - ask Bogo City Hall whether app booking of tricycles needs its own permit (L7.7);
  - talk to one TODA before Part 3.

## Verification
- **After merging `staging`:** `pnpm verify` exit 0. shared 855, web-admin 270, mobile 659 tests; Edge Function tests and builds passed.
- **Before the merge:** `node scripts/test-db-hosted.mjs --with-migration <both>`, rolled back:
  - `ride_permits` 100/100
  - `ride_settings_fares` 69/69
  - `ride_fares_generated` 28/28
  - `permission_matrix` 11/11

  The only failure was `stores.test.sql` 52/54, which was already failing.
- **Reviews:**
  - a reviewer after each of the 7 tasks;
  - a whole-branch review, whose 2 important findings were fixed (`43250ee`) and re-checked;
  - `rls-reviewer` on both migrations: no blockers.

## For Dev B
- **Please read ADR-069 in `DECISIONS.md` on #190 and accept or push back.** Pasakay can't merge without both of us.
- **Ride tables:** `zone_ride_settings`, `zone_ride_fare_config`, `rider_ride_profiles` and `rider_ride_permits` are new (on #190, not on hosted). They are only touched through the RPCs listed above.
- **Zones page:** I merged your `ZonesWorkspace` redesign into the branch. The Passenger rides cards sit below it in `zones/page.tsx`; restyle them freely.
- **`kyc-upload`** now imports `_shared/kyc-image.ts`. If you change KYC image handling, check `ride-permit-upload` too.
- **Rides stay switched off** even after merge until ops sets a fare and turns a type on, and motorcycles need `platform_authorized`.
