---
date: 2026-12-20
dev: Rendyll
agent: freebuff
branch: feat/F2.8-fastest-rider
features: [F2.2, F2.8]
---

# Pabili flow v3 PR 5: Fastest rider and the rider map in the picker

## Goal
PR 5 of the Pabili flow v3 spec (build order item 5): the rider map in the picker, then F2.8 Fastest rider in the
same screen. Doc drift in WORKBOARD, PHASE1_STATUS and FEATURES fixed first (commit `d0e1ec9`).

## Done
- **Docs drift fix** (`d0e1ec9`): WORKBOARD says PR #87 merged; PHASE1_STATUS F5.2 migration `20251210090000` is on
  hosted; FEATURES F7.3 / F9.5 `[~]`; PHASE1_STATUS header and 🟡 legend row added.
- **Migration `20251230090000_fastest_rider_and_picker_map.sql`** (not on hosted yet):
  - `job_offers` (job_kind + job_id, rider, round 1/2, status, expires_at, responded_at; RLS rider reads own).
  - `fastest_make_offers`: closest 5 eligible riders within 5 km per round, 45 s offers, `job_offer` push.
  - `fastest_advance_offers`: expires due offers; one widening to 8 km; after round 2 the pick list is the fallback.
  - `customer_request_fastest_rider`, `customer_fastest_offer_state` (advances the sweep on poll).
  - `rider_open_offers`, `rider_accept_offer` (first accept wins under row locks; float reserve and credit hold;
    closes other offers), `rider_decline_offer`.
  - `expire_job_offers` + pg_cron `expire-job-offers` every minute (sweep when no app polls).
  - Push kind `job_offer`; `push_on_errand_change` sends `rider_accepted` on awaiting_rider → confirmed.
  - `customer_match_riders` also returns `snap_lng` / `snap_lat` (same ~250 m grid as the Home map).
- **Shared**: `PHASE1_BOGO.fastestRiderOffers` = 5, `fastestRiderRadiusMeters` = 5000,
  `fastestRiderWidenRadiusMeters` = 8000, `fastestRiderOfferSeconds` = 45 (+ test); push kind `job_offer`
  (rider, opens Jobs, no foreground banner on the rider side); `send-push` message for `job_offer`.
- **Customer app**: `RiderPicker` map/list toggle (errand pins + snapped rider pins) and the Fastest rider
  button, countdown notice and fallback notice; `request.tsx` starts the offers, polls the state every 3 s and
  reloads the errand when a rider accepts; prototype backend simulates an accept after a few seconds.
- **Rider app**: `fetchOpenOffers` merged into the incoming list; Accept uses `rider_accept_offer`; Decline uses
  `rider_decline_offer` (confirm only); card shows "Offer in Xs"; polls offers every 30 s while online.
- **SQL test** `supabase/tests/fastest_rider.test.sql` + permission_matrix rows.

## Decisions / notes
- Fastest rider is offered only when `fare_basis` is not `rider_store_dropoff` (ADR-027).
- No re-request: after the fallback the customer picks from the list (as the spec says).
- Map markers send a `pin` message on tap (`map-html.ts`, `onPinPress` on `NorteMap`). In the picker, tapping a
  rider marker highlights that rider's card with a blue border; the list stays under the map in Map view.
- Lock order for offers: errand row first, then the offer and the rider's presence.

## Hosted SQL run (same day)
- Ran `pnpm test:db:hosted --yes --with-migration supabase/migrations/20251230090000_fastest_rider_and_picker_map.sql`
  (the script wants the migration path after `--with-migration`). All 40 SQL test files pass, including
  `fastest_rider.test.sql` (47/47) and `permission_matrix.test.sql` (11/11).
- Fixes from that run:
  - `rider_open_offers()` returned `e.distance_meters` (integer) into a double precision column; now casts.
  - `fastest_rider.test.sql` ran some `push_outbox` checks as `authenticated` (no table privilege); moved them
    to a security-definer helper, and the second-accept check now expects the losing offer to be `lost`.
  - `scripts/test-db-hosted.mjs` could not read the current Supabase CLI output (table cell, not the old
    `"summary": "..."` pair); the summary parser now accepts both. Existing tests failed the same way before.

## Not done / loose ends
- Migration `20251230090000` is **not on hosted**: run `npx supabase db push --linked` after review, then
  redeploy `send-push` (new kind `job_offer`).
- SQL test not run here (no local stack / no hosted access from this session).
- Nothing tried on a phone. Maestro flows not updated for the Fastest rider button.
- `pnpm verify` (full) not run; typecheck, lint, shared/mobile tests and functions tests pass.
