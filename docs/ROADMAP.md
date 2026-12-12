# Implementation roadmap

Aligned with `docs/PILOT.md` and `docs/PAYMENTS.md`. Live status: **`docs/PHASE1_STATUS.md`**.

## Next — design round 2026-12-07

Specs approved in `docs/superpowers/specs/2026-12-07-*`. Build order: **test hardening** (ADR-034) → **Pabili ordering v2** (Google maps, road distance, store list + search, in-errand chat; ADR-035–038) → **rewards and ratings** (F9.1–F9.4, F7.3; ADR-039/040).

## Now — pilot hardening (2026-12-04)

Order and reasons in **`docs/plans/pilot-hardening.md`**; pass/fail in **`docs/PILOT_CHECKLIST.md`**. It pulls these items ahead of the sprints below: F1.10 send back → F1.1 SMS → F5.6 push + live status → F6.3/F6.4/F7.6 commission credit → F2.8 fastest rider → F3.3 guards + F2.9 service fee → F3.4 proof of delivery → F3.1 Padeliver form.

## Sprint 1 — Foundation & trust

- ✅ Supabase migrations per **`docs/DATABASE.md`**: PostGIS, profiles, `rider_profiles`, `service_zones`, `rider_presence`, `errands`, RLS, pick/accept/decline RPCs
- ✅ Capacity defaults per **`docs/SCALABILITY.md`** (location throttle, no fleet-wide Realtime)
- ✅ F1.1–F1.4: OTP screens, tier registration, per-document KYC (license front/back, OR/CR, gov ID), unit details (real SMS vendor still open)
- 🔧 F1.5: in-app camera selfie + ops face comparison (no automated liveness until Phase 2)
- ✅ F6.1 schema + RPCs: declared float, tier caps, reserve/release
- ⬜ F1.6 tiered approval

## Sprint 2 — Pabili core loop

- ✅ F2.1–F2.3: request, pick rider, confirm (photo attachment still missing)
- ✅ F2.5–F2.6: receipt + COD completion
- ✅ F5.1 toggles, F5.2 match RPC + customer picker
- ⬜ F2.4 settlement-mode UI
- 🔧 F5.5 chat (built, not on hosted yet; cancel by agreement missing)
- ⬜ F5.3 live map
- ⬜ F6.5 receipt mismatch

## Sprint 3 — Padeliver & prefund

- ⬜ F3.1–F3.4: Padeliver E2E, delivery-fee-only settlement
- ⬜ F6.2 Xendit prefund path for over-float Pabili (manual GCash proof first, ADR-013)
- ⬜ F6.3–F6.4 rider commission credit + ledger (`rider_credit_ledger`, ADR-028); prefund `payment_intents` later

## Sprint 4 — Safety & Bogo launch

- ⬜ F7.1–F7.4, F5.4, F6.5 disputes
- ⬜ Field test weak signal; EAS production builds

## Phase 2

- F4.x passenger; F2.7 store list moved to Phase 1 (ADR-037), merchant menus/orders still Phase 2; multi-municipality zones
