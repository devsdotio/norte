# Compliance & operations checklist

Not legal advice—use with local counsel and LGU requirements.

## Data privacy (Philippines)

- [ ] NPC registration / privacy policy (RA 10173)
- [ ] Consent flows for location, KYC images, and marketing
- [ ] Data retention policy for KYC and trip logs
- [ ] Breach response contact

## Transport & LGU (Phase 2 gates)

- [ ] MC taxi / TODA permits workflow (F1.6)
- [ ] LTFRB TNVS / CPC for Tier 4 Barkada where applicable
- [ ] LGU endorsements per municipality in 4th District
- [ ] SOS contact list verified with Bogo PNP / LGU (F7.2)

## Financial

- [ ] Xendit merchant KYC and webhook security
- [ ] Ledger audit trail for commissions and driver wallet (F6.3–F6.4)
- [ ] Rider **float / cash-on-hand** policy documented (`docs/PAYMENTS.md`) and rider agreement
- [ ] Receipt image retention & privacy (F2.5)
- [ ] Dispute SOP for COD refusal and prefund mismatch (F6.5, F7.4)

## Product launch (Bogo pilot)

- [ ] Merchant onboarding SOP (carinderia, sari-sari)
- [ ] Driver onboarding SLA for KYC review
- [ ] Incident escalation playbook (F7.3)

## Testing before district expansion

- [ ] Load test dispatch query with realistic driver density
- [ ] Failover if Realtime degraded (polling fallback)
- [ ] Per-zone fare config review with local officials