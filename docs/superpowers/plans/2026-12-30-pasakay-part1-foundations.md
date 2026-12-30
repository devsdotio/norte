# Pasakay Part 1 (foundations) implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Lay the switched-off groundwork for tricycle and motorcycle rides:
- ride types, with a switch for each zone;
- the official fare tables and the commission rate for each ride type;
- the passenger discount;
- drivers' ride permits: upload, admin review and expiry;
- the shared eligibility rule.

Nobody can book a ride yet.

**Architecture:**
- **Shared rules:** `@norte/shared` holds the ride types, the permit lists, eligibility, and fare, discount and commission math (Vitest, including property tests).
- **Database:** two migrations add append-only ride fare tables, zone ride settings, ride profiles and permits. Every write goes through `SECURITY DEFINER` RPCs, tested with pgTAP.
- **Upload:** a new `ride-permit-upload` Edge Function shares the image checks that `kyc-upload` does today.
- **Admin:** zone ride settings, fares, the discount, and a ride-permit review page.
- **Rider app:** a "Passenger rides" screen for applying and uploading permits.

**Tech Stack:** TypeScript, Vitest + fast-check, Postgres/Supabase (pgTAP), Deno Edge Functions, Next.js 15 admin, Expo React Native.

**Spec:** `docs/superpowers/specs/2026-12-30-pasakay-design.md` (Part 1 = Decided items 1–4, 7, 9–11, and the "Calls made" list).

## Global Constraints

- **Switches:** every zone ride setting defaults to **off**. A motorcycle type can't be switched on unless `platform_authorized` is true for that zone. No type can be switched on without a ride fare row for that zone and type.
- **Money:**
  - All money is `bigint` centavos.
  - Commission is stored as **permille**: default `120`, allowed `0–300`.
  - Discount is permille: default `200`, allowed `0–1000`.
  - Commission = `round(fare_after_discount × permille / 1000)`, using the same half-away-from-zero rounding as `commission_for_delivery_fee` (`round(x * 0.12)`).
- **Ride types:** `tricycle`, `motorcycle`. Discount categories: `senior`, `pwd`, `student`.
- **Passengers:** a motorcycle carries exactly 1. A tricycle carries `1..passenger_limit` from the rider's tricycle ride profile.
- **Expiry dates:** a permit with `expires_on = D` is valid through D in `Asia/Manila`, and expired from D+1.
- **Writes:**
  - Every write goes through a `SECURITY DEFINER` function with `set search_path = ''`.
  - Admin RPCs take `p_admin_id uuid` first, call `public.assert_admin_actor(p_admin_id)`, and are granted to `service_role` only.
  - Every new public function gets a row in `supabase/tests/permission_matrix.test.sql`.
- **RLS on every new table.** A rider reads only their own ride profile and permits; customers read nothing; admin reads through the service client.
- **Don't break what works:**
  - No errand, KYC or fare behaviour changes.
  - Existing tests are untouched, except where `docs/team/TEST_CHANGES.md` logs a deliberate change (`pnpm check:tests` must pass).
- **Values:** come from `PHASE1_BOGO` or the database, never literals in the UI.
- **Look:** the UI uses the existing kits (`apps/mobile` components, admin `@/components/ui`). No new colours or fonts.
- **Merge rule:** the PR targets `staging` and merges only after **both developers accept ADR-069**. Migrations go to hosted only after `pnpm test:db:hosted` passes.

## Review Focus

1. **A permit expiring today:** valid all of that day in Manila time, and expired at 00:00 the next day. Pinned in Task 1 (`rideEligibility`) and Task 3 (`rider_ride_eligible`).
2. **Approved permits but KYC isn't approved, or the customer/rider is suspended:** not eligible. Pinned in Task 1 and Task 3.
3. **Too many passengers:** a tricycle over its `passenger_limit`, or a motorcycle with anything but 1 passenger, gets no fare (`null`), never a wrong fare. Pinned in Task 1.
4. **A permit re-uploaded after approval:** goes back to `pending`, and the rider is ineligible until it's reviewed again. Pinned in Task 3.
5. **Two admins saving the same ride fare at once:** the second save fails with a version conflict and nothing is overwritten. Pinned in Task 2.

