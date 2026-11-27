# Open questions

Locked pilot answers moved to **`docs/PHASE1_LOCKED.md`** and ADRs in **`docs/DECISIONS.md`**.

## Infrastructure

1. **SMS OTP** — Semaphore vs Twilio (delivery in Bogo)?
2. **Maps** — ADR-003; pick after Sprint 1 scaffold?
3. **Supabase region** — Singapore vs ap-southeast nearest?
4. **Staging** — Who owns shared Supabase staging + test devices?

## Team & ops

5. **CODEOWNERS** — GitHub `@handles` for mobile / admin / DB?
6. **On-call** — Who handles payment/float incidents during pilot?

## Post-pilot tuning (not blocking Sprint 1)

7. Per-km fee outside Bogo proper (`deliveryFeePerKmPhp` currently `0`).
8. Bisaya UI — which screens first after English MVP?
9. Vendor liveness SDK (F1.5 Phase 2).