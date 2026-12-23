# Fare change confirmation (F7.5) — short design

**Status:** proposed 2026-12-23 · Rendyll

## Why
The Bogo delivery fare (per-km, ₱5 base + ₱2/km, `PHASE1_LOCKED.md`) is not final, so ops must be able to change it in admin, but a fare must not change by accident or in one quick click, by an admin or a developer. Separately, two labels still show the old flat ₱55 from a code constant instead of the zone's real fare.

## Goals
- Changing a zone's fare (including its Pabili service fee bands, saved on the same version) takes a deliberate, reviewed action with a reason.
- The rule is enforced by the database function, so a direct call (a developer, a script) needs the same confirmation as the admin page.
- "Delivery from ₱X" everywhere follows the zone's current fare.

## Non-goals
- No waiting period or scheduled changes, and no second-person approval (one admin today). A fare applies to the next quote as soon as it is confirmed, as now.
- No change to how a fee is calculated (`fare_for_distance`, quotes, errands).
- No lock on other ops settings (payment settings, customer trust). Same pattern could follow later.

## Anti-goals
- A confirmation so routine it's clicked through without reading (the review must show what actually changes, in pesos).
- Blocking an urgent fix: confirmation adds steps, not time.

## Approaches (decided: 3)
1. Proposals applied by a scheduled job after a waiting period — protects against whims, but delays urgent fixes and adds a table and a job.
2. Future-dated fare versions — exact timing, but changes every place that reads the current fare.
3. **Confirmation only (chosen by Rendyll):** reason, side-by-side review, typed confirmation; applies at once.

## Design

### Admin (Zones page)
- The fare is shown **read-only** with its history (already there). A **Change fare** button opens the editor; nothing on the page saves without the steps below.
- **Step 1 — edit:** the existing editor and preview. **Reason** is required, 10–500 characters.
- **Step 2 — review:** old and new fare side by side: the rules (model, base, per km, included distance, minimum, maximum, rounding, max distance, no-store fee, service fee bands) with changed rows highlighted, and the fee at 1, 2, 3, 5, 8, 10, 15, 20 km old → new with the difference in pesos. A change of 50% or more at any distance, a ₱0 fee at any distance, or a lower maximum distance is called out in a red warning (my call).
- **Step 3 — confirm:** type the zone's name exactly to enable **Save new fare**. The button disables while saving.
- Saving when nothing changed is refused ("This is the same as the current fare").

### Database (`admin_set_zone_fare`, new signature)
- New arguments: `p_expected_version_id uuid` (the version the admin was looking at) and `p_confirm_zone_name text`.
- Refuses when:
  - the note is missing or under 10 characters;
  - `p_confirm_zone_name` doesn't equal the zone's name (trimmed, case-sensitive);
  - the zone's newest version isn't `p_expected_version_id` ("The fare changed since you opened it. Reload and review again.") — this also stops a double submit;
  - the new config equals the current one.
- The old 4-argument function is dropped, so no caller can skip the checks. Everything else (validation, append-only versions, `service_zones.delivery_fee_base_centavos` kept at the shortest-distance fee) stays as is.
- Existing tests that call the old signature are updated and logged in `docs/team/TEST_CHANGES.md`; pgTAP covers each refusal.

### "Delivery from" labels
- Customer store page and the admin sidebar show the zone's current fee at the shortest distance (`service_zones.delivery_fee_base_centavos`, which `admin_set_zone_fare` already keeps in step), not `PHASE1_BOGO.deliveryFeeBasePhp`. If it can't be read, the label is left out rather than showing a wrong number.
- `PHASE1_BOGO.deliveryFeeBasePhp` stays only as the seed/default for new zones.

### Docs
- `PHASE1_LOCKED.md` (fee row + the 2026-12-09 note), `PHASE1_STATUS.md`/`FEATURES.md` F7.5, `DATABASE.md` (function signature), ADR-026 addendum.

## Left to the builder
- Component split for the three steps; how the review computes old fees (the shared `computeDeliveryFeeCentavos` already used by the preview).
- Exact copy of the warnings and refusals (plain, ops-facing; friendly-error entries for each).
