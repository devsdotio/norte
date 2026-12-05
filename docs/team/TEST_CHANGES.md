# Test changes

Existing tests protect features that already work. Add new ones freely; change an existing one
only when the **behaviour it checks was deliberately changed**, never to make a failing build pass.

`scripts/check-tests.mjs` (CI) fails when a test is removed, renamed or skipped without a line here:

    - YYYY-MM-DD · `path/to/file.test.ts` · "exact test title" · why the old behaviour no longer applies

## Log

- 2026-12-05 · `supabase/tests/cancel_goods_cases.test.sql` · "apps cannot settle a case", "web-admin (service role) can settle a case" and every `admin_resolve_cancel_case` call · `admin_resolve_cancel_case` gained a required `p_customer_at_fault boolean` (F1.2, 20251206120000; the five-argument version is dropped). The two privilege checks name the six-argument signature, and each call passes `false` as the new last argument; titles, inputs and expected results otherwise unchanged

- 2026-12-05 · `supabase/tests/{errand_lifecycle,fare_guards_service_fee}.test.sql` · fixtures only · a customer with fewer than 2 delivered errands can now ask for at most ₱300 of goods on a rider-fronted COD Pabili (F1.2, 20251206100000), and these files' customers (e1, cc) order ₱600–₱1,000. Setup inserts 2 delivered Padeliver errands for that customer (rolled back); no assertion changed

- 2026-12-04 · `packages/shared/src/domain/kyc-events.test.ts` · "matches the rider_kyc_events check constraint" · title unchanged; the constraint gains `sent_back` (F1.10, 20251204110000), so the expected list does too

