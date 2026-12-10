# Open questions

Locked pilot answers moved to **`docs/PHASE1_LOCKED.md`** and ADRs in **`docs/DECISIONS.md`**.

## Infrastructure

1. **SMS OTP** — Semaphore chosen (2026-12-01); hook built 2026-12-10 (ADR-041), off on hosted. Open: buy credits, get the sender name approved, then go live (README → Real SMS). Dev keeps using test phone numbers + a fixed OTP.
2. ~~**Maps**~~ — decided 2026-12-03: OpenFreeMap tiles + distance estimated in the database (ADR-025); road routing (OSRM or Google) later.
3. **Supabase region** — Singapore vs ap-southeast nearest?
4. **Staging** — Who owns shared Supabase staging + test devices?

## Team & ops

5. **CODEOWNERS** — GitHub `@handles` for mobile / admin / DB?
6. **On-call** — Who handles payment/float incidents during pilot?
10. **Top-up account** — Which Norte GCash account receives rider top-ups, and who approves them day to day (ADR-028)?
11. **Google billing** — When to open a Google Cloud billing account for Routes (ADR-030)?

## Post-pilot tuning (not blocking Sprint 1)

7. ~~Per-km fee~~ — decided 2026-12-03: distance-based fees configured per zone by ops (ADR-026); service-fee bands too (ADR-029). Ops sets the actual Bogo numbers in web-admin; no code change needed.
8. Bisaya UI — which screens first after English MVP?
9. Vendor liveness / face-match SDK (F1.5 Phase 2). Phase 1 ships an in-app camera selfie that ops compares to the license by eye — no automated score or spoof detection.