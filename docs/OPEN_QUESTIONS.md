# Open questions

Locked pilot answers moved to **`docs/PHASE1_LOCKED.md`** and ADRs in **`docs/DECISIONS.md`**.

## Infrastructure

1. **SMS OTP** — Semaphore chosen (2026-12-01), not wired yet. Dev uses Supabase test phone numbers + a fixed OTP; no vendor is wired yet.
2. ~~**Maps**~~ — decided 2026-12-03: OpenFreeMap tiles + distance estimated in the database (ADR-025); road routing (OSRM or Google) later.
3. **Supabase region** — Singapore vs ap-southeast nearest?
4. **Staging** — Who owns shared Supabase staging + test devices?

## Team & ops

5. **CODEOWNERS** — GitHub `@handles` for mobile / admin / DB?
6. **On-call** — Who handles payment/float incidents during pilot?

## Post-pilot tuning (not blocking Sprint 1)

7. ~~Per-km fee~~ — decided 2026-12-03: distance-based fees configured per zone by ops (ADR-026). Open: the actual Bogo numbers ops will set.
8. Bisaya UI — which screens first after English MVP?
9. Vendor liveness / face-match SDK (F1.5 Phase 2). Phase 1 ships an in-app camera selfie that ops compares to the license by eye — no automated score or spoof detection.