---

### Task 1: Shared ride rules (`@norte/shared`)

**Files:**
- Create: `packages/shared/src/domain/rides.ts`, `packages/shared/src/domain/rides.test.ts`
- Create: `packages/shared/src/domain/ride-fares.ts`, `ride-fares.test.ts`, `ride-fares.property.test.ts`
- Create: `packages/shared/src/domain/ride-fare-cases.json` (shared TS/SQL parity cases)
- Modify: `packages/shared/src/index.ts` (export both), `packages/shared/src/config/pilot-bogo.ts`

**Interfaces:**
- Produces, in `rides.ts`:
  - `RideType = { Tricycle: "tricycle", Motorcycle: "motorcycle" } as const`
  - `RidePermitKind`, with values: `mtop`, `toda_membership`, `operator_authorization`, `ltfrb_registration`, `professional_license`, `vehicle_or`, `vehicle_cr`, `passenger_helmet`, `ppai_insurance`
  - `requiredRidePermitKinds(type: RideType, isUnitOwner: boolean): RidePermitKind[]`
    - tricycle: `mtop, toda_membership, vehicle_or, vehicle_cr, professional_license, ppai_insurance`, plus `operator_authorization` when `!isUnitOwner`
    - motorcycle: `ltfrb_registration, professional_license, vehicle_or, vehicle_cr, passenger_helmet, ppai_insurance`
  - `ridePermitNeedsExpiry(kind): boolean`: false only for `passenger_helmet` and `operator_authorization`
  - `ridePermitKindLabels: Record<RidePermitKind, string>`, plus hints
  - `type RidePermit = { kind; status: "pending" | "approved" | "rejected"; expiresOn: string | null /* YYYY-MM-DD */ }`
  - `rideEligibility(input: { type; kycApproved: boolean; riderActive: boolean; isUnitOwner: boolean; franchiseZoneId: string | null; zoneId: string; permits: RidePermit[]; todayManila: string }) => { eligible: boolean; missing: RidePermitKind[]; expired: RidePermitKind[]; pending: RidePermitKind[]; reason: "ok" | "kyc" | "inactive" | "zone" | "permits" }`
  - `manilaToday(now: Date): string`
- Produces, in `ride-fares.ts`:
  - `RideFareConfig = { pricingModel: "flat" | "per_km" | "bands"; baseFeeCentavos; includedMeters; perKmCentavos; bands; roundingStepCentavos; maxDistanceMeters; perPassenger: boolean; specialTripFeeCentavos: number | null; sourceReference: string }`
  - `validateRideFareConfig(type: RideType, c: RideFareConfig): string[]` (an empty list means valid):
    - motorcycle requires `perPassenger = false` and `specialTripFeeCentavos = null`;
    - tricycle requires `perPassenger = true`;
    - `sourceReference` must be non-empty, ≤ 200 characters.
  - `computeRideFare(c: RideFareConfig, input: { type; meters: number; passengers: number; passengerLimit: number; trip: "regular" | "special"; discountedPassengers: number; discountPermille: number }) => { grossCentavos: number; discountCentavos: number; fareCentavos: number } | null`
  - `rideCommissionCentavos(fareCentavos: number, commissionPermille: number): number`
- Adds to `PHASE1_BOGO`: `rideCommissionPermilleDefault: 120`, `rideCommissionPermilleMax: 300`, `rideDiscountPermilleDefault: 200`.

**`computeRideFare` rules** (the tests pin these):
- **Distance price:** the distance part uses the same shape as `computeDeliveryFeeCentavos` (flat / per_km / bands, then rounded up to `roundingStepCentavos`). Call it `unit`.
- **Returns `null` when:**
  - `meters > maxDistanceMeters`;
  - a motorcycle has `passengers ≠ 1`;
  - a tricycle has `passengers < 1` or `> passengerLimit`;
  - `trip = "special"` but `specialTripFeeCentavos` is null, or the type is motorcycle;
  - `discountedPassengers < 0` or `> passengers`.
