# Database design & optimization

**Canonical** for Postgres schema, migrations, indexes, RLS, and what belongs in the DB vs Storage. Implement via `supabase/migrations/`; align Zod/types in `@norte/shared`.

Before authoring migrations, follow Supabase/Postgres performance guidance (indexes, RLS, connection pooling, locking). See also `docs/SCALABILITY.md` for traffic growth tiers.

## Design goals

1. **Server-authoritative** — errand status, float reserve/release, settlement, and ledger writes happen in **transactions** (RPC or Edge Function), not from client `UPDATE` alone.
2. **Queryable over convenient** — columns you filter or join on (status, `zone_id`, `kind`, money) are real columns, not buried in untyped JSON.
3. **Small hot rows** — active-trip tables stay narrow; large blobs and histories are split or archived.
4. **Zone-ready** — every operational row is attributable to a `service_zone` (or null only during migration).
5. **RLS by default** — no user-facing table without policies; admin bypass only in server-side web-admin.

## Money & types

| Data | Postgres type | Notes |
|------|---------------|--------|
| PHP amounts (goods, fees, float) | `bigint` **centavos** (×100) or `numeric(12,2)` | **Never** `float`/`real`. Prefer **centavos as `bigint`** for ledger math. |
| IDs | `uuid` | `gen_random_uuid()`; consider time-ordered UUIDs later if index bloat matters. |
| Timestamps | `timestamptz` | Always UTC in DB; apps format for PH. |
| Enums | `text` + `CHECK` or Postgres `enum` | Must match `@norte/shared` literals (`SettlementMode`, `ErrandStatus`, …). |
| Geo | `geography(Point, 4326)` | PostGIS; use **geography** for distance in meters (`ST_DWithin`). |
| Zone boundary | `geography(Polygon, 4326)` | One row per municipality in `service_zones`. |

Domain defaults for caps and fees remain in `PHASE1_BOGO`; **per-zone overrides** live in `service_zones` / `zone_fare_config` rows, not duplicated in rider rows.

## What lives where

| Store | Use for | Do **not** use for |
|-------|---------|-------------------|
| **Postgres** | Errands, status, float, ledger, profiles, presence, chat metadata, audit events | Full image bytes, long chat transcripts at high volume without archival plan |
| **Supabase Storage** | KYC scans, receipt photos, POD images, prefund screenshots | Primary search/filter fields (store path + content hash in DB) |
| **Client (MMKV/SQLite)** | Offline outbox, draft forms, cached zone list | Source of truth for money or errand status |
| **Edge / CDN** | Static assets | Dynamic errand state |

**Rule:** DB rows hold `storage_path`, `mime_type`, optional `sha256`, and `uploaded_at` — not base64.

## Table groups (Phase 1 target)

Names are normative for first migrations; extend via `docs/MODULES.md` checklist.

### 1. Identity & config (low churn)

| Table | Purpose |
|-------|---------|
| `profiles` | 1:1 with `auth.users`; role, display name, phone, locale. **Customer trust (`20251206090000`, ADR-033):** `customer_status` (`active` / `suspended`), `customer_privacy_accepted_at`, `customer_privacy_version`. Clients can't write them (not in the column grant; a guard trigger also blocks direct service-role writes); only `customer_complete_profile` (name + consent, any signed-in role; a verified rider's name stays locked) and `admin_set_customer_status` (service role, reason ≥ 10 chars) change them |
| `customer_status_events` | Suspend / reinstate log (`20251206090000`): customer, `from_status` → `to_status`, reason, admin, time. RLS on, no policies; service role reads only; written by `admin_set_customer_status` |
| `rider_profiles` | Tier, KYC status (`draft` → `pending` → `approved` / `rejected` / `resubmit` / `suspended`), service toggles, `kyc_submitted_at`, KYC consent (`kyc_consent_at`, `kyc_consent_version`); commission credit lives in the planned `rider_credit_ledger` (ADR-028), not a balance column |
| `rider_vehicle_details` | 1:1 unit data read off the license + OR/CR: plate, OR/CR numbers, make/model/color, franchise, engine/chassis, license number + expiry |
| `customer_addresses` | A customer's saved places (ADR-023): label (`home`/`work`/`other`), barangay, landmark, optional in-zone point, derived `zone_id`, one `is_default` per user. Written only by `save_customer_address` |
| `service_zones` | Polygon, slug, `enabled`, `phase`, `delivery_fee_base_centavos` (not a separate setting: `admin_set_zone_fare` keeps it at the current `zone_fare_config` fee at 0 m; the customer store page and admin sidebar "Delivery from" labels read it) |
| `zone_fare_config` | **Built (`20251204090000`, ADR-026).** Versioned, append-only fare rules per zone: `pricing_model` (`flat`/`per_km`/`bands`), base fee, included metres, per-km rate, bands, min/max fee, rounding step, max distance, `distance_basis`, `no_store_fee_centavos`, `created_by`. Current = newest row (`created_at desc, id desc`). Written only by `admin_set_zone_fare(p_admin_id, p_zone_id, p_config, p_note, p_expected_version_id, p_confirm_zone_name)` (service role; `20260105090000`, on hosted 2026-12-24). It refuses a reason under 10 or over 500 characters, a zone name that doesn't match (input trimmed, case-sensitive), a null or stale expected version (zone row locked) and a config identical to the current one. So it can't write a zone's **first** version: seed one in the migration that adds the zone, as every current zone has |

**Indexes:** `service_zones(slug)` unique; GIST on zone polygon.

### 2. Operational hot path (high read/write)

| Table | Purpose |
|-------|---------|
| `rider_presence` | One row per rider: `online`, `last_location`, `declared_cash_centavos`, `reserved_float_centavos`, `updated_at` |
| `errands` | Current errand snapshot: `kind`, `status`, `settlement_mode`, parties, estimates, `zone_id`, timestamps. **Customer trust (`20251206100000`, `20251206110000`):** `goods_cap_centavos` (the new-customer cap in force at creation, null = none) and `receipt_over_cap_confirmed_at` (set when the rider confirmed a receipt over it). **Built (`20251204100000`):** `pickup_location` / `dropoff_location` `geography(Point)`, `distance_meters`, `fare_basis`, `fare_config_id`, `quote_id`, `rider_quote_id` — copied from the quote |
| `delivery_quotes` | **Built (`20251204100000`).** Server-priced fee offers: customer, zone, kind, points, distance legs, `distance_source` (`estimate` today; `osrm`/`google` once road routing is added), fare version, fee, optional rider, `expires_at` (10 min), `used_at`. Select-own RLS; written only by `quote_delivery` (SECURITY DEFINER, computes distance in PostGIS). Short-lived: purge used/expired rows after 30 days |
| `float_reservations` | Optional explicit reservation rows linked to `errand_id` (if not only denormalized on presence) |

**Errand state:** Use `ErrandStatus` from `@norte/shared`. Transitions only through `accept_errand`, `confirm_errand`, `advance_errand_status`, etc. — each uses `UPDATE … WHERE id = $1 AND status = $expected` inside a transaction.

**Indexes (errands):**

- `(customer_id, created_at DESC)` — history
- `(rider_id)` **partial** `WHERE status NOT IN ('delivered','cancelled','disputed')` — active job
- `(zone_id, status, created_at)` **partial** `WHERE status IN ('awaiting_rider','awaiting_confirm',…)` — ops dashboards
- **Unique partial** `(rider_id) WHERE status NOT IN ('delivered','cancelled','disputed')` — one active errand per rider (`errands_one_active_per_rider_idx`)

