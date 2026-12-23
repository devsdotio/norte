# Fare change confirmation (F7.5) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Changing a zone's delivery fare takes a required reason, a side-by-side review and a typed zone name, enforced in the database; "Delivery from ₱X" labels follow the zone's real fare.

**Architecture:** `admin_set_zone_fare` gets two required arguments (`p_expected_version_id`, `p_confirm_zone_name`) and refuses missing reasons, wrong names, stale versions and no-op changes; the old 4-argument function is dropped. The admin fare editor becomes read-only until **Change fare**, then edit → review (pure helper `fareChangeReview`) → confirm. The customer store page and admin sidebar read `service_zones.delivery_fee_base_centavos`.

**Tech Stack:** Postgres (pgTAP), Next.js 15 web-admin (Vitest), Expo RN mobile (Vitest), `@norte/shared`.

**Spec:** `docs/superpowers/specs/2026-12-23-fare-change-confirmation-design.md`

## Global Constraints

- Branch `feat/F7.5-fare-lock` from `origin/staging`; PR `--base staging` (ADR-052).
- Money is integer centavos; pesos only when displayed.
- Reason: required, 10–500 characters (trimmed).
- Zone name confirmation: equal to `service_zones.name` after trimming the input, case-sensitive.
- Current version = the zone's newest `zone_fare_config` row by `created_at desc, id desc`.
- Review distances: 1, 2, 3, 5, 8, 10, 15, 20 km (the editor's existing `PREVIEW_KM`).
- Warnings (red): a fee at any review distance changes by ≥ 50% (relative to the old fee, old > 0); a fee becomes ₱0 at any distance; `max_distance_meters` gets smaller.
- No change to `fare_for_distance`, quotes or errand pricing.
- SQL: `security definer`, `set search_path = ''`, revoke from public/anon/authenticated, grant to service_role, permission_matrix row; keep `$$` balanced (memory: scripted SQL edits can lose `$$`).
- Edited existing tests are logged in `docs/team/TEST_CHANGES.md`.
- Dates in admin always `timeZone: "Asia/Manila"`.

## Review Focus

1. Two admins (or two tabs) open the same fare and both save → the second is refused as stale, never silently overwrites. (Task 1 pgTAP)
2. A double-clicked Save → one new version only. (Task 1 pgTAP: the second call with the same expected id is refused)
3. Whitespace-only or 9-character reason, or a name with different case → refused server-side even if the form is bypassed. (Task 1 pgTAP)
4. Old fee 0 at a distance (beyond `max_distance` is "not served", i.e. null) → the review shows "not served", no divide-by-zero or NaN. (Task 2 Vitest)
5. Zone fee can't be read in the app (offline, error) → the label is hidden, not ₱0 or ₱55. (Task 4 Vitest)

---

### Task 1: Database — confirmed fare changes

**Files:**
- Create: `supabase/migrations/20260105090000_fare_change_confirmation.sql`
- Create: `supabase/tests/fare_change_confirmation.test.sql`
- Modify: every `supabase/tests/*.test.sql` that calls `admin_set_zone_fare` (18 files: audit_fixes, audit_fixes_2026_12_21, customer_over_cap_receipts, customer_starter_cap, customer_sukis, customer_track_record, delivery_quotes, errand_lifecycle, errand_ratings, fare_guards_service_fee, fares, fastest_rider, handoff_code, item_photos, padeliver, permission_actors, permission_matrix, proof_of_delivery)
- Modify: `docs/team/TEST_CHANGES.md`

**Interfaces:**
- Produces: `public.admin_set_zone_fare(p_admin_id uuid, p_zone_id uuid, p_config jsonb, p_note text, p_expected_version_id uuid, p_confirm_zone_name text) returns public.zone_fare_config`. Raised messages (exact, used by Task 3's friendly errors):
  - `Write why you're changing the fare (at least 10 characters).`
  - `Keep the reason under 500 characters.`
  - `Type the zone's name exactly to confirm.`
  - `The fare changed since you opened it. Reload and review again.`
  - `This is the same as the current fare.`

- [ ] **Step 1: Write `fare_change_confirmation.test.sql` (failing)** — pgTAP, its own UUID prefix, on the Bogo zone. Cases:
  - a valid change (reason 10+ chars, current version id, exact name) adds one version and updates `service_zones.delivery_fee_base_centavos`;
  - `throws_ok` for each refusal: null note, `'   short  '` (trimmed < 10), 501-char note, name in other case, name with a typo, stale `p_expected_version_id` (an older version's id), null expected id, config identical to current (including `service_fee_bands`);
  - calling twice with the same expected id: the second throws the stale message and the version count rises by exactly 1;
  - the 4-argument signature no longer exists (`hasnt_function('public','admin_set_zone_fare', array['uuid','uuid','jsonb','text'])`);
  - grants: service_role can execute the 6-argument function; anon/authenticated cannot.
- [ ] **Step 2:** `node scripts/test-db-hosted.mjs` is production — do NOT run without the developer's OK. Check locally only that the file parses as SQL you'd expect; the controller batches the hosted run.
- [ ] **Step 3: Write the migration.** `drop function public.admin_set_zone_fare(uuid, uuid, jsonb, text);` then `create function` with the 6 arguments. Body = the current body from `20251204180000_fare_guards_service_fee.sql` (copy whole function, keep all validation) plus, before the insert, in this order: admin check (unchanged), note check, lock the zone row (`select … from public.service_zones where id = p_zone_id for update`) and compare `name` to `btrim(p_confirm_zone_name)`, compare the current version id (`order by created_at desc, id desc limit 1`) to `p_expected_version_id` (null expected = stale), then after building the normalised values compare every pricing column plus `service_fee_bands` to the current version (`is not distinct from`) and refuse if all equal. Revoke/grant as the old one; header comment citing the spec.
- [ ] **Step 4: Update the 18 existing test files.** Each `admin_set_zone_fare(a, z, cfg, note)` call becomes `admin_set_zone_fare(a, z, cfg, <note of 10+ chars>, (select id from public.zone_fare_config where zone_id = z order by created_at desc, id desc limit 1), (select name from public.service_zones where id = z))`; keep each test's intent. Signature strings in permission_matrix/permission_actors become `(uuid,uuid,jsonb,text,uuid,text)`. Log every edited file in `TEST_CHANGES.md` (reason: deliberate signature change, F7.5).
- [ ] **Step 5: Verify locally:** `$$` count even in the migration; `node scripts/check-tests.mjs origin/staging` OK (edits logged); `grep -rn "admin_set_zone_fare" supabase/tests | grep -v "uuid,uuid,jsonb,text,uuid,text"` shows only 6-argument calls.
- [ ] **Step 6: Commit** `feat(F7.5): confirmed fare changes in the database`.

### Task 2: Review helper (admin)

**Files:**
- Create: `apps/web-admin/src/lib/admin/fare-review.ts`, `apps/web-admin/src/lib/admin/fare-review.test.ts`

**Interfaces:**
- Consumes: `FareConfig`, `computeDeliveryFeeCentavos` from `@norte/shared` (the editor's preview already uses them).
- Produces:
  - `type FareReviewRow = { km: number; oldCentavos: number | null; newCentavos: number | null; diffCentavos: number | null }` (null = not served at that distance)
  - `type FareRuleChange = { label: string; oldText: string; newText: string; changed: boolean }`
  - `type FareReviewWarning = "big_change" | "zero_fee" | "shorter_max_distance"`
  - `fareChangeReview(oldConfig: FareConfig, newConfig: FareConfig): { rows: FareReviewRow[]; rules: FareRuleChange[]; warnings: FareReviewWarning[]; changed: boolean }`

- [ ] **Step 1: Tests (failing):** rows at exactly `[1,2,3,5,8,10,15,20]`; per-km ₱5 + ₱2/km → ₱5 + ₱3/km gives the right diffs; ₱20 → ₱30 (+50%) at a distance → `big_change`, ₱20 → ₱29 → none; a ₱0 new fee → `zero_fee`; max distance 20 km → 10 km → `shorter_max_distance` and rows beyond are `newCentavos: null, diffCentavos: null`; old `null` (not served) → no NaN, no `big_change` from it; identical configs → `changed: false`, no warnings; a change only in service fee bands → `changed: true` and the "Service fee bands" rule marked changed.
- [ ] **Step 2:** `pnpm --filter @norte/web-admin exec vitest run src/lib/admin/fare-review.test.ts` → FAIL (module missing).
- [ ] **Step 3: Implement** `fareChangeReview`; rule labels in the order of the spec's rules list; peso text via the admin money helpers.
- [ ] **Step 4:** same command → PASS.
- [ ] **Step 5: Commit** `feat(F7.5): fare change review helper`.

### Task 3: Admin — Change fare flow

**Files:**
- Modify: `apps/web-admin/src/components/zones/fare-editor.tsx` (split out as needed: e.g. `fare-review-step.tsx`), `apps/web-admin/src/app/(admin)/zones/page.tsx`, `apps/web-admin/src/app/(admin)/zones/actions.ts`, `apps/web-admin/src/lib/admin/fares.ts`, `apps/web-admin/src/lib/friendly-error.ts`
- Test: `apps/web-admin/src/lib/friendly-error.test.ts` (new cases only)

**Interfaces:**
- Consumes: Task 1 function and messages; Task 2 `fareChangeReview`.
- Produces: `setZoneFare(zoneId: string, config: FareConfig, note: string, expectedVersionId: string, confirmZoneName: string): Promise<void>`; `saveZoneFareAction(zoneId, config, note, expectedVersionId, confirmZoneName): Promise<{ error?: string }>`; `FareVersion` exposes its `id` (add if missing).

- [ ] **Step 1: Friendly errors (failing tests first):** one admin friendly-error entry + Vitest case per Task 1 message (copy is already ops-facing; map to the same or clearer words).
- [ ] **Step 2: Data layer:** `setZoneFare` passes `p_note` (trimmed), `p_expected_version_id`, `p_confirm_zone_name`; it also refuses locally a reason under 10 characters before calling. The page passes the current version's `id` to the editor.
- [ ] **Step 3: UI:** read-only summary of the current fare + **Change fare** button → step 1 edit (existing fields + preview; reason required, counter 10–500) → **Review** (disabled until valid and changed) → step 2 review: rules table (changed rows highlighted), distances table old → new → difference, red warnings with plain text per `FareReviewWarning`, **Back to edit** → step 3: input "Type <zone name> to confirm", **Save new fare** enabled only on exact match (trim, case-sensitive), disabled while saving. On success: back to read-only with "Saved" and the new version in History; on error: friendly message, stay on the review. **Cancel** at any step returns to read-only and discards the draft.
- [ ] **Step 4:** `pnpm --filter @norte/web-admin typecheck`, `test`, `lint` (≤ current warnings), `build` → pass.
- [ ] **Step 5: Commit** `feat(F7.5): change fare with review and confirmation`.

### Task 4: "Delivery from" labels follow the zone

**Files:**
- Create: `apps/mobile/src/lib/zone-fare.ts`, `apps/mobile/src/lib/zone-fare.test.ts`
- Modify: `apps/mobile/app/(customer)/store/[id].tsx`, `apps/mobile/src/prototype/backend.ts`, `apps/web-admin/src/lib/admin/fares.ts`, `apps/web-admin/src/components/admin/sidebar-nav.tsx`, `apps/web-admin/src/components/admin/sidebar.tsx`

**Interfaces:**
- Produces: mobile `fetchDeliveryFromCentavos(): Promise<number | null>` (Bogo zone by `PHASE1_BOGO.zoneSlug`, enabled, `delivery_fee_base_centavos`; null on error or missing; `PROTOTYPE_MODE` branch → `proto.fetchDeliveryFromCentavos()`); a pure `deliveryFromLabel(centavos: number | null): string | null` (null → null; else `Delivery from ₱X`). Admin `fetchDeliveryFromCentavos(): Promise<number | null>` in `lib/admin/fares.ts` (assertAdmin, same query, null on error); `Sidebar` prop `deliveryFromCentavos?: number | null`.

- [ ] **Step 1: Tests (failing):** `deliveryFromLabel(500)` → `"Delivery from ₱5"`, `deliveryFromLabel(5550)` → peso format of the app's helper, `deliveryFromLabel(null)` → `null`; `fetchDeliveryFromCentavos` returns null when the query errors (mock as sibling lib tests do).
- [ ] **Step 2:** run them → FAIL.
- [ ] **Step 3: Implement.** Store page: load once with the screen; show `"<label>. Prices are approximate: you pay the receipt total at the door."` when the label exists, else only the "Prices are approximate…" sentence. Admin sidebar: "Delivery base" row shows the peso value, or is hidden when null. Remove every `PHASE1_BOGO.deliveryFeeBasePhp` use from apps (it stays in shared as the seed default).
- [ ] **Step 4:** `pnpm --filter @norte/mobile test`, `typecheck`, `lint` (≤ 245 warnings); admin `typecheck`, `test`, `build` → pass. `grep -rn "deliveryFeeBasePhp" apps` → no matches.
- [ ] **Step 5: Commit** `fix(F7.5): delivery-from labels follow the zone fare`.

### Task 5: Docs

**Files:** `docs/PHASE1_LOCKED.md` (fee row: changes need reason + review + typed zone name; the 2026-12-09 note: labels now follow the zone), `docs/PHASE1_STATUS.md` + `docs/FEATURES.md` (F7.5 row, same change), `docs/DATABASE.md` (function signature, migration row), `docs/DECISIONS.md` (ADR-026 addendum dated 2026-12-23, decided by Rendyll: confirmation only, no waiting period or second approver while there's one admin), `AGENTS.md` (migration head `20260105090000`, count 69).

- [ ] **Step 1:** make the edits (grep, then edit sections; don't bulk-read).
- [ ] **Step 2:** `pnpm verify` → exit 0.
- [ ] **Step 3: Commit** `docs(F7.5): fare change confirmation`.

## After the tasks (controller)

- `rls-reviewer` on the migration.
- Hosted SQL run (rolled back) of `fare_change_confirmation` + the 18 edited files, **with the developer's OK** — the other unpushed migrations (`20260103*`, `20260104*`) go in with `--with-migration` too.
- Whole-branch review, then PR into `staging`.