- **Regular trip:** gross = `unit × passengers` (tricycle) or `unit` (motorcycle). Discount = `floor(unit × discountPermille / 1000) × discountedPassengers`.
- **Special trip:** gross = `specialTripFeeCentavos + unit`, where the special fee is a flat surcharge on top of the distance price. Discount = `floor((gross / passengers) × discountPermille / 1000) × discountedPassengers`, worked in integer centavos with floor at each division.
- **Final fare:** `fareCentavos = grossCentavos − discountCentavos`. There is no step rounding after the discount.

- [ ] **Step 1: Write the failing tests**

`rides.test.ts`:
- `requiredRidePermitKinds("tricycle", false)` includes `operator_authorization`; `("tricycle", true)` does not.
- Motorcycle never includes `mtop` or `toda_membership`.
- `rideEligibility` returns:
  - `eligible: true`, `reason "ok"`, when every required kind is approved and `expiresOn >= todayManila`;
  - `expired: ["ppai_insurance"]` when it expired the day before;
  - eligible when it expires **today**;
  - `reason "kyc"` when `kycApproved` is false, and `"inactive"` when `riderActive` is false, both with approved permits;
  - `reason "zone"` for a tricycle whose `franchiseZoneId ≠ zoneId`;
  - `pending` listing a kind whose status is `pending`;
  - `missing` listing a kind with no row.
- `manilaToday(new Date("2026-12-30T16:30:00Z"))` is `"2026-12-31"`.

`ride-fares.test.ts`, with cases loaded from `ride-fare-cases.json`, at least these:
- Tricycle `per_km` (base 1500, includedMeters 2000, perKm 500, step 100): 3 km, 2 passengers, regular → gross 4000; one discounted at 200‰ → discount 400, fare 3600.
- Motorcycle with 2 passengers → `null`.
- Tricycle with 4 passengers and passengerLimit 3 → `null`.
- Special trip with `specialTripFeeCentavos` null → `null`.
- `rideCommissionCentavos(3600, 120)` = 432; `(3605, 120)` = 433 (432.6 → 433); `(1000, 0)` = 0.
- `validateRideFareConfig("motorcycle", {...perPassenger: true})` returns one error; an empty `sourceReference` returns one error.