**Indexes (rider_presence / matching F5.2):**

- GIST on `last_location`
- **Partial** btree: `(zone_id, online)` `WHERE online = true`
- Composite eligibility filters (tier, toggles) as btree columns — avoid function-heavy indexes until needed

### 3. Audit & money (append-mostly)

| Table | Purpose |
|-------|---------|
| `errand_status_events` | Append-only: `errand_id`, `from_status`, `to_status`, `actor_id`, `at`, `note` (ops reason, 1–500 chars; readable by the errand's customer and rider) |
| `errand_cancel_cases` | `kind` `goods` (`20251204150000`) or `parcel` (`20251225090000`: a Padeliver cancelled in `picking_up`/`in_transit`; no amounts, `outcome` `parcel_returned_to_seller`, `parcel_delivered`, `parcel_not_picked_up`). A goods case: one per `rider_fronts_cod` Pabili cancelled in `purchasing`/`in_transit`: rider, customer, receipt total (if any), goods budget, `assumed_spent_centavos` (taken off declared cash), `open` → `resolved` with `outcome` (`rider_paid_back` + amount, `rider_kept_goods`, `goods_returned`, `nothing_bought`), note, who/when. Rider selects own; no client writes; ops via `admin_resolve_cancel_case` (6 args since `20251206120000`: ops must say whether it was the customer's fault, stored in `customer_at_fault`, null until resolved; only `true` counts as a no-show) |
| `errand_receipts` | One Pabili receipt per errand: photo `storage_path`, `mime_type`, `goods_total_centavos`, submitting rider |
| `rider_kyc_documents` | One row per `kind` (`government_id`, `drivers_license_front`, `drivers_license_back`, `vehicle_or`, `vehicle_cr`, `selfie`, `vehicle_photo` — the unit photo, required for every tier since `20251203100000`): `storage_path`, `mime_type`, `sha256` (content fingerprint for cross-account reuse), `review_status`, `review_note`, `reviewed_by`/`reviewed_at`; bucket `kyc-documents` is written only by the `kyc-upload` Edge Function (JPEG re-encode, no client writes) |
| `rider_credit_ledger` | Append-only rider commission credit (ADR-028, `20251204160000`): `rider_id`, `entry` (`topup` + / `hold` − / `release` + / `commission` − / `adjustment` ±), `amount_centavos` (signed), `job_kind` + `job_id`, `topup_id`, `actor_id`, `reason`. **Balance = SUM(amount)**; a job has one hold and at most one release (unique index), so a hold is open until its release. Update/delete blocked by trigger; no client or service-role writes; riders select their own. Writes per rider are serialised by an advisory lock (`rider_credit_lock`) |
| `rider_credit_topups` | Rider top-ups (F7.6, ADR-053/066), `method` `gcash_manual`, `paymongo` or `xendit` (history). Manual: amount, **GCash reference number** (10–16 digits; unique among non-rejected requests; null for online rows), `pending` → `approved` / `rejected` (reason required), reviewer; approving needs the amount ops saw in GCash (`20260104090000`). Online (`20260111090000`): `provider_reference_id` and `provider_payment_id` (PayMongo checkout session `cs_…`; both unique), `provider_charge_id` (`pay_…`, unique), `paid_via` (gcash / paymaya / qrph), `provider_closed_at` (PayMongo confirmed the session takes no more payment; null = it still could), `checkout_url`, `expires_at` (Norte's), `paid_at`, `paid_amount_centavos`, `paid_currency`, `fee_centavos` (Norte's cost), `flag` (mismatch or start failure), `resolved_note`; statuses also `expired`, `failed`, `cancelled`, `review`; one unpaid (`pending`) online row per rider. Approval appends the `topup` ledger row in the same transaction (one per top-up). No screenshot: rider photos are camera-only. Web-admin reads balances with `admin_rider_credit_balances(uuid[])` (service role only) |
| `payment_settings` | One row: Norte's GCash name + number (top-ups closed until set), `min_online_credit_centavos` (₱200), top-up min/max (₱100 / ₱5,000). **Customer trust (`20251206100000`, ADR-033):** `new_customer_goods_cap_centavos` (₱300), `new_customer_until_delivered` (2), `wrong_pin_flag_reports` (2; moved here from the shared constant, which stays as the default). **Top-up switches (`20260104090000`):** `xendit_topups_enabled` (false), `manual_topups_enabled` (true), `xendit_payment_expiry_minutes` (30; 10–1440). Signed-in users read; ops changes via `admin_set_payment_settings` and `admin_set_customer_trust_settings` |
| `payment_webhook_events` | Inbox for provider notifications (`20260104090000`): `provider`, `event`, `dedupe_key` (unique per provider), `payload`, `received_at`, `processed_at` (null = retry is processed again), `outcome`, `error`. RLS on, no app access; service_role reads, writes only via `payment_record_webhook` / `payment_finish_webhook`; `provider` `paymongo` (or `xendit`, history) |
| `payment_reconciliation_runs` | One row per `sweep` or `daily` run (`provider`): period, `checked`, `mismatches`, start/finish, `error`. Service_role reads; writes via RPCs |
| `payment_reconciliation_items` | Findings: `run_id`, `kind` (`paid_not_credited`, `credited_not_paid`, `amount_mismatch`, `reversed`, `open_review`), `provider_payment_id`, `topup_id`, both amounts (`provider_amount_centavos`, `norte_amount_centavos`), `resolved_by/at`, `note`; one unresolved item per kind and payment. Service_role reads; resolved by `admin_resolve_reconciliation_item` |
| `payment_reconcile_settings` | One row (`20260104090000`, renamed in `20260111090000`): the `paymongo-reconcile` URL and the secret pg_net sends; no access for apps or the service key. Empty = cron does nothing |
| `job_proofs` | Proof photos (ADR-031, `20251204190000`): `job_kind` + `job_id`, `kind` (`dropoff` now; `pickup` later), `rider_id`, `storage_path` (`{errand_id}/…` in the private `job-proofs` bucket), `mime_type`; one per job and kind (a retake replaces it). Written only by `rider_submit_dropoff_proof` (in transit, object must exist); the errand's customer and rider read. `rider_settle_errand` needs a drop-off row |
| `job_pin_reports` | "Pin was wrong" (ADR-031): `job_kind` + `job_id`, `pin` (`pickup` = store / pickup point, `dropoff`), rider, customer, step, note (≤ 300), the rider's last location + time, `open` → `reviewed` (by, at, note). One per pin per rider per job (`20260103110000`; the customer's flag counts distinct pins). Written by `rider_report_wrong_pin` (any active step; fee unchanged) and `admin_review_pin_report` (service role). Riders read their own; customers don't see reports |
| `errand_seller_proofs` | Padeliver "already paid the seller" proof (F3.4, `20251205090000`): one per errand; `customer_id`, optional `storage_path` (`{errand_id}/…` in `job-proofs`, the customer's own upload, mime from the object) and/or `note` (≤ 200). Written only by `customer_attach_seller_proof` while the errand is `awaiting_rider` / `awaiting_confirm` / `confirmed` (locked once the rider heads to pickup); the errand's customer and rider read it |
| `ledger_entries` | Append-only: amount, type, `errand_id`, wallet, idempotency (prefund / PayMongo; commission uses `rider_credit_ledger`) |
| `payment_intents` | PayMongo / manual prefund IDs, status, link to errand |
| `errand_settlements` | Door cash record: receipt goods, delivery fee, tip, 12% commission, cash collected, change |

**Ledger idempotency:** `UNIQUE (provider, idempotency_key)` on `ledger_entries` (or `payment_events`). Webhooks must be safe to retry (ADR-004).

**Indexes:** `(errand_id, created_at)` on events; `(rider_id, created_at)` on ledger for earnings views.

### 3b. Dispatch & alerts (ADR-027 / ADR-032)

| Table | Purpose |
|-------|---------|
| `job_offers` | **Built** (`20251230090000`, F2.8, on hosted 2026-12-20): Fastest-rider offers: `job_kind` + `job_id`, `rider_id`, `round` (1 or 2), `status` (`open` / `accepted` / `lost` / `expired` / `declined`), `expires_at`, `responded_at`. Index `(rider_id, status, expires_at)` for the rider's open offers and `(job_kind, job_id, status)`; accept is one RPC that locks the job row, checks one-active-job, float and credit, and closes the other offers. RLS: the rider reads their own rows only; writes only through the dispatch RPCs |
| `job_offer_rounds` | **Built** (`20251230090000`, F2.8, on hosted 2026-12-20): one row per Fastest-rider round tried (`job_kind` + `job_id` + `round`), written by `fastest_make_offers`, so round 2 runs once even when it finds nobody. RLS on, no client or service-role access. |
| `push_tokens` | **Built** (`20251211090000`): Expo push token per device: `profile_id`, `token` (unique), `platform`, `last_seen_at`; owner-only read, changed only through `register_push_token` / `unregister_push_token` (a token moves to whoever signs in on that phone last) |
| `push_outbox` | **Built** (`20251211090000`): one row per push, queued by triggers on `errands` (pick, accept, decline/expiry, steps, cancel), `rider_credit_topups` (decision) and `rider_profiles.kyc_status`; never for the person who made the change. `push_claim` / `push_finish` (service key) for the `send-push` Edge Function; given up after 5 tries or a day; purged a week after it finishes. No app access |
| `push_settings` | **Built**: one row, the `send-push` URL and the secret pg_net sends; no access for apps or the service key. Empty = push off |
| `zone_service_fee_bands` | Versioned Pabili service-fee bands per zone (`up_to_goods_centavos`, `fee_centavos`), like `zone_fare_config` (ADR-029); quotes and errands gain `service_fee_centavos` |

### 3c. Maps, stores, rewards (ADR-035–040; stores built 2026-12-28, F2.7)

| Table | Purpose |
|-------|---------|
| `route_distance_cache` | Road distance per (origin, destination rounded to ~50 m, travel mode): meters, source, fetched at. Lifetime per Google's terms. Service-role only |
| maps usage counters | Monthly counts of map loads, Routes and Places calls against the limits ops sets on the settings row; `record_map_load` RPC |
| `stores` | Zone, name, category, location, landmark, hours, `status` (`listed`/`pending`/`hidden`), `source` (`ops`/`customer`/`google`), `google_place_id`, created/checked by. Read: `listed` in zone + own `pending`; writes by RPC. Merchant seed (`MODULES.md`). `errands.store_id` nullable |
| `reward_rules` | Versioned reward settings (amounts, counts, expiries, budget) like `zone_fare_config` |
| `customer_vouchers` | **Built (F9.1, `20260101090000`)** under this name instead of `customer_rewards`: kind, face/percent, `issued`/`reserved`/`spent`/`expired`/`void` (a cancel returns a voucher to `issued` and stamps `released_at`), errand reference, budget month, expires_at. With `reward_rules`, `reward_budget_months`, `reward_campaigns`, `promo_codes`, `promo_code_uses`, `promo_code_attempts`, `voucher_identity_claims` |
| `promo_codes`, `promo_code_uses` | Ops codes (amount, expiry, max uses, new-only); one use per customer |
| `referral_codes` | One per customer and rider; `profiles.referred_by` (one referrer) |
| `rider_reward_progress` | Milestone and weekly counts, free jobs left |
| `reward_budget_months` | Committed and spent per month; locked when issuing |
| `ratings` | One per (errand, rater); stars, comment (ops-only), created_at |
| `errands.reward_counted` | Set once at settle by the counted-errand checks |
| `errand_cancel_cases.rider_at_fault` | Ops answer, like `customer_at_fault` |

`rider_credit_ledger.entry` widens to `promo`, `bonus`, `commission_waived` (ADR-039).

### 4. Messaging (Phase 1 lean)

| Table | Purpose |
|-------|---------|
| `errand_messages` | **Built** (`20251212090000`): chat per errand (F5.5, ADR-038): sender, recipient, `client_id` (a resend returns the first message), body ≤ 1,000, camera photo path (private bucket `errand-chat`), `created_at`, `read_at`. Open from the rider's accept until delivered/cancelled. Written only through `send_errand_message` (20 a minute) and `mark_errand_messages_read`; read by the errand's customer and rider (RLS) and ops (`admin_errand_messages`). On Realtime |
| `errand_message_reports` | **Built** (`20251212090000`): one report per message, from its recipient: reason, note, status, review. The reporter sees only their own report without the review columns, so read it with named columns, never `*`. Written through `report_errand_message` and `admin_review_message_report` |
| `errand_ratings` | **Built** (`20251214090000`, on hosted 2026-12-14): F7.3 / ADR-040. One row per side per errand: rater, ratee, `rater_role`, `stars` 1–5, `tags` (≤ 4, fixed codes per side), `comment` (≤ 280, ops only: no client column grant). Written only through `rate_errand` (delivered, within 7 days of the settlement, once per side). The rater reads only what they gave (RLS); nobody reads a rating of themselves. Averages through `rider_rating_summaries` (from 5 ratings, counted once a day old, rounded to 0.1, so a single rating can't be read off them); `errand_rating_states` tells the app whether an errand can still be rated |
| `customer_sukis` | **Built** (`20251215090000`, on hosted 2026-12-14): F9.5 / ADR-045. One row per customer–rider pair (a nickname column was added and dropped again by `20251216090000`). Written only through `set_suki` (after 3 delivered errands together, at most 10, rider approved; advisory lock per customer). RLS: the customer reads their own rows; riders read nothing. Reads through `suki_states` (riders the caller had — delivered or accepted, never a pick still waiting — with short name and count, one grouped pass, index `errands_customer_rider_idx`), `my_sukis` (short name, tier, availability as a word) and `rider_errand_is_suki` (the rider, open errands only) |

Cap row size; paginate by `(errand_id, id)` or `created_at`. Archive old trips to cold storage when volume warrants (see lifecycle).

### 3d. Passenger rides (Pasakay part 1, ADR-069 proposed; **not yet on hosted**)

`20260120090000` + `20260121090000`. Nothing is bookable: there is no `rides` table and no `ride` job kind yet (part 2).

| Table | Purpose |
|-------|---------|
| `zone_ride_settings` | PK (`zone_id`, `ride_type`): `enabled` (off by default), `platform_authorized`, `commission_permille` (default 120, 0–300). A check refuses an enabled motorcycle without authorisation. RLS on, no policy; `service_role` select only |
| `zone_ride_fare_config` | Append-only official ride fares per zone and type (a trigger refuses update, delete and truncate); newest per (`zone_id`, `ride_type`) counts. Pricing shape as `zone_fare_config`, plus `per_passenger`, `special_trip_fee_centavos`, `source_reference`. RLS on, no policy; `service_role` select only |
| `payment_settings.ride_discount_permille` | Senior / PWD / student discount (default 200, 0–1000) |
| `rider_ride_profiles` | PK (`rider_id`, `ride_type`): `is_unit_owner`, `franchise_zone_id` (tricycle), `passenger_limit` (tricycle 1–6, motorcycle 1). Rider reads own (RLS); no client writes |
| `rider_ride_permits` | One current upload per (rider, ride type, kind): `storage_path`, `expires_on` (valid through that day, Asia/Manila), `status` pending / approved / rejected, review columns. Rider reads own (RLS); no client writes. Images in `kyc-documents` at `{rider_id}/ride/{ride_type}/{kind}/{uuid}.jpg`, so the KYC retention purge (ADR-055) removes files and rows |

| RPC | Who | Does |
|-----|-----|------|
| `rider_apply_ride_type(ride_type, is_unit_owner, franchise_zone_id, passenger_limit)` | signed-in rider (KYC approved) | Creates or changes the application; another franchise town, passenger limit or (tricycle only) ownership sends that type's permits back to `pending` and moves their `uploaded_at` on. A motorcycle ownership change is stored but keeps its approvals |
| `zone_ride_types(zone_id)` | signed-in apps | The zone's enabled ride types |
| `ride_permit_record_upload(rider, ride_type, kind, path, mime, sha256, expires_on)` | `service_role` (`ride-permit-upload`) | Records an upload as `pending`, with a new `uploaded_at` (`clock_timestamp()`) every time |
| `admin_review_ride_permit(admin, permit, approve, expires_on, note, expected_uploaded_at)` | `service_role` | Approve (may correct the expiry) or reject with a reason of 10+ characters; `pending` only, and only the upload the admin opened: `expected_uploaded_at` must equal the row's `uploaded_at`, so a re-upload or changed application since is refused ("This permit changed since you opened it. Reload and check it again.") |
| `admin_set_zone_ride_fare(admin, zone, ride_type, config, note, expected_version_id, confirm_zone_name)` | `service_role` | New fare version; version-conflict check, reason and typed zone name |
| `admin_set_zone_ride_settings(admin, zone, ride_type, enabled, platform_authorized, commission_permille, confirm_zone_name)` | `service_role` | Switch, authorisation and commission; enabling needs a fare row (and authorisation for motorcycle) |
| `admin_set_ride_discount(admin, permille)` | `service_role` | The discount for every zone |

Internal (no API role): `ride_fare_for`, `ride_commission_for` (mirror `computeRideFare` / `rideCommissionCentavos`), `ride_permit_required_kinds`, `ride_permit_needs_expiry`, `rider_ride_eligible` (for part 2 matching). `kyc_purge_candidates` / `kyc_purge_finish` also cover ride permits.

## Implementation status (migrations)

Migrations live in `supabase/migrations/`; head is `20260121090000_pasakay_ride_permits.sql` (91 files; the two Pasakay ones are not on hosted, the 89 before them are; `20260119090000` on hosted 2026-12-28, PR #164; `20260118090000` on hosted 2026-12-28, PR #162; `20260117090000` on hosted 2026-12-28, PRs #156/#157; F2.7 store ranking on hosted 2026-12-28, PR #153; F2.7 store directory on hosted 2026-12-28, PR #151; F7.4 problem reports on hosted 2026-12-28, PR #149; F5.3 customer rider position on hosted 2026-12-28, PR #148); before it `20260112090000_realtime_user_broadcast.sql` (82 files, all on hosted; ADR-067 live updates on hosted 2026-12-28, PR #146); before it `20260111090000_paymongo_topups.sql` (81 files; all 81 on hosted; F6.3 PayMongo `20260111090000` on hosted 2026-12-28; F7.9 admin finance `20260110090000` and F7.8 admin monitoring `20260109090000` on hosted 2026-12-26); F1.16 KYC retention on hosted 2026-12-25; before it F7.7 photo retention `20260107090000` and F1.15 account deletion `20260106090000` on hosted 2026-12-25; before them the last seven, `20260103093000`–`20260105090000`, audit fixes 2026-12-21, F6.3 Xendit top-ups and the F7.5 fare change confirmation, pushed to hosted 2026-12-24; the rest on hosted earlier; F9.1 audit fixes `20260103090000` pushed 2026-12-23; F9.1 hardening `20260102090000` pushed 2026-12-22; the 4 F9.1 voucher migrations `20260101090000`–`20260101120000` pushed 2026-12-21 from branch `xyp/customer-vouchers`; `20251229090000`–`20251231090000` pushed 2026-12-20 after PRs #88, #89, #90, `send-push` redeployed; `20251227090000` and `20251228090000` pushed 2026-12-20 after PRs #86, #87; `20251225090000` and `20251226090000` pushed 2026-12-19 after PRs #78, #80; `20251223090000` and `20251224090000` pushed 2026-12-19 after PRs #75, #76; `20251219090000`–`20251222090000` pushed 2026-12-17 after PRs #62, #63, #64, #66). `20251207090000` only revokes EXECUTE on 35 internal triggers and helpers (SQL `permission_matrix`, RISK_SCENARIOS P1).

| Group | Tables migrated | Migration(s) |
|-------|-----------------|--------------|
| Identity & config | `profiles`, `service_zones`, `rider_profiles`, `customer_addresses` | `20251127140001`, `20251128110000`–`130000` (role/RLS fixes), `20251129100000` (guards), `20251202120000` (customer places), `20251204090000` (`zone_fare_config`, F7.5), `20251204100000` (`delivery_quotes`, errand pins and pricing columns, F3.3) |
| Hot path | `rider_presence`, `errands` | `20251127150000`, `20251127160000`, `20251128140000`, `20251128150000`, `20251129110000`, `20251204120000` (`errands` on Supabase Realtime, F5.6; RLS limits each subscriber to their own errands), `20251204130000` (`cancel_active_errand`: a customer may cancel only while `confirmed`; riders unchanged) |
| Audit & money | `errand_status_events`, `errand_receipts`, `errand_settlements` | `20251127160000`, `20251129130000`, `20251129140000`, `20251204140000` (`admin_cancel_errand`: ops cancels any open errand with a reason, releases float; service role only, F7.4), `20251204150000` (`errand_cancel_cases`: fronted goods on a cancel after shopping started count as spent and open a case for ops) |
| Trust | `rider_kyc_documents` (+ review columns), `rider_vehicle_details`, `rider_identities`, `rider_unique_claims`, `rider_kyc_events` | `20251128100000`, `20251201090000`, `20251202090000`, `20251203090000` (save-time validation), `20251203100000` (unit photo), `20251204110000` (admin send back: pending → resubmit, `sent_back` event, F1.10); cron job `20251129150000`, `20251202100000` |
| Customer trust (ADR-033; on hosted 2026-12-05) | `customer_status_events`; columns on `profiles`, `payment_settings`, `errands`, `errand_cancel_cases` | `20251206090000` (name, privacy consent, status; `customer_complete_profile`, `admin_set_customer_status`), `20251206100000` (starter cap: `customer_order_gate` called by `create_errand` / `create_errand_v2`, `admin_set_customer_trust_settings`), `20251206110000` (`rider_submit_receipt` takes `p_confirm_over_cap`; refuses an over-cap total without it), `20251206120000` (`customer_at_fault`; `customer_track_record` internal; `rider_errand_customer` for the picked rider; `admin_customers`) |
| Home map preview (F5.2; on hosted 2026-12-10) | — (read-only RPC) | `20251210090000` (`nearby_riders_preview(zone, lng, lat)`: online approved riders within 5 km as ~250 m cells with counts, no ids; origin snapped to the grid and the cut made cell-to-cell; only cells of 2+ riders get a position, `total` counts all; fix from `last_location_at` in the last 10 min; `authenticated` only) |
| Chat (F5.5, ADR-038; on hosted 2026-12-12) | `errand_messages`, `errand_message_reports`; `push_outbox.kind` gains `message` | `20251212090000` (RPCs `send_errand_message`, `mark_errand_messages_read`, `errand_threads`, `report_errand_message`, `admin_errand_messages`, `admin_review_message_report`; bucket `errand-chat`; index `errands_rider_created_idx`; SQL `errand_chat`) |
| Ratings (F7.3, ADR-040; on hosted 2026-12-14) | `errand_ratings` | `20251214090000` (RPCs `rate_errand`, `errand_rating_states`, `rider_rating_summaries`; internal `errand_delivered_at`, `errand_rating_tag_allowed`; SQL `errand_ratings`) |
| Suki riders (F9.5, ADR-045; on hosted 2026-12-14) | `customer_sukis` | `20251215090000`, `20251216090000` (RPCs `set_suki`, `suki_states`, `my_sukis`, `rider_errand_is_suki`; internal `suki_errands_together`, `rider_short_name`, `rider_availability_word`; SQL `customer_sukis`) |
| Audit fixes (2026-12-16; on hosted 2026-12-17) | — (function changes) | `20251219090000`: `rider_submit_receipt` requires the rider's own photo in Storage (`errand-receipts`); `rider_settle_errand` records no tip (`p_tip_centavos` ignored); `quote_rider_fees` uses `rider_location_is_fresh` (10 min) and rounds the rider leg up to 100 m; new client RPC `customer_match_riders(errand_id)` (caller's own errand awaiting a rider, distance rounded to 100 m) and `match_riders_nearby` becomes internal. SQL `audit_fixes` |
| One open COD Pabili for new customers (ADR-033 amendment; **not yet on hosted**, PR #88) | — | `20251231090000` (renamed from `20251228090000`, which the door handoff already uses on hosted): `customer_order_gate` (now volatile) also refuses a second open `rider_fronts_cod` Pabili while the customer is new, after the amount check; a per-customer `pg_advisory_xact_lock` serialises two orders sent at once. SQL `customer_starter_cap` §5, §6b |
| Decline reasons (F2.3; on hosted 2026-12-20, PR #86) | `errand_rider_declines` | `20251227090000` (RPC `rider_decline_errand(errand, reason)`: required reason, 1–200 characters, trimmed; the one-argument version stays for older builds. RLS: the rider reads their own declines, the customer never; web-admin reads with service_role. Not in `errand_status_events.note`, which the customer can read) |
| Item photos (F2.1, spec 2026-12-19 §5; on hosted 2026-12-20) | `errand_item_photos (errand_id, position 1..3, path)`, private bucket `errand-item-photos` (path `{customer_id}/{uuid}.jpg`: uploaded on step 1, before the errand exists). Written only by `customer_attach_item_photos` (the errand's customer, Pabili, before a rider accepts, 1–3 of their own images, once). Read by the customer and `errands.rider_id` (as `rider_errand_customer`; TODO(F2.8) offers). Storage: insert into own folder with at most 10 unattached (`item_photo_uploads_pending`), delete only unattached. Unattached uploads are not cleaned up yet (needs the Storage API; follow-up). SQL `item_photos` |
| Door handoff (F3.4, ADR-050/051; on hosted 2026-12-20) | `errand_handoff_codes`, `errand_handoff_reviews`; columns `errands.arrived_dropoff_at/arrived_dropoff_point/purchase_point`, `payment_settings.handoff_code_min_goods_centavos`; `push_outbox.kind` gains `rider_arrived` | `20251228090000` (RPCs `rider_arrive_dropoff`, `rider_check_handoff_code`, `rider_settle_without_code`, `rider_flag_handoff_problem`, `handoff_code_needed`, `admin_resolve_handoff_review`, `admin_set_handoff_code_min`; `rider_settle_errand` keeps its signature and calls internal `settle_errand_at_door`; `rider_submit_receipt` gains optional `p_lng/p_lat`. RLS: the code is readable by its customer only; reviews by their rider without ops' note. SQL `handoff_code`) |
| Fastest rider (F2.8, ADR-027; on hosted 2026-12-20) | `job_offers`; `push_outbox.kind` gains `job_offer` | `20251230090000` (RPCs `customer_request_fastest_rider`, `customer_fastest_offer_state`, `rider_open_offers`, `rider_accept_offer`, `rider_decline_offer`; internal `fastest_make_offers`, `fastest_advance_offers`, `expire_job_offers` + pg_cron `expire-job-offers`; `push_on_errand_change` sends `rider_accepted` on awaiting_rider → confirmed; `customer_match_riders` returns snapped `snap_lng`/`snap_lat`. SQL `fastest_rider`); an offered rider (open, unexpired offer, still approved) also reads the customer line (`rider_errand_customer`) and item photos via `can_read_errand_item_photos`; the sweep skips errands an accept holds (`for update skip locked`); accept checks location freshness like the pick path |
| Customer vouchers (F9.1, ADR-039; on hosted 2026-12-21) | `reward_rules` (versioned per zone), `reward_budget_months` (Manila month: limit / committed / spent), `reward_campaigns` (≤ 50% off), `promo_codes`, `promo_code_uses`, `promo_code_attempts`, `customer_vouchers` (issued → reserved → spent / back to issued on cancel, expired, void), `voucher_identity_claims` (peppered phone hash, Vault `voucher_phone_pepper`); `errands.reward_counted`; `delivery_quotes.voucher_id/discount_centavos`; `errand_settlements.discount_centavos`; ledger entry `promo` (one per errand) | `20260101090000`–`20260101120000`. Customers only SELECT their own vouchers. Client RPCs `customer_claim_welcome`, `customer_apply_promo_code` (returns error text so failed tries persist), `rider_errand_discount`; triggers `delivery_quotes_voucher_preview`, `errands_voucher_reserve`, `errands_voucher_lifecycle`; `settle_errand_at_door` subtracts the discount; pg_cron `expire-customer-vouchers` (15 min); service `admin_set_reward_rules`, `admin_set_reward_budget`, `admin_upsert_campaign`, `admin_create_promo_code`, `admin_disable_promo_code`, `admin_void_voucher`, `admin_search_vouchers`, `admin_reward_report`. `20260102090000` (hardening, on hosted 2026-12-22): `reward_rules.promo_tries_per_hour` / `rider_daily_counted_limit`, `reward_budget_months.updated_by`, column-level SELECT hides `void_reason`/`voided_by`/`voided_at` from customers, every budget writer locks the month before the voucher, budget moves no longer clamp at 0 (drift raises). `20260103090000` (audit fixes, on hosted 2026-12-23): the welcome is for accounts without a delivered order; a promo code tried before it starts says so and isn't a wrong try; `rider_errand_discount` also answers a rider with an open Fastest rider offer. SQL `customer_vouchers` |
| Passenger rides part 1 (F4.1/F4.5, ADR-069 proposed; **not on hosted**) | `zone_ride_settings`, `zone_ride_fare_config`, `rider_ride_profiles`, `rider_ride_permits`; column `payment_settings.ride_discount_permille` | `20260120090000`, `20260121090000` (section 3d; SQL `ride_settings_fares`, `ride_fares_generated`, `ride_permits`) |
| **Not migrated** | `ledger_entries`, `payment_intents` | — |
| Push (F5.6 part 2, ADR-032; on hosted 2026-12-11, `push_settings` saved) | `push_tokens`, `push_outbox`, `push_settings` | `20251211090000` (`pg_net` call to `send-push` after commit, cron `push-dispatch` each minute and `push-purge` daily; SQL `push_notifications`) |
| Rider location checks (F5.2; on hosted 2026-12-17) | — (function changes) | `20251220090000`: `rider_update_location` and the position sent with `rider_set_online` go through internal `rider_checked_point` (valid coordinates; inside the zone or within 1 km, `PHASE1_BOGO.riderZoneBufferMeters`); `rider_update_location` locks the presence row and skips a write within 5 s of the last one (`riderLocationMinWriteSeconds`). SQL `rider_location_checks` |
| Job timeouts (F2.3 / F5.2; on hosted 2026-12-17) | `errands.status_changed_at` (trigger, backfilled; partial index on open statuses); `errand_rider_releases.reason` adds `timeout` | `20251221090000`: internal `expire_stale_jobs()`, pg_cron `expire-stale-jobs` every minute: confirmed / picking_up for 30 min → given back as `rider_release_errand` does (reason `timeout`, rider pushed); awaiting_rider for 2 h → cancelled; online, no job, no location or presence change for 30 min → offline. Purchasing / in_transit are never changed: admin Errands shows them **Stuck** after 2 h (`isErrandStuck`). SQL `job_timeouts` |
| Riders can't cancel (F5.2 / F7.4; on hosted 2026-12-17) | — (function change) | `20251222090000`: `cancel_active_errand` refuses the errand's rider at every stage (42501, "give it back … contact Norte") and is the customer's only while `confirmed`. Riders give jobs back (`rider_release_errand`) or ops cancels (`admin_cancel_errand`). SQL `rider_cancel` |
| No give-back after heading to a pickup (F3.1 / F5.2, ADR-048; on hosted 2026-12-19) | — (function changes) | `20251223090000`: `rider_release_errand` accepts only `confirmed`; `expire_stale_jobs` gives back only `confirmed` jobs, so a stalled `picking_up` is left for ops (admin "Stuck" flag, `STUCK_JOB_STATUSES`). SQL `padeliver_pickup` |
| Rider photo leftovers (F2.5 / F3.4; on hosted 2026-12-19) | — (storage policies) | `20251224090000`: `job_photo_is_recorded(bucket, name)` (definer helper; locks the errand FOR SHARE first so a delete waits for a recording in progress) + DELETE policies on `storage.objects`: the job's rider removes their own **unrecorded** photos, receipts while `purchasing`/`in_transit`, drop-off photos while `in_transit`. A recorded receipt or drop-off photo, a customer's file, and anything after delivery stay. The app removes leftovers right after the photo is recorded (`takeLeftovers`). SQL `rider_photo_leftovers` |
| Padeliver parcel cases (F3.4 / F7.4; on hosted 2026-12-19) | `errand_cancel_cases.kind` | `20251225090000`: an ops cancel of a Padeliver in `picking_up` or `in_transit` opens a `parcel` case (custody only: no amounts, declared cash untouched; decided 2026-12-19). One table check (`errand_cancel_cases_kind_shape`) ties `cancelled_from`, `outcome` and the amount columns to the kind; `admin_resolve_cancel_case` refuses the other kind's outcomes. Closes the ADR-048 known gap |
| Support contact (F7.4; on hosted 2026-12-19) | `payment_settings.support_phone`, `support_facebook_url` (named format checks) | `20251226090000`: `admin_set_support_contact(admin, phone, link)` (service only; `09XXXXXXXXX`; `https://www.facebook.com/`, `https://facebook.com/` or `https://m.me/` + printable ASCII, ≤ 200; blank clears) and `support_contact()` — the one function **anon** may run, returning just those two values for the code screen before sign-in. SQL `support_contact` (26), `permission_matrix` pins it |
| Audit fixes (2026-12-21; on hosted 2026-12-24, PR #93) | columns on `errand_cancel_cases` | `20260103093000` (was `20260103090000` until 2026-12-23; F9.1 has that version on hosted): `customer_match_riders` returns the errand's own item budget (never the rider's cash) in `available_float_centavos` and leaves out the caller's own rider account; `fastest_make_offers` / `rider_accept_offer` never offer or accept a customer's own order; `rider_advance_errand` refuses purchasing → in_transit on a rider-fronts-COD Pabili (the receipt moves it). `20260103100000`: `declared_cash_reduced_centavos`, `declared_cash_after_cancel_centavos`, `cash_restored_centavos`; `admin_resolve_cancel_case` caps "Rider paid back" at the assumed spent amount and gives the cash the cancel took off back (nothing bought / goods returned: all; paid back: that amount; kept goods: none) unless the rider re-declared since, never above the tier cap. SQL `audit_fixes_2026_12_21` |
| Audit fixes part 2 (2026-12-21; on hosted 2026-12-24, PR #94) | constraint on `job_pin_reports`; grants on `errand_settlements` | `20260103110000`: wrong-pin reports unique per pin **per rider** (`job_pin_reports_one_per_rider_pin`), so the next rider after a give-back can report; `rider_save_identity`, `rider_save_vehicle`, `rider_assert_kyc_complete` judge age and licence expiry on the Asia/Manila day, not UTC `current_date`; `errand_settlements` append-only (no UPDATE/DELETE, service_role included). SQL `audit_fixes_2026_12_21_part2` |
| Online top-ups, first through Xendit (F6.3, ADR-053; on hosted 2026-12-24, PR #98) | `payment_webhook_events`, `xendit_reconciliation_runs`, `xendit_reconciliation_items`, `xendit_settings` (renamed by `20260111090000`, below); columns on `rider_credit_topups`, `payment_settings` | `20260104090000` (methods and statuses, switches; `admin_review_topup` takes the verified amount), `20260104100000` (rider `rider_start_xendit_topup` / `rider_cancel_xendit_topup`; service-only `xendit_attach_payment_request`, `xendit_mark_start_failed`, webhook, `xendit_settle_topup`, fee and reconciliation RPCs; `admin_resolve_topup_review`, `admin_resolve_reconciliation_item`; `push_on_topup_review` fires on any change into approved/rejected), `20260104110000` (`xendit_reconcile_dispatch`, cron `xendit-sweep` every 10 min and `xendit-daily` 03:00 Manila). SQL `xendit_topups` |
| Fare change confirmation (F7.5; on hosted 2026-12-24, PR #102) | — (function change) | `20260105090000`: `admin_set_zone_fare` takes `p_expected_version_id` and `p_confirm_zone_name`, requires a 10–500 character reason and refuses an unchanged fare; the four-argument version is dropped. Fare calculation and quotes unchanged. SQL `fare_change_confirmation` |
| Account deletion (F1.15, ADR-054; on hosted 2026-12-25, PR #121; `delete-account` deployed) | column `profiles.deleted_at`; triggers `profiles_guard_deletion`, `rider_profiles_guard_deletion`, `refuse_deleted_profile` (on new errands, rider assignment, top-ups, places, push tokens) | `20260106090000`: `account_delete(p_user_id)` (service role; called by the `delete-account` Edge Function with the caller's verified id) refuses an admin, an open errand (either side), an open to-settle case or handoff review (either side), a top-up in `pending`/`review` (or a Xendit one ended in the last 25 h) or a non-zero credit balance, returning a code; otherwise anonymises in place (name "Deleted account", phone null, `customer_status` and rider `kyc_status` suspended, offline with no location), deletes places, push tokens, unsent pushes and sukis, voids issued vouchers. Errands, chat, ledger, KYC rows and rider claims stay (KYC 12 months from `deleted_at`). Guards: `deleted_at` set only by it and never cleared; a deleted account can't be reinstated. Tests `account_deletion.test.sql` |
| Order photo retention (F7.7; on hosted 2026-12-25, PR #122; `purge-photos` deployed and switched on) | `photo_purge_settings` (function address + secret, no API role) | `20260107090000`: `photo_purge_candidates(p_limit)` (service role) lists files in `errand-receipts`, `job-proofs`, `errand-item-photos`, `errand-chat` uploaded over 90 days ago that no held errand uses (held = not delivered/cancelled, ended under 90 days ago, or an open to-settle case / handoff review / chat report / wrong-pin report; every file in a held errand's folder stays); the `purge-photos` Edge Function removes them through the Storage API (answers cron at once, runs in `EdgeRuntime.waitUntil`); `photo_purge_dispatch()` + cron `photo-purge` (03:17 Manila). KYC not included |
| KYC retention (F1.16, ADR-055; on hosted 2026-12-25) | column `rider_profiles.kyc_purged_at`; event `kyc_purged` | `20260108090000`: `kyc_purge_due(rider)` (internal), `kyc_purge_candidates(p_limit)` and `kyc_purge_finish(rider)` (service role); `kyc_purge_dispatch()` + cron `kyc-purge` (03:47 Manila) → `purge-photos` `{"job":"kyc"}`. Removes the rider's `kyc-documents` folder, then their document, identity and vehicle rows; claims stay |
| Admin monitoring (F7.8, ADR-060; on hosted 2026-12-26) | — (reads only) | `20260109090000`: `admin_monitoring_snapshot()` (service role; cron jobs from `cron.job` / `cron.job_run_details` over 14 days, `push_outbox` counts, latest `payment_reconciliation_runs` (key `payments` since `20260111090000`), open findings, `payment_webhook_events` by outcome in 24 h, pg_net `_http_response` status / error only), `monitoring_clean_message(text)` (internal: first line, bearer tokens masked, 300 chars), `monitoring_purge_cron_history()` (internal) + pg_cron `cron-history-purge` 03:53 Manila keeps 14 days. One scan of ~85k history rows: ~200 ms on hosted. SQL `admin_monitoring` |
| Admin finance (F7.9, ADR-063; on hosted 2026-12-26) | `business_expenses` (no API role reads it; `service_role` select only) | `20260110090000`: `admin_add_expense`, `admin_void_expense` (row lock, void once), `admin_finance_months(p_admin_id, p_month, p_months)` (1–24 Manila months, oldest first), all `service_role` only; indexes `errand_settlements (created_at)` and `(customer_id, created_at)`, `rider_credit_ledger (created_at)`, `business_expenses (spent_on)` |
| Optional / deferred | `float_reservations` (reserve is denormalized on `errands.reserved_float_centavos` + `rider_presence.reserved_float_centavos`), `zone_fare_config` and `delivery_quotes` are built; the app uses `create_errand_v2`; the old `create_errand` is **service_role only** since `20251204180000` (ADR-031). Same migration: `zone_fare_config.service_fee_bands` (jsonb `[{over_centavos, fee_centavos}]`, ADR-029), `delivery_quotes.goods_centavos` + `service_fee_centavos`, `errands.service_fee_centavos`, `errand_settlements.service_fee_centavos`; helpers `pricing_meters()` (under 150 m prices as 0 m) and `service_fee_for_goods()` (internal) | — |
| PayMongo replaces Xendit (F6.3, ADR-066; on hosted 2026-12-28, PR #141) | renames: `xendit_reconciliation_runs`/`_items` → `payment_reconciliation_runs`/`_items` (+ `provider`), `xendit_settings` → `payment_reconcile_settings`; `rider_credit_topups` `provider_*` columns + `provider_charge_id`, `paid_via`, `provider_closed_at`; `payment_settings.online_topups_enabled` / `online_payment_expiry_minutes` | `20260111090000`: method `paymongo`; RPCs renamed `xendit_*` → `payment_*` and `rider_*_xendit_topup` → `rider_*_online_topup`; `payment_settle_topup` also takes the charge id, channel and fee and marks the session closed; `payment_pending_for_sweep` lists every checkout not closed at PayMongo; new `payment_topups_for_daily`; `account_delete` waits for open checkouts; cron `payment-sweep` / `payment-daily`. SQL `payment_topups` |
| Live updates through private Broadcast (ADR-067; on hosted 2026-12-28, PR #146) | policy `realtime_own_user_topic` on `realtime.messages` (a signed-in user joins only `user:<their id>` and sees only that topic's rows) | `20260112090000`: internal `realtime_notify_users` (one `realtime.send` per user, never raises); triggers `errands_realtime_notify` (customer, rider, and the rider an errand was taken from) and `errand_messages_realtime_notify` (sender and recipient); events `errand` / `message` carry `{errand_id}` only. `errands` and `errand_messages` stay in `supabase_realtime` until every installed app has moved. SQL `realtime_broadcast` |
| Customer follows their rider (F5.3; on hosted 2026-12-28, PR #148) | — (function only) | `20260113090000`: `customer_rider_position(p_errand_id)` (client, SECURITY DEFINER, read only) returns the assigned rider's `lng`, `lat`, `age_seconds` from `rider_presence.last_location`, one row only for the errand's customer, with a rider assigned, while Pabili `confirmed`/`purchasing`/`in_transit` or Padeliver `picking_up`/`in_transit` (mirrored as `RIDER_TRACKING_STATUSES` in `@norte/shared`), for a fix from the last 10 minutes and, in the first step (`confirmed` / `picking_up`), taken after `status_changed_at` (no pre-job position). Otherwise no row: no rider id, and "not yours" looks like "no fix". The app polls it every 15 s on the errand screen. SQL `customer_rider_position` |
| Problem reports after delivery (F7.4; on hosted 2026-12-28, PR #149) | `errand_problem_reports` (one per errand; customer reads own via RLS; no client writes), private bucket `errand-problem-photos` (own folder, 10 MB, images) | `20260114090000`: `customer_report_problem(p_errand_id, p_kind, p_note, p_claimed_centavos, p_photo_paths)` (client, delivered errand, within 48 h of settlement, up to 3 own photos, idempotent retry), `problem_photo_uploads_pending()` (internal helper for the upload cap), `admin_resolve_problem_report(p_admin_id, …)` (service role; outcome, refund amount only for `rider_refunded`, rider fault, reason; pushes `problem_resolved`); `push_outbox_kind_check` gains `problem_resolved`; `photo_purge_candidates` holds an errand with an open report and keeps report photos. The errand stays `delivered`; no money moves. |
| Account deletion refuses a customer on hold (F1.15 / F1.11; on hosted 2026-12-28, PR #164) | — (function only) | `20260119090000`: `account_delete` redefined, same signature and grants (service role only) — returns 'customer_on_hold' when `profiles.customer_status = 'suspended'` (after 'already_deleted', so a retry still answers that); a rider's KYC suspension does not block. SQL `account_delete_suspended` |
| Suspension cancels orders waiting for a rider (F1.11; on hosted 2026-12-28, PR #162) | — (trigger + function) | `20260118090000`: `admin_set_customer_status` redefined (same signature, service role only) — suspending cancels the customer's `awaiting_rider` / `awaiting_confirm` errands through `admin_cancel_errand`; trigger `errands_guard_suspended_customer` refuses picking or confirming a rider on a suspended customer's errand. SQL `customer_suspend_waiting_orders` |
| Account deletion releases reward budget (F9.1 / F1.15; on hosted 2026-12-28, PRs #156/#157) | — (function only) | `20260117090000`: `account_delete` redefined, same signature and grants (service role only): voiding a deleted customer's unused vouchers now gives their face value back to `reward_budget_months.committed_centavos`, months locked in order like `expire_customer_vouchers`; one-off reconcile of committed = open face value (hosted had no drift on 2026-12-28). SQL `account_delete_reward_budget` |
| Store ranking (F2.7; on hosted 2026-12-28, PR #153) | `customer_recent_stores()` redefined, same signature: the caller's usual stores, most delivered errands first, then latest, 5 at most (invoker, RLS). New `popular_stores(p_zone_slug)` (definer, authenticated): a zone's listed stores ranked by delivered errands in the last 30 days from at least 2 different customers, 20 at most; returns only `store_id` and `rank`. Partial index `errands_store_delivered_idx (created_at) include (store_id, customer_id) where store_id is not null and status = 'delivered'`. | `20260116090000_store_ranking.sql` |
| Store directory (F2.7; on hosted 2026-12-28, PR #151) | `stores` (zone, name, category food/grocery/pharmacy/palengke/other, `geography` pin, note, hours, status listed/pending/hidden, source ops/customer/google, `merged_into`); RLS: listed for everyone signed in, pending only for the customer who added it; clients read every column but `created_by` / `reviewed_by` / `reviewed_at`; no client writes. `errands.store_id` (nullable). RPCs: `customer_add_store` (pending, inside an enabled zone, 5 a day, retry returns the same row, refuses suspended customers), `customer_recent_stores()` (invoker; stores of delivered errands, 5), `customer_set_errand_store` (own Pabili, draft/awaiting_rider with no rider, visible store, same zone, pin within 150 m), `admin_save_store`, `admin_review_store` (list / hide / merge: errands move to the listed target in the same zone). Trigger `profiles_hide_deleted_customer_stores`: account deletion hides pending stores and clears their note. No GIST index on `stores.location` yet (dozens of rows; add it with server-side "near me" search). | `20260115090000_stores.sql` |

Every table added above needs its group, RLS policies and access-path indexes in the same migration.

## Location data strategy

GPS is the highest-volume write path. **Do not** persist every ping forever in Phase 1.

| Mode | Behavior |
|------|----------|
| **MVP** | Update `rider_presence.last_location` only; throttle client to **15–30s** on active trip, **60s** when online idle |
| **Customer map** | Subscribe to **one** Realtime channel per active errand (rider presence row), not global fleet |
| **Later** | Optional `rider_location_samples` with **partition by day** and **7–30 day retention** for disputes |

Matching (F5.2) reads **current** presence + PostGIS `ST_DWithin`, not full history.

## RLS performance

1. Enable RLS on every application table.
2. Prefer `auth.uid()` wrapped as `(select auth.uid())` in policies (Supabase planner cache).
3. Keep policies **simple** — one policy per command/role where possible; avoid deep subqueries per row.
4. **Heavy admin reads** (KYC queue, exports): server routes in web-admin with service role + application checks — not wide-open service key in browser.
5. **Security definer** RPCs for multi-step accept/confirm; grant `EXECUTE` to `authenticated`, validate caller inside function.
6. **Privileges are part of the policy** (ADR-016): clients hold `SELECT` only on every rider/errand table; the one client `UPDATE` is `profiles (display_name, locale)`. Since `20251202090000` default privileges give `anon`/`authenticated` nothing on new tables and functions: **every migration must `grant` explicitly**, and must revoke from `public, anon, authenticated` for internals — revoking `PUBLIC` alone does not remove Supabase's direct grants. The one function `anon` may run is `support_contact()` (F7.4, `20251226090000`: the support phone and Facebook link, read on the code screen before sign-in); `permission_matrix.test.sql` pins it as the only one.

Test RLS with integration tests (`docs/TESTING.md`).

## Transactions & locking

| Operation | Pattern |
|-----------|---------|
| Rider accept / confirm | Single transaction: lock errand row → verify status → reserve float → update presence → insert event |
| Complete / cancel | Release float in **same** transaction as terminal status |
| Double accept | Prevented by conditional `UPDATE` row count = 0 → return conflict to client |

Keep transactions **short** — no external HTTP inside DB transactions (call PayMongo after commit, reconcile via webhook). Queueing a request with `pg_net` is allowed: it is sent only after commit (push, F5.6); its failure must never block the change (the push trigger catches it and the cron retries). Push tables keep `last_seen_at` / `finished_at` instead of `updated_at`.

## Connection pooling

- Clients use **Supabase pooler** (Supavisor) in **transaction** mode for Edge Functions and serverless web-admin routes.
- Mobile uses direct **session** mode only if required for prepared statements; otherwise pooler + anon key.
- Cap concurrent Edge Function DB connections; batch reads where possible.

## Migration policy

1. **One logical change per migration file** — easier rollback narrative.
2. Name: `YYYYMMDDHHMMSS_short_description.sql`.
3. **New tables:** `created_at`, `updated_at` (trigger optional); avoid nullable `updated_at` without trigger.
4. **Indexes on large tables:** use `CREATE INDEX CONCURRENTLY` in production runbooks (document in PR).
5. **Breaking changes:** ADR or note in `docs/DECISIONS.md` + update `@norte/shared` + tests same PR.
6. **Seed data:** Bogo zone polygon in a seed migration or `supabase/seed.sql`, not hardcoded only in UI.

PR checklist for DB changes:

- [ ] Matches this doc’s table group and naming
- [ ] RLS policies included
- [ ] Indexes for listed access paths (or explicit “not needed yet” in PR)
- [ ] No secrets in SQL
- [ ] `EXPLAIN (ANALYZE, BUFFERS)` noted in PR for new hot-path queries

## Data lifecycle & growth

| Dataset | Pilot | Scale trigger | Action |
|---------|-------|---------------|--------|
| `errands` (terminal) | Keep in primary | &gt; ~500k rows or slow history APIs | Partial indexes still; optional **archive** table or monthly partition on `created_at` |
| `errand_status_events` | Keep all | Admin/history slow | Partition by month; move &gt;12mo to archive |
| `errand_messages` | Keep all | Storage size | Archive with errand |
| Location samples (if added) | — | Always high volume | Daily partitions + TTL job |
| KYC / receipts in Storage | Lifecycle rules | Bucket growth | KYC re-encoded server-side (EXIF/GPS stripped); admin retention policy per `COMPLIANCE.md` |

**Analytics:** Pilot uses SQL in admin. At district scale, replicate to read replica or export to warehouse — **do not** run heavy BI on primary without limits (`docs/SCALABILITY.md`).

## Anti-patterns (reject in review)

- Storing images or PDFs in `bytea` on hot tables
- Client-side-only float or status updates without RPC
- `JSONB` payload as the only place for `status` or money fields
- Missing `zone_id` on new operational tables
- N+1 Realtime subscriptions per screen
- Unbounded `SELECT *` on `errand_messages` without pagination
- Global sequences for public IDs (use UUID; optional short `public_code` with unique index)

## Related docs

| Doc | Topic |
|-----|--------|
| `docs/PAYMENTS.md` | Float, settlement, ledger semantics |
| `docs/ARCHITECTURE.md` | Stack overview |
| `docs/SCALABILITY.md` | Traffic tiers, Realtime, break-glass scale |
| `docs/MODULES.md` | Adding verticals / new tables |
| `supabase/README.md` | CLI workflow |