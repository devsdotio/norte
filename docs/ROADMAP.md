# Implementation roadmap

Aligned with `docs/PILOT.md` and `docs/PAYMENTS.md`.

## Sprint 1 — Foundation & trust

- Supabase migrations per **`docs/DATABASE.md`**: PostGIS, profiles, `rider_profiles`, `service_zones`, `rider_presence`, `errands` skeleton, RLS, accept-RPC stub
- Capacity defaults per **`docs/SCALABILITY.md`** (location throttle spec, pooler, no fleet-wide Realtime)
- F1.1–F1.4: OTP, rider KYC, tiers
- F6.1 schema: declared float, tier caps (server-enforced stubs)

## Sprint 2 — Pabili core loop

- F2.1–F2.3, F2.4, F5.2–F5.3: request, pick rider, confirm, settlement mode UI
- F5.1 toggles, F5.5 chat
- F2.5–F2.6: receipt + COD completion

## Sprint 3 — Padeliver & prefund

- F3.1–F3.4: Padeliver E2E, delivery-fee-only settlement
- F6.2 Xendit prefund path for over-float Pabili
- F6.3–F6.4 commission wallet + ledger

## Sprint 4 — Safety & Bogo launch

- F7.1–F7.4, F5.4, F6.5 disputes
- Field test weak signal; EAS production builds

## Phase 2

- F4.x passenger; F2.7 optional store directory; multi-municipality zones