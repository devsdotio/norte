# Compliance & operations checklist

Not legal advice—use with local counsel and LGU requirements.

Business permits, BIR, consumer rules, terms, payments, riders, pasahero and Google Play: [`LAUNCH_REQUIREMENTS.md`](LAUNCH_REQUIREMENTS.md).

## Data privacy (Philippines)

- [ ] NPC registration / privacy policy (RA 10173)
- [~] Consent flows — KYC image + selfie consent recorded in-app (`rider_profiles.kyc_consent_at`, version `KYC_CONSENT_VERSION`); location consent is the OS permission prompt; marketing consent absent
- [~] Customer privacy consent (F1.2, ADR-033) — recorded in-app at sign-up (`profiles.customer_privacy_accepted_at`, `customer_privacy_version`, version `CUSTOMER_PRIVACY_VERSION`, set only by `customer_complete_profile`). **The notice text in the app (`CUSTOMER_PRIVACY_NOTICE`) is a draft: the final text, reviewed against RA 10173, is a pilot-launch blocker.** Customer names are shown to the assigned rider and to ops only
- [ ] **Rider short names to customers (F9.5, ADR-045):** customers see a rider's first name + last initial on errands that rider accepted or delivered for them, and in their suki list. The rider privacy notice must say so; bump `KYC_CONSENT_VERSION` so existing riders see it once.
- [x] Map attribution: every map shows "© OpenStreetMap contributors" (ODbL, OpenFreeMap tiles, ADR-025) — expanded attribution in `apps/mobile/src/features/map/map-html.ts`, checked by its test
- [ ] **Google Maps Platform terms (ADR-035–037, planned):** Google's logo and terms on every Google map, "Powered by Google" on search results; Places results shown only on a Google map (the OpenFreeMap fallback turns Google search off); store only `place_id` plus the customer-confirmed or ops-checked name and pin, not Google's address text; confirm the Routes terms allow using the distance for pricing and how long route results may be cached — **check before building**
- [ ] **In-errand chat (ADR-038, built 2026-12-12):** readable only by the errand's customer, rider and ops; phone numbers not shown; photos in a private bucket; reports go to ops; chat photos removed 90 days after the errand ends (F7.7), message text retention to decide with trip logs
- [ ] **Ratings (ADR-040, planned):** comments seen by ops only; ratings are blind to the other side; no automatic action on low ratings
- [ ] **Referrals and promos (ADR-039):** vouchers (F9.1, built) keep a peppered SHA-256 of the phone in `voucher_identity_claims` so a welcome or new-customer promo is claimed once per number; the pepper is Vault secret `voucher_phone_pepper`. Voucher rows point at the customer `on delete restrict`, so deleting a customer account must first void and detach their vouchers (the F1.15 deletion voids unused vouchers and keeps the rows and the phone hash). Referrals (planned) reuse it. Promo messages to customers need marketing consent (absent today)
- [ ] Errand pickup/drop-off points (ADR-026): stored on the errand for pricing and disputes; only the customer, the assigned rider and ops can read them; quotes purged after 30 days
- [x] KYC images are decoded and re-encoded server-side (`kyc-upload`); EXIF/GPS and other capture metadata never reach storage
- [~] **Account deletion (F1.15, ADR-054, built 2026-12-25, on hosted 2026-12-25; in the next app build):** in the app for customers and riders; anonymises in place (name, phone, places, push tokens removed; history kept without them), soft-deletes the login. KYC data and rider ID claims stay 12 months from `profiles.deleted_at` for fraud checks; chat and order photos are kept until a retention period is decided.
- [~] Data retention policy for KYC and trip logs — **KYC images and typed details: 12 months after rider deactivation** (`PHASE1_BOGO.kycRetentionMonthsAfterDeactivation`; deactivated = account deleted, or suspended/rejected 12 months with no change; ADR-055, F1.16 `20260108090000`, on hosted 2026-12-25 with cron `kyc-purge` 03:47 Manila; ID/plate claims stay), trip-log retention still open
- [ ] **Payment webhook payloads (F6.3, ADR-053/066):** `payment_webhook_events.payload` stores each PayMongo (earlier Xendit) notification as received, which may hold payer personal data (name, e-mail, mobile number). Service-role only (no app or admin page reads it). **Retention period to decide**; no purge job yet
- [ ] **Crash reports (ADR-058):** the app sends crash reports and 10% performance traces to Sentry (US region), scrubbed on the phone of user, phone, email, location and tokens (`crash-scrub.ts`). The privacy notice (`CUSTOMER_PRIVACY_NOTICE` and the rider notice) must name it before the public launch; bump the consent versions when it does
- [ ] **Public repository (ADR-059):** the code is public since 2026-12-26; no secrets in it. Vercel Hobby is non-commercial: move to Pro before paid pilot use
- [ ] Breach response contact

## Rider background checks (Phase 1, F1.7 — planned)

- [ ] Barangay Clearance for tier 1 riders
- [ ] NBI or Police Clearance for tiers 2–4
- [ ] Clearance validity window agreed (e.g. issued within 6 months) and recorded in `PHASE1_LOCKED.md`

## Transport & LGU (Phase 2 gates)

- [ ] MC taxi / TODA permits workflow (F1.6)
- [ ] LTFRB TNVS / CPC for Tier 4 Barkada where applicable
- [ ] LGU endorsements per municipality in 4th District
- [ ] SOS contact list verified with Bogo PNP / LGU (F7.2)

## Financial

- [ ] PayMongo merchant KYC and webhook security — webhook security is built for rider top-ups (ADR-066: `Paymongo-Signature` HMAC checked in constant time with a replay window, checkout re-fetched from PayMongo before any credit, sweep and daily reconciliation) but **not live or tried against PayMongo**; merchant KYC (Norte's business account) is not done
- [ ] Ledger audit trail for commissions and rider commission credit (F6.3–F6.4, ADR-028)
- [ ] Rider **float / cash-on-hand** policy documented (`docs/PAYMENTS.md`) and rider agreement
- [~] Receipt image retention & privacy (F2.5) — **order photos (receipts, proofs, item and chat photos) removed 90 days after the errand ends** (F7.7, `20260107090000`, on hosted 2026-12-25, daily 03:17 Manila); errands with an open case, review or report keep theirs
- [ ] Dispute SOP for COD refusal and prefund mismatch (F6.5, F7.4)

## Product launch (Bogo pilot)

- [ ] Merchant onboarding SOP (carinderia, sari-sari)
- [ ] Driver onboarding SLA for KYC review
- [ ] Incident escalation playbook (F7.3)

## Testing before district expansion

- [ ] Load test dispatch query with realistic driver density
- [ ] Failover if Realtime degraded (polling fallback)
- [~] Outage notice and minimum app version from Vercel Global Config, independent of Supabase (ADR-068, built 2026-12-29, Global Config store `norte-app-status` created and linked the same day; phone check pending); runbook in `SCALABILITY.md` → Outages and backups
- [ ] Per-zone fare config review with local officials