- 2026-12-03 · `apps/mobile/src/lib/multipart.test.ts` · "keeps a large file intact" · title and check unchanged (every byte must match); compares with `Buffer.compare` instead of a deep `toEqual` over 300k elements, which took ~3 s and hit the 5 s timeout on a loaded machine
- 2026-12-02 · `packages/shared/src/brand/tokens.test.ts` · "uses the blueprint palette" · palette is Sunset Coral again (ADR-024); replaced by "uses the Sunset Coral palette"
- 2026-12-02 · `packages/shared/src/brand/tokens.test.ts` · "maps each service to its accent" · ADR-020 service accents not adopted (ADR-024); replaced by "gives each service its own accent"
- 2026-12-02 · `packages/shared/src/brand/tokens.test.ts` · "always puts Midnight Ink text on Volt Lime" · no Volt Lime (ADR-024); replaced by "always puts Graphite Navy text on Sunset Coral"
- 2026-12-03 · `supabase/tests/kyc_review.test.sql` · "expired license refused", "absurd license expiry refused", "unusable plate refused" · titles and assertions unchanged; `rider_save_vehicle` now refuses these values on save (20251203090000), so the setup writes them as superuser instead of through the RPC
- 2026-12-03 · `packages/shared/src/domain/rider-onboarding.test.ts` · "does not ask a bicycle rider for a vehicle" · every tier now photographs its unit on the Unit step (ADR-021, decided 2026-12-03); replaced by "asks a bicycle rider only for a unit photo". The shared `complete` fixture now includes the unit photo
- 2026-12-03 · `packages/shared/src/domain/kyc.test.ts` · "caps text fields at KYC_VEHICLE_TEXT_MAX_CHARS" · title unchanged; checks the OR number instead of model, which the Unit step no longer asks for
- 2026-12-03 · `supabase/tests/kyc_review.test.sql` · "tier 1 documents", "motorised documents" · every tier now needs `vehicle_photo` (ADR-021, 20251203100000): expected kinds include it, motorised count 6 → 7; fixtures for b8/b9 upload it and b8 approves it before ops approval
- 2026-12-03 · `supabase/tests/rider_trust_lock.test.sql` · `pg_temp.upload_all` fixture · uploads `vehicle_photo` as well, so complete applications stay complete
- 2026-12-03 · `scripts/e2e/rider-flow.mjs` · fixtures only · CI `database` job failed since PR 12: the flow uploaded six documents, but `vehicle_photo` is now required (20251203100000). Uploads and the document/object counts include it; no check removed. Added "submit refused without the unit photo"
- 2026-12-03 · `supabase/tests/rider_trust_lock.test.sql` · "saving an unchanged form keeps document approvals" · title unchanged; a complete application now has 7 documents (unit photo), so the expected count is 7
- 2026-12-04 · `supabase/tests/delivery_quotes.test.sql` · "the seeded flat fare prices it at ₱55" · failed on hosted once ops edited Bogo's live fare (2026-12-03); the test now sets a flat ₱55 fare for Bogo itself (rolled back) before quoting. Same check (5500); renamed "the zone's flat ₱55 fare prices it at ₱55"
- 2026-12-04 · `supabase/tests/fares.test.sql` · "every zone starts as its old flat fee" · title unchanged; checks Bogo's first (seeded) fare version instead of the current one, since ops may have added newer versions on hosted. Now also checks the no-store fee is ₱55
- 2026-12-04 · `supabase/tests/fares.test.sql` · "earlier versions are kept" · title unchanged; counted 2 versions, which assumed no ops edits. Now every version that existed before the change is still there, and the new "a change adds one version" checks exactly one was added
- 2026-12-04 · `supabase/tests/errand_lifecycle.test.sql` · fixtures only · errored on hosted ("errand not in transit"): the live Bogo fare made the fee ≠ ₱55, so "short cash refused" settled the errand. Setup adds an admin (a5) and sets a flat ₱55 Bogo fare (rolled back); no assertion changed
- 2026-12-04 · `supabase/tests/errand_lifecycle.test.sql` · section 9 comment only · renamed "cancel mid-trip" → "cancel after the rider accepts (before shopping)": since 20251204130000 a customer can cancel only while `confirmed`, which is what the section already did; no assertion changed
- 2026-12-04 · `supabase/tests/{errand_lifecycle,errands_realtime,delivery_quotes,admin_cancel_errand,cancel_goods_cases,rider_trust_lock}.test.sql` · fixtures only · riders now need commission credit to go online and to be picked or accept (ADR-028, 20251204170000). Each test gives its fixture riders a ₱1,000 `adjustment` row right after creating them (rider_trust_lock: before section 8); no assertion changed
- 2026-12-04 · `scripts/e2e/rider-flow.mjs` · added checks · before "approved rider goes online": a rider with no credit is refused, a rider cannot call `admin_adjust_rider_credit`, and ops adds ₱1,000 through it; no check removed
- 2026-12-04 · `supabase/tests/{errand_lifecycle,errands_realtime,admin_cancel_errand,cancel_goods_cases,rider_trust_lock,rider_credit}.test.sql` · fixtures only · apps can no longer call `create_errand` (ADR-031, 20251204180000). Each file defines `pg_temp.create_errand` (same parameters, runs as `service_role`) and its calls go through it; acting customer, inputs and assertions unchanged
- 2026-12-04 · `supabase/tests/delivery_quotes.test.sql` · "… needs sign-in" (privilege list) · `quote_delivery` gained a trailing `p_estimated_goods_centavos` (ADR-029, 20251204180000), so the checked signature ends in `bigint`; same check
- 2026-12-04 · `supabase/tests/{errand_lifecycle,rider_credit,fare_guards_service_fee}.test.sql` · fixtures only · settling now needs a drop-off photo (ADR-031, 20251204190000). Each file defines `pg_temp.dropoff_photo` (writes the `job_proofs` row the upload + RPC would) and calls it right before the first settle; no assertion changed
- 2026-12-04 · `apps/mobile/src/lib/kyc-capture.test.ts` · "never opens the photo library (camera only for rider evidence)" · title and rider checks unchanged; exempts `src/lib/customer-gallery.ts` alone, the Padeliver customer's payment screenshot picker (F3.4, decided with Rendyll 2026-12-04: a screenshot can only come from the gallery). Every other file must still never open the library