`ride-fares.property.test.ts`, with fast-check over valid configs and inputs:
- `fareCentavos ≥ 0` and `≤ grossCentavos`.
- `discountedPassengers = 0` gives `discountCentavos = 0`.
- Gross never decreases as meters grow, for the same passengers.
- Commission is between 0 and `fareCentavos × 300 / 1000`.

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm --filter @norte/shared exec vitest run src/domain/rides.test.ts src/domain/ride-fares.test.ts src/domain/ride-fares.property.test.ts`
Expected: FAIL, modules not found.

- [ ] **Step 3: Implement `rides.ts` and `ride-fares.ts`** to the interfaces above. Reuse the distance math from `fares.ts` by exporting its internal unit calculation rather than copying it. If that means a small refactor in `fares.ts`, the `fares.*` tests must pass unchanged.

- [ ] **Step 4: Run the shared suite**

Run: `pnpm --filter @norte/shared test`
Expected: PASS, with every existing `fares.*` and `commission-rate` test still passing.

- [ ] **Step 5: Commit**: `feat(F4.5): shared ride types, permit rules, eligibility, ride fare + discount + commission`

### Task 2: Migration: zone ride settings, ride fares, discount setting

**Files:**
- Create: `supabase/migrations/20260120090000_pasakay_ride_settings_fares.sql`
- Create: `supabase/tests/ride_settings_fares.test.sql`
- Modify: `supabase/tests/permission_matrix.test.sql`
- Modify: `scripts/gen-fare-cases.mjs` (also emit `supabase/tests/ride_fares_generated.test.sql` from `ride-fare-cases.json`)

**Interfaces:**
- Consumes: the Task 1 rules and `ride-fare-cases.json`.
- Produces:
  - **Table `public.zone_ride_settings`:**
    - `zone_id` (fk → service_zones, on delete restrict) and `ride_type text check in ('tricycle','motorcycle')`, together the primary key;
    - `enabled bool not null default false`;
    - `platform_authorized bool not null default false`;
    - `commission_permille integer not null default 120 check (0..300)`;
    - `updated_by uuid`, `updated_at timestamptz`.
  - **Table `public.zone_ride_fare_config`:**
    - append-only, with the same trigger pattern as `zone_fare_config_append_only`;
    - columns: `id`, `zone_id`, `ride_type`, `pricing_model`, `base_fee_centavos`, `included_meters`, `per_km_centavos`, `bands jsonb`, `rounding_step_centavos`, `max_distance_meters`, `per_passenger bool`, `special_trip_fee_centavos bigint null`, `source_reference text not null`, `note`, `created_by`, `created_at`;
    - the newest row per `(zone_id, ride_type)` is the one that counts;
    - a check enforces the motorcycle/tricycle shape from `validateRideFareConfig`.
  - **Column `public.payment_settings.ride_discount_permille integer not null default 200 check (0..1000)`.**
  - **`public.ride_fare_for(p_config public.zone_ride_fare_config, p_ride_type text, p_meters integer, p_passengers integer, p_passenger_limit integer, p_trip text, p_discounted integer, p_discount_permille integer) returns table(gross_centavos bigint, discount_centavos bigint, fare_centavos bigint)`**: internal, and mirrors `computeRideFare` (returns no row where TS returns null).
  - **`public.ride_commission_for(p_fare_centavos bigint, p_permille integer) returns bigint`**: internal.
  - **Admin RPCs** (service_role):
    - `admin_set_zone_ride_fare(p_admin_id uuid, p_zone_id uuid, p_ride_type text, p_config jsonb, p_note text, p_expected_version_id uuid, p_confirm_zone_name text) returns public.zone_ride_fare_config`, with the same confirmation and conflict rules as `admin_set_zone_fare`;
    - `admin_set_zone_ride_settings(p_admin_id uuid, p_zone_id uuid, p_ride_type text, p_enabled boolean, p_platform_authorized boolean, p_commission_permille integer, p_confirm_zone_name text) returns public.zone_ride_settings`;
    - `admin_set_ride_discount(p_admin_id uuid, p_permille integer) returns void`.
  - **Read RPC `public.zone_ride_types(p_zone_id uuid) returns table(ride_type text, enabled boolean)`** (client, authenticated): enabled types only, for Part 2's booking screen.

- [ ] **Step 1: Write the failing pgTAP test `ride_settings_fares.test.sql`:**
  - new rows default to `enabled = false`;
  - switching a motorcycle on with `platform_authorized = false` raises an error;
  - switching on with no ride fare row raises an error;
  - commission 301 is rejected;
  - an `admin_set_zone_ride_fare` with a stale `p_expected_version_id` raises a conflict and leaves the row count unchanged (Review Focus 5);
  - a wrong `p_confirm_zone_name` raises an error;
  - a motorcycle config with `per_passenger = true` is rejected;
  - an authenticated customer and an authenticated rider each get permission denied on all three admin RPCs and on `select` from both tables (RLS);
  - `zone_ride_types` returns only enabled types.

  Also add the generated parity file from Step 3 to the run.

- [ ] **Step 2: Run it and see it fail**

Run: `pnpm test:db:hosted` (or `npx supabase test db` locally)
Expected: `ride_settings_fares` fails because the relations don't exist.

- [ ] **Step 3: Write the migration** in the repo style: a header with the feature IDs F4.1/F4.5 and the reason, sections divided by rule lines, `create or replace`, `revoke all … from public, anon, authenticated` followed by a `grant` to the intended role, and comments. Extend `gen-fare-cases.mjs` and regenerate. Add the permission-matrix rows: the three admin RPCs as `service`, `zone_ride_types` as `client`, and `ride_fare_for` and `ride_commission_for` as `internal`.

- [ ] **Step 4: Run all SQL tests on hosted (rolled back), plus the shared suite**

Run: `pnpm test:db:hosted` then `pnpm --filter @norte/shared test`
Expected: every SQL file passes, `ride_fares_generated` matches TS for every case, and the existing fare tests are unchanged.

- [ ] **Step 5: Commit**: `feat(F4.5): zone ride settings, append-only ride fares, ride discount setting`

### Task 3: Migration: ride profiles, ride permits, eligibility, permit retention

**Files:**
- Create: `supabase/migrations/20260121090000_pasakay_ride_permits.sql`
- Create: `supabase/tests/ride_permits.test.sql`
- Modify: `supabase/tests/permission_matrix.test.sql`
- Modify: the F1.16 KYC retention selection, so expired or deactivated riders' permit images are purged too. Find where `purge-photos/kyc.ts` and `20260108090000_kyc_retention.sql` pick objects, and extend that choice in the **new** migration only, never by editing an applied migration.

**Interfaces:**
- Produces:
  - **Table `public.rider_ride_profiles`:**
    - `rider_id` (fk → profiles on delete cascade) and `ride_type`, together the primary key;
    - `is_unit_owner bool not null`;
    - `franchise_zone_id uuid null` (required for tricycle);
    - `passenger_limit smallint` (tricycle 1–6; motorcycle fixed at 1);
    - `applied_at`, `updated_at`.
  - **Table `public.rider_ride_permits`:**
    - `id`, `rider_id`, `ride_type`, `kind` (check against the 9 kinds), `storage_path` (same uuid-prefix check as KYC), `mime_type`, `sha256`;
    - `expires_on date null`;
    - `status text check in ('pending','approved','rejected') default 'pending'`;
    - `review_note`, `reviewed_by`, `reviewed_at`, `uploaded_at`;
    - `unique (rider_id, ride_type, kind)`.
  - **Rider RPCs** (authenticated, acting as `auth.uid()`):
    - `rider_apply_ride_type(p_ride_type text, p_is_unit_owner boolean, p_franchise_zone_id uuid, p_passenger_limit integer) returns public.rider_ride_profiles`. Requires the rider's KYC to be approved; a motorcycle forces `passenger_limit = 1`.
  - **Internal RPC** for the Edge Function (service_role):
    - `ride_permit_record_upload(p_rider_id uuid, p_ride_type text, p_kind text, p_storage_path text, p_mime text, p_sha256 text, p_expires_on date) returns uuid`.
    - Upserts on the unique key and sets `status = 'pending'` (Review Focus 4).
    - Rejects a kind that isn't required for that type and ownership.
    - Rejects a missing `p_expires_on` where `ridePermitNeedsExpiry`.
  - **Admin RPC:** `admin_review_ride_permit(p_admin_id uuid, p_permit_id uuid, p_approve boolean, p_expires_on date, p_note text) returns public.rider_ride_permits`. The admin may correct the expiry date on approval; rejecting requires a note.
  - **`public.rider_ride_eligible(p_rider_id uuid, p_ride_type text, p_zone_id uuid) returns boolean`:** internal, used by Part 2 matching. It mirrors `rideEligibility`, with "today" computed as `(now() at time zone 'Asia/Manila')::date`.
  - **RLS:** a rider can `select` their own rows in both tables, and there are no client writes.

- [ ] **Step 1: Write the failing pgTAP test `ride_permits.test.sql`:**
  - `rider_apply_ride_type` fails for a rider whose KYC isn't approved;
  - a motorcycle application stores `passenger_limit = 1` whatever is passed;
  - a tricycle without `p_franchise_zone_id` fails;
  - `ride_permit_record_upload` rejects `mtop` for a motorcycle and rejects a missing expiry for `ppai_insurance`;
  - re-uploading an approved permit sets it back to `pending`, and `rider_ride_eligible` becomes false (RF4);
  - eligible when everything is approved and `expires_on = Manila today` (RF1);
  - not eligible once it expired the day before (RF1);
  - not eligible when the rider's status is suspended or KYC isn't approved (RF2);
  - not eligible for a tricycle in another zone;
  - `admin_review_ride_permit` with `p_approve = false` and no note raises an error;
  - another rider can't select someone else's permits (RLS);
  - customers and riders get permission denied on the admin and internal RPCs.

- [ ] **Step 2: Run it and see it fail.** Run `pnpm test:db:hosted`. Expected: `ride_permits` fails.

- [ ] **Step 3: Write the migration,** add the permission-matrix rows and extend permit retention. Then run the `rls-reviewer` subagent on both new migrations and fix any blockers.

- [ ] **Step 4: Run all SQL tests on hosted (rolled back) and the Edge Function tests**

Run: `pnpm test:db:hosted` then `pnpm test:functions`
Expected: all pass, including the existing `kyc_review`, `kyc_retention` and `purge-photos` tests unchanged.

- [ ] **Step 5: Commit**: `feat(F4.1): ride profiles and permits with expiry, admin review, eligibility, retention`

### Task 4: `ride-permit-upload` Edge Function

**Files:**
- Create: `supabase/functions/_shared/kyc-image.ts` (+ `kyc-image.test.ts`): the validate, sniff and re-encode logic moved out of `kyc-upload/index.ts` with no behaviour change. Limits: 4 MB, 1600 px, JPEG/PNG only, re-encoded to JPEG at quality 82.
- Modify: `supabase/functions/kyc-upload/index.ts` (import the shared module)
- Create: `supabase/functions/ride-permit-upload/{index.ts,permit.ts,permit.test.ts,deno.json}`
- Modify: `supabase/config.toml` (`[functions.ride-permit-upload]` with `verify_jwt = true`)

**Interfaces:**
- Consumes: `ride_permit_record_upload` (Task 3).
- Produces: `POST /functions/v1/ride-permit-upload`, multipart with `ride_type`, `kind`, `expires_on` (`YYYY-MM-DD`, optional) and `file`.
  - Stores the image in bucket `kyc-documents` at `${userId}/ride/${ride_type}/${kind}/${uuid}.jpg`.
  - Returns `{ id, status: "pending" }`.
  - Errors: 400 for a bad form or image, 403 when the rider has no ride profile for that type, 409 for a kind that isn't required.

- [ ] **Step 1: Write the failing tests:**
  - `kyc-image.test.ts`: the cases `kyc-upload` handled inline (a PNG is accepted and re-encoded; over 4 MB is rejected; a PDF disguised as `.jpg` is rejected by sniffing);
  - `permit.test.ts`: `parsePermitForm(form)` rejects an unknown `ride_type`, an unknown `kind` and a malformed `expires_on`; `permitStoragePath(userId, type, kind, uuid)` gives the path above.

- [ ] **Step 2: Run `pnpm test:functions`.** Expected: the new tests fail; the existing ones pass.

- [ ] **Step 3: Implement.** `index.ts` only wires `Deno.env`, the client and `fetch`; the logic lives in `permit.ts` (`.claude/rules/api-design.md`).

- [ ] **Step 4: Run `pnpm test:functions`.** Expected: all pass, `kyc-upload` behaviour unchanged.

- [ ] **Step 5: Commit**: `feat(F4.1): ride-permit-upload Edge Function; shared KYC image checks`

### Task 5: Admin: zone rides, ride fares, discount, ride-permit review

**Files:**
- Create: `apps/web-admin/src/lib/admin/rides.ts` (+ `rides.test.ts`)
- Create: `apps/web-admin/src/app/(admin)/ride-permits/{page.tsx,actions.ts}`
- Modify: `apps/web-admin/src/app/(admin)/zones/{page.tsx,actions.ts}` (a "Passenger rides" card for each zone)
- Modify: `apps/web-admin/src/app/(admin)/settings/page.tsx` + `settings/actions.ts` (a "Passenger discount" card), and the sidebar nav entry
- Create: the matching forms in `apps/web-admin/src/components/rides/*`

**Interfaces:**
- Consumes: the Task 2 and Task 3 RPCs.
- Produces, as `lib/admin/rides.ts` functions that each call `assertAdmin()` first and follow the `setHandoffCodeMin` pattern:
  - `fetchZoneRides(zoneId)` → `{ type, settings, currentFare, fareVersionId }[]`
  - `setZoneRideSettings(input)`
  - `setZoneRideFare(input)`
  - `setRideDiscount(permille)`
  - `fetchRidePermitQueue({ status: "pending" })`, with 15-minute signed image URLs, as in `kyc-documents.ts`
  - `reviewRidePermit({ permitId, approve, expiresOn, note })`

  Actions return `{ error?: string }` through `friendlyAdminError` and call `revalidatePath` in `finally`.

**UI:**
- **Zones → Passenger rides card,** one row per type:
  - an on/off switch, disabled with a reason when there's no fare or no platform authorisation (motorcycle);
  - a "Norte has LTFRB authorisation" tick (motorcycle only);
  - commission % (0–30);
  - "Edit fare", opening the same dialog style as the existing fare change: a required source reference (for example "Bogo City Ord. No. __, s. 2025"), a typed zone name to confirm, and a preview of a 3 km fare using `computeRideFare`.
- **Settings → Passenger discount:** the percentage (default 20%), with a note naming RA 9994 / 10754 / 11314.
- **Ride permits page:** a queue by rider, with each permit image, kind label, expiry (editable on approve), and Approve / Reject (a note is required to reject). It uses the same table and sheet components as the KYC page.

- [ ] **Step 1: Write the failing `rides.test.ts`.** Mock the service client as the existing `lib/admin/*.test.ts` files do. Cases:
  - each function calls `assertAdmin` before the RPC;
  - `setZoneRideFare` sends `p_expected_version_id`;
  - `reviewRidePermit` with `approve: false` and an empty note throws without calling the RPC;
  - `setRideDiscount(1001)` throws.

- [ ] **Step 2: Run** `pnpm --filter @norte/web-admin exec vitest run src/lib/admin/rides.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement the lib, the actions, the pages and the forms.**

- [ ] **Step 4: Run** `pnpm --filter @norte/web-admin test` then `pnpm --filter @norte/web-admin build`. Expected: all pass and the build succeeds. Then check in the browser against local or hosted rolled-back data, if an admin session is available. Otherwise, record it as a manual step in the PR.

- [ ] **Step 5: Commit**: `feat(F4.1,F4.5): admin passenger rides: zone switches, ride fares, discount, permit review`

### Task 6: Rider app: "Passenger rides" screen

**Files:**
- Create: `apps/mobile/src/lib/ride-permits.ts` (+ `ride-permits.test.ts`)
- Create: `apps/mobile/app/(rider)/ride-permits.tsx`, and components in `apps/mobile/src/modules/rides/` (`MODULES.md` convention)
- Modify: `apps/mobile/src/prototype/backend.ts` (+ `backend.test.ts`): fake ride profile and permits for `PROTOTYPE_MODE`
- Modify: the rider profile/account tab, to add a "Passenger rides" row shown only to KYC-approved riders

**Interfaces:**
- Consumes: `rider_apply_ride_type`, RLS selects on `rider_ride_profiles` and `rider_ride_permits`, `ride-permit-upload`, and `rideEligibility` / `requiredRidePermitKinds` / `manilaToday` from Task 1.
- Produces, in `ride-permits.ts`:
  - `applyRideType(input)`
  - `fetchMyRidePermits()` → `{ profiles, permits }`, mapped to camelCase
  - `uploadRidePermit({ rideType, kind, expiresOn, uri })`, which goes through camera capture like `captureKycPhoto`
  - `ridePermitChecklist(profile, permits, today)` → rows `{ kind, label, state: "missing" | "pending" | "approved" | "expired" | "rejected", expiresOn }`

  Errors go through `friendlyError`, and there's a `PROTOTYPE_MODE` branch.

**Screen:**
- **Two cards,** Tricycle and Motorcycle. Each shows the status ("Not applied", "Papers needed", "Waiting for review", "Approved — expires …") and the line "Rides aren't open in your area yet", because nothing is bookable in Part 1.
- **Applying:** tapping Apply asks whether you own the unit (tricycle), your franchise town (tricycle, from enabled zones) and the passenger limit (tricycle).
- **Then the checklist:** one row per required permit, each with a "Take photo" button and an expiry date picker where needed. Same kit as the onboarding documents screen.

- [ ] **Step 1: Write the failing `ride-permits.test.ts`:**
  - `ridePermitChecklist` marks an approved permit expiring yesterday as `expired`;
  - one expiring today is `approved`;
  - a missing `operator_authorization` appears only when `isUnitOwner` is false;
  - `uploadRidePermit` sends `ride_type`, `kind` and `expires_on` in the multipart form (mocked fetch);
  - in `PROTOTYPE_MODE` it never calls fetch.

  Add a `backend.test.ts` case: the prototype `applyRideType` then `fetchMyRidePermits` returns the profile.

- [ ] **Step 2: Run** `pnpm --filter @norte/mobile exec vitest run src/lib/ride-permits.test.ts src/prototype/backend.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement the lib, the prototype branch, the screen and the account entry.**

- [ ] **Step 4: Run** `pnpm --filter @norte/mobile test` and `pnpm typecheck`. Expected: pass. Check it in the browser prototype (`pnpm --filter @norte/mobile dev`, web): apply for tricycle, see the checklist, the expiry picker, and the pending state after a fake upload.

- [ ] **Step 5: Commit**: `feat(F4.1): rider Passenger rides screen: apply, upload permits, expiry checklist`

### Task 7: ADR-069 and docs

**Files:**
- Modify: `docs/DECISIONS.md`. Add **ADR-069: Pasakay (tricycle + motorcycle rides) in v1, switched off per zone until permits.** Status: **Proposed — needs both developers.** It covers approach A, the permits, official fares, discounts, the commission rate per type, the TODA queue (Part 3), and the legal gate (`LAUNCH_REQUIREMENTS.md` §7).
- Modify:
  - `AGENTS.md` rule 6 → "Phase 1: Pabili + Padeliver, plus Pasakay (rides) switched off per zone until permits (ADR-069); Bogo zone first."
  - `docs/BLUEPRINT_ALIGNMENT.md` K3 row → "DECIDED — rides built in v1, switched off until permits (ADR-069)."
- Modify:
  - `docs/FEATURES.md`: F4.1 / F4.4 / F4.5 move to phase 1 `[~]`, and a new F4.6 "TODA terminal queue".
  - `docs/PHASE1_STATUS.md`: the same rows in step (`.claude/rules/docs.md`).
- Modify: `docs/DATABASE.md` (new tables and RPCs), `docs/MODULES.md` (the rides module, now in progress), and the `AGENTS.md` repo map migration head and count (91 files, head `20260121090000_pasakay_ride_permits.sql`).
- Modify: `docs/team/WORKBOARD.md` (Dev A line).

- [ ] **Step 1: Write the docs.**
- [ ] **Step 2: Check:** `pnpm verify` then `pnpm check:tests`. Expected: both exit 0.
- [ ] **Step 3: Commit**: `docs(F4.x): ADR-069 Pasakay proposed; status, features, database, modules`

### Finish

- Run `pnpm verify` and `pnpm test:db:hosted` once more. Expected: both pass.
- Open the PR to `staging` with "Merge only after both developers accept ADR-069". Don't run `db push` until it's merged.
