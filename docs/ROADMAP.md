# Implementation roadmap

Aligned with `docs/PILOT.md` and `docs/PAYMENTS.md`. Live status: **`docs/PHASE1_STATUS.md`**.

## Next — design round 2026-12-07

Specs approved in `docs/superpowers/specs/2026-12-07-*`. Build order: **test hardening** (ADR-034) → **Pabili ordering v2** (Google maps, road distance, store list + search, in-errand chat; ADR-035–038) → **rewards and ratings** (F9.1–F9.4, F7.3; ADR-039/040).

## Now — pilot hardening (2026-12-04)

Order and reasons in **`docs/plans/pilot-hardening.md`**; pass/fail in **`docs/PILOT_CHECKLIST.md`**. It pulls these items ahead of the sprints below: F1.10 send back → F1.1 SMS → F5.6 push + live status → F6.3/F6.4/F7.6 commission credit → F2.8 fastest rider → F3.3 guards + F2.9 service fee → F3.4 proof of delivery → F3.1 Padeliver form.

## Sprint 1 — Foundation & trust

- ✅ Supabase migrations per **`docs/DATABASE.md`**: PostGIS, profiles, `rider_profiles`, `service_zones`, `rider_presence`, `errands`, RLS, pick/accept/decline RPCs
- ✅ Capacity defaults per **`docs/SCALABILITY.md`** (location throttle, no fleet-wide Realtime)
- ✅ F1.3–F1.4: tier registration, per-document KYC (license front/back, OR/CR, gov ID), unit details
- 🔧 F1.1–F1.2: OTP screens and Semaphore SMS hook built (waits on credits); customer name, consent and saved place built (privacy notice text is a draft)
- 🔧 F1.5: in-app camera selfie + ops face comparison (no automated liveness until Phase 2)
- ✅ F6.1 schema + RPCs: declared float, tier caps, reserve/release
- ⬜ F1.6 tiered approval

## Sprint 2 — Pabili core loop

- ✅ F2.1–F2.3: request (order stepper, item photos), pick rider, confirm; not tried on a phone
- ✅ F2.5–F2.6: receipt + COD completion
- ✅ F5.1 toggles, F5.2 match RPC + customer picker
- 🔧 F2.4 settlement mode: pay-the-store choice built; over-float warning and prefund open
- 🔧 F2.8 Fastest rider built; F2.7 store directory + ranking built (no Google search)
- 🔧 F5.5 chat (built, on hosted; cancel by agreement missing)
- 🔧 F5.3 Android background location + customer follows their rider (not tried on a phone)
- 🔧 F6.5 receipt mismatch (over-budget approval, all sides built)

## Sprint 3 — Padeliver & prefund

- 🔧 F3.1–F3.4: Padeliver form, pickup flow, drop-off photo, wrong-pin report, delivery-fee-only settlement built; cargo size (F3.2) and road distance (F3.3) open
- ⬜ F6.2 prefund for over-float Pabili — plan not decided (ADR-013 manual GCash proof vs ADR-066 PayMongo)
- ✅ F6.3 rider commission credit (manual GCash top-ups; PayMongo online top-ups built, off until the account and secrets exist)
- 🔧 F6.4 credit ledger + earnings built (`rider_credit_ledger`, ADR-028); prefund `payment_intents` later

## Sprint 4 — Safety & Bogo launch

- ⬜ F7.1 trip share, F7.2 SOS, F5.4 offline queue
- 🔧 F7.3 ratings (customer → rider), F7.4 web admin incl. post-delivery problem reports
- ✅ F1.15 account deletion code, F1.16 KYC retention, F7.7 photo retention; 🔧 F7.8 Monitoring, F7.9 finance
- ⬜ Field test weak signal; EAS production builds

## Phase 2

- F4.x passenger; F2.7 store list moved to Phase 1 (ADR-037), merchant menus/orders still Phase 2; multi-municipality zones
