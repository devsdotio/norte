---
date: 2026-12-20
dev: Rendyll
agent: claude-code
branch: feat/F3.4-handoff-code
features: [F2.1, F2.5, F3.4]
---

# Pabili flow v3: spec, stepper, fast receipt, door handoff

## Goal
Simplify the customer–rider Pabili flow without drifting from the goal or breaking existing tests: write the
spec, then build it in small PRs. This session covered the spec and PRs 1–3 of its 5.

## Done
- **Spec** `docs/superpowers/specs/2026-12-19-pabili-flow-v3-design.md` (#82, merged to staging). Amended
  2026-12-20 for the handoff code (below).
- **PR 1 order stepper** (#83, merged): Pabili form as 4 steps (Items → Drop-off → Store → Review), recent
  orders kept on the phone per account (5, cleared on sign-out), "Order again" from Activity and a finished
  errand. `request.tsx`, `src/features/customer/*`, shared recent-orders rules. No migration.
- **PR 2 rider fast receipt** (#84, merged): Done shopping → camera → grand total on a number pad → swipe
  "Confirm & head to drop-off". `ActiveJobCard.tsx`, new `SwipeButton`, receipt sheet. No migration.
- **Release** #85 promoted staging to main (PRs 54–84). Dev B's **PR 86** (`xyp-frontend`) merged to staging
  after; it did not break PRs 1–2, but it adds migration `20251227090000_rider_decline_reason.sql`.
- **PR 3 door handoff** (#87, open against staging, commit `65eb0ce`):
  - Migration `20251228090000_handoff_code_and_arrival.sql`:
    - `rider_arrive_dropoff` ("I'm here", 200 m from the drop-off pin, push `rider_arrived`).
    - `errand_handoff_codes` (random 4 digits per errand, customer-only RLS).
    - `rider_check_handoff_code` (5 tries, then locked).
    - `rider_settle_errand` → internal `settle_errand_at_door`; it refuses `handoff_code_required` on a code order.
    - Fallbacks `rider_settle_without_code` / `rider_flag_handoff_problem` → `errand_handoff_reviews`.
    - `handoff_code_needed(errand)`, `admin_resolve_handoff_review`, `admin_set_handoff_code_min`.
    - `rider_submit_receipt` gains optional `p_lng, p_lat` → `errands.purchase_point`.
  - Shared `packages/shared/src/domain/handoff.ts` (+ test); `PHASE1_BOGO` gains `dropoffArrivalMeters`,
    `handoffFallbackWaitMinutes`, `handoffCodeMaxTries`.
  - App:
    - rider: `use-door.ts`, `HandoffFallbackDialog.tsx`, the door step in `ActiveJobCard.tsx`;
    - customer: `HandoffCodeCard.tsx` on the tracker;
    - both sides in the prototype;
    - `OtpField` gains a light tone and SMS autofill off.
  - Admin: Errands → Handoff review; Settings → Handoff code amount.
  - Docs: ADR-050, ADR-051, `PHASE1_LOCKED.md`, `DATABASE.md`, `PHASE1_STATUS.md`, `AGENTS.md`, `TEST_CHANGES.md`.

## Decisions
- 2026-12-19: rider-picks-store keeps the fixed no-store fee (ADR-037); no customer trip fee; abono repayment
  deferred.
- **2026-12-20 (replaces "code on every errand"):** keep the drop-off simple, like Angkas or Maxim:
  "I'm here" + photo + swipe. The code is asked **only on a rider-fronted Pabili whose receipt reaches
  `payment_settings.handoff_code_min_goods_centavos`**, set by ops; blank = never (the default). No on/off
  switch. ADR-050.
- Security review fixes: a locked code still waits the 5 minutes; a "Pin was wrong" report no longer lifts
  the 200 m check on a code order.
- The code is never sent to the rider's phone, not even hashed, and never in a push.

## Not done / loose ends
- Nothing tried on a phone yet (PRs 1–3): GPS at the door, the push, the swipes, the camera.
- Maestro: `customer-pabili.yaml`, `rider-job.yaml` and `subflows/rider-dropoff-settle.yaml` were updated but
  not run. The drop-off flow needs the device location at the drop-off pin.
- RLS-review nits left:
  - `rider_flag_handoff_problem` returns the whole review row;
  - no `updated_at`/`zone_id` on the two new tables;
  - the arrival point isn't compared with `rider_presence`.
- Not built:
  - completing a delivery offline;
  - call-log proof for "customer not here";
  - the app sending the purchase location with the receipt (the database accepts it);
  - the stepper draft surviving an app restart.
- Next in the spec: PR 4 item photos (migration), PR 5 F2.8 fastest rider + map picker.

## Verification
- `pnpm verify` passed on `65eb0ce` (typecheck, lint, tests, admin build, app bundle).
- `pnpm test`: 676 shared, 392 app, 28 admin.
- `pnpm test:functions`: 33/33.
- `pnpm check:tests`: all 2,333 existing tests in place.
- Hosted SQL (rolled back, with `20251227090000` applied first): `handoff_code` 65/65, `permission_matrix` 11/11.
  The full suite (39 files) passed before the two review fixes.
- The `commission-rate` "rounds like the database" test timed out once under the full parallel run and passed
  on reruns (load, not the code).
- Browser prototype:
  - a ₱200 order completes with no code;
  - on a ₱300 order the swipe stays locked until code 4821 (a wrong code shows "4 tries left");
  - the "left with someone" fallback completes;
  - the customer door card shows the code and what to pay.

## For Dev B
- **Both migrations are on hosted (2026-12-20):** your `20251227090000_rider_decline_reason.sql`, then
  `20251228090000_handoff_code_and_arrival.sql`, pushed in that order. All 39 SQL test files then passed on
  hosted (rolled back).
- `rider_submit_receipt` now takes 7 arguments (`…, p_lng, p_lat` with defaults). The old 5-argument
  version is dropped, so 5-argument calls still resolve. The app retries without the location on
  `PGRST202`.
- `rider_settle_errand` keeps its signature but now calls internal `settle_errand_at_door`. Change the settle
  rules there, not in `rider_settle_errand`.
- The rider's "Confirm cash & complete" button is now a swipe (`testID="settle-confirm"`), preceded by
  "I'm here". `request.tsx` and the customer tracker gained the handoff card. Rebase `xyp-frontend` UI work on
  these screens.
- Ops: leave Settings → Handoff code blank until the new app build is out.
