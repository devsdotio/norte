# Scalability & capacity

How Norte grows from **Bogo pilot** to **4th District** (and beyond) without rewriting the core loop. This doc complements `docs/ARCHITECTURE.md` (stack) and `docs/DATABASE.md` (data layer).

**Principle:** Scale **behavior** first (throttling, indexes, stateless workers), then **vertical** Supabase/Postgres, then **horizontal** add-ons (cache, replicas, dedicated matchers).

## Traffic tiers

Use these as planning brackets — not hard SLAs until instrumentation exists.

| Tier | Rough signal | Infra posture | Product scope |
|------|----------------|---------------|---------------|
| **0 — Pilot** | &lt;500 completed trips/mo, &lt;50 concurrent online riders | Default Supabase; single region; no cache | Bogo only (`docs/PILOT.md`) |
| **1 — City** | 5k trips/mo, hundreds of peak concurrent clients | Pooler required; index review; Sentry + DB metrics | Bogo stable + maybe 1–2 zones |
| **2 — District** | 50k+ trips/mo, thousands of Realtime topics | Read replica for admin/reporting; strict location throttle; consider geo cache | Multi-municipality `service_zones` |
| **3 — Break-glass** | Realtime or match p95 SLO breached | Redis (or similar) for rider geo; optional dedicated match service; partition archival | Phase 2 verticals only after compliance |

**Upgrade trigger:** Move up a tier when **any** of: match RPC p95 &gt; 500ms, DB CPU sustained &gt; 70%, Realtime connection limit warnings, or connection pool saturation — for **7 days**.

## Horizontal vs vertical

| Layer | Scales how | Norte approach |
|-------|------------|---------------|
| **Mobile / web clients** | Horizontally (users bring devices) | Stateless; config from API + `PHASE1_BOGO` defaults |
| **Edge Functions** | Horizontal (stateless instances) | One function per use case; no in-memory fleet state |
| **Next.js admin** | Horizontal (serverless/Node replicas) | Server routes + pooler; no session DB in app server |
| **Postgres (Supabase)** | Vertical first (CPU/RAM/disk) | Indexes, short transactions, partial indexes, archival |
| **Postgres reads** | Horizontal via **replicas** | Admin analytics / exports off primary |
| **Realtime** | Connection & message limits | Minimize channels; throttle writes |
| **Storage** | Horizontal (object store) | CDN not required pilot; lifecycle rules on buckets |

There is **no** custom Kubernetes requirement for Phase 1–2 if the above rules are followed.

## Hot paths & budgets

| Path | Target (Tier 0–1) | Techniques |
|------|-------------------|------------|
| **Nearby riders (F5.2)** | p95 &lt; 300ms | PostGIS `ST_DWithin`, partial index `online`, limit 20 results, `statement_timeout` on RPC |
| **Accept / confirm errand** | p95 &lt; 200ms | Single transaction; conditional `UPDATE`; no external I/O in txn |
| **List my errands** | p95 &lt; 150ms | Index `(customer_id, created_at DESC)`; paginate 20 |
| **Open a chat / Messages (F5.5)** | p95 &lt; 150ms | 30 messages a page by id on `(errand_id, id)`; `errand_threads` returns the list, last message and unread count in one call over the latest 100 errands; 20 messages a minute per sender |
| **Rider location on map** | Smooth UX, low DB load | Throttle updates; presence row only (see `DATABASE.md`) |
| **Customer follows their rider (F5.3)** | p95 &lt; 50 ms; ≤ 4 calls a minute per customer with an errand under way | `customer_rider_position`: an `errands` primary-key lookup and a `rider_presence` primary-key join, no new index. Polled every 15 s (the rider's send pace) only while the customer's errand screen is focused, the app is in the foreground and the rider is on the way; never Realtime for positions. The pin moves in place on both maps (no map reload, no extra Google map load) |
| **PayMongo webhook** | Idempotent, fast 200 | Unique idempotency key; async status reconcile |
| **Fastest-rider offer (F2.8)** | Offers out p95 < 1 s | One RPC picks ≤ 5 riders from the nearby query and inserts `job_offers`; pushes sent after commit (queue / Edge Function), never inside the transaction; first accept wins under a row lock |
| **Voucher on quote / order / delivery (F9.1)** | Adds < 10 ms to quote, create and settle | Triggers read the customer's usable vouchers by `(customer_id, status)`; the counted check counts the pair and the rider for today by rider index; the budget month row is the one lock every issue takes (one row per month, short hold) |
| **Popular stores (F2.7)** | < 20 ms per Home open at Tier 0–1 | `popular_stores(zone)` groups the zone's delivered errands of the last 30 days: index-only range scan on `errands_store_delivered_idx (created_at) include (store_id, customer_id)`. Same answer for everyone, so the app keeps it on the phone and shows the saved copy first. At Tier 2+ read a summary table (`store_id, zone_id, rank`) refreshed by `pg_cron` instead |
| **Credit check (F6.3)** | Adds < 20 ms to accept and to the rider list | Sum over each candidate rider's whole ledger (index-only scan on `(rider_id, created_at) include (amount)`); it grows with every job, so add a per-rider balance snapshot when it shows in `EXPLAIN` (Tier 2+) |

## Realtime strategy

Supabase Realtime is convenient but **not** infinite scale.

0. **One private Broadcast channel per signed-in user (ADR-067, `live-updates.ts`):** the database sends `errand` / `message` events with ids only to `user:<uid>` (triggers on `errands` and `errand_messages`, `20260112090000`); every screen shares that one channel, and a user is checked once, when they join. This replaced `postgres_changes`, which checks every subscriber against RLS on every change: in the 2026-12-28 load test (`scripts/loadtest/README.md`) only 93 of 300 customers could join it under load ("Too many database timeouts"). Re-tested 2026-12-29 at 150 connections (Free's 200 is per organisation): Broadcast joined 150 of 150 and delivered a test event to each; postgres_changes joined 85 of 150. Past 200 still needs Pro to test. The Free plan also caps Realtime at 200 connections, Pro at 10,000.
1. **Subscribe narrowly** (F5.6, `useLiveErrands`) — customer: one channel only while their errand screen or the Activity tab is on screen, or Home with an errand in progress (`useOpenErrands`); online rider: **one** channel on their own errands (`rider_id`) while Norte is open, which is the pick alert until push ships and stays cheap after (one per online rider). Every event just triggers a normal select.
   **Chat** (F5.5, `useLiveMessages`): `errand_messages` is on Realtime too. One channel for the thread on screen, and one for the unread count (`recipient_id`) only while the person has an open chat, so an idle customer or rider holds none.
2. **Do not** broadcast all rider locations to all customers.
3. **Throttle** location patches server-side if clients misbehave (rate limit RPC).
4. **Fallback:** polling presence every 10s on weak networks (`F5.4`) instead of permanent Realtime.
5. **Push for alerts with the app closed (ADR-032):** Expo push reaches a rider whose app is closed or in the background; Realtime covers only an open app.
6. **Keep `errands` updates meaningful:** each update now wakes the customer's and rider's screens. `quote_rider_fees` stamps `rider_fees_quoted_at` on the errand (at most every 3 s) — low volume today; move that stamp off `errands` if it shows up in Realtime usage.

**Tier 2+:** If connection count approaches plan limits, prefer **polling + REST** for non-critical screens and reserve Realtime for in-trip tracking only.

## Caching

| Data | Cache where | TTL | Invalidate |
|------|-------------|-----|------------|
| `service_zones` / fare config | Edge Function memory or CDN | 5–15 min | On admin zone update |
| Map tiles | Phones: Google Maps SDK / Apple Maps native cache (no-cost loads, ADR-035 amended); fallback and web: OpenFreeMap CDN + the device cache | Per tile headers | — |
| Static reference (tier caps default) | App bundle via `@norte/shared` | App release | New release |
| Nearby riders | **Do not** cache long in pilot | — | Stale float is a payment risk |
| Session / JWT | Client secure storage | Supabase session | Logout |

**Tier 3:** Short-TTL **geo cache** (Redis) for rider positions **read-only** for discovery — must still reconcile float from Postgres on accept.

## Rate limiting & abuse

Implement progressively:

| Endpoint / action | Pilot limit |
|-------------------|-------------|
| Create errand | **Built, through the quote:** every order needs a fresh quote (`create_errand_v2` locks and uses it), so the quote limit below caps a customer at ~30 orders an hour. No separate order cap: add a daily one (e.g. 30 / 24 h) only if fake orders show up, since it also blocks real customers (decided 2026-12-29) |
| Delivery quote (`quote_delivery`) | **Built:** 30 / hour / customer (`assert_quote_rate`, `20251204100000`; an advisory lock per customer so parallel calls can't slip past; rider quotes from matching don't count; "Too many fee checks in the last hour. Try again later."). The order screen asks again 0.4 s after the pin, store or budget changes, so watch for that message in the phone run (`PILOT_CHECKLIST.md` C3). Cheap today: PostGIS only. With Google Routes (ADR-030): cache by rounded pins, fall back to the estimate on errors, Cloud budget alert at $1; 10,000 free calls/month |
| Fastest-rider request | One open offer round per errand; at most 2 rounds (widen once) |
| Top-up request | e.g. 5 pending / rider; screenshot size capped |
| Push sends | Batched via the Expo push API (≤ 100 per request); expired tokens deleted on `DeviceNotRegistered` |
| OTP / sign-in | Supabase Auth defaults + provider limits |
| Location update RPC | **Built:** the app sends at most every 15 s (`LOCATION_PUSH_RULES`, `@norte/shared`) and `rider_update_location` stores at most one position every 5 s per rider; a call sooner is answered without a write or a lock (`20251220090000`) |
| Admin export | Auth + audit log |

Use Edge Function or Supabase **database** rate counters for critical paths; avoid trusting client only.

## Multi-zone scale

- **One codebase**, **many `service_zones` rows** (ADR-005).
- Every errand carries `zone_id` — queries and indexes are zone-scoped where ops dashboards need it.
- Enable new municipalities via **config + compliance** (`COMPLIANCE.md`), not new deployments.
- LGU-specific SOS numbers and fare caps as zone metadata columns.

## Observability (required before Tier 1)

| Signal | Tool |
|--------|------|
| App errors | Sentry (mobile + web) |
| Edge Function failures | Supabase logs + Sentry |
| DB slow queries | Supabase query performance / `pg_stat_statements` |
| Pool wait time | Supabase dashboard |
| Business SLO | `errand_id`-tagged logs on confirm → delivered duration |

Define alerts on error rate and match latency before expanding zones.

## Break-glass options (Tier 3)

Only after evidence from metrics — not speculative rewrite.

1. **Redis (or Upstash)** — ephemeral rider locations for map/discovery; Postgres remains source of truth for accept.
2. **Read replica** — admin KYC queue, earnings reports, CSV export.
3. **Dedicated match worker** — if PostGIS on primary is CPU-bound; still one assignment transaction in Postgres.
4. **Partition / archive** — `errand_status_events`, old `errands` per `DATABASE.md`.
5. **Queue** — `pgmq` or external queue for webhook retries and notification fan-out if Edge timeouts increase.

Each break-glass item needs an **ADR** in `docs/DECISIONS.md`.

## Outages and backups

What to do when Supabase (database, login, live updates, storage) is down or misbehaving. The app's status notice
and minimum version come from **Vercel Global Config**, not Supabase, so they still work during an outage
(ADR-068, `docs/superpowers/specs/2026-12-29-app-status-design.md`).

**Signs.** The admin **Monitoring** page fails or shows errors; riders or customers report "can't connect";
https://status.supabase.com shows an incident for the region (Tokyo). Check the status page before changing anything.

**Turn the notice on.** Vercel dashboard → team `norte-d6ad` → Storage → the `norte-app-status` Global Config store (linked to `norte-admin` as `EDGE_CONFIG`) → Items → edit
`appStatus` (keep `minAppVersion` as it is). Phones see it within about a minute, the next time Norte is opened or
brought back to the front. Ready-made value:

```json
{
  "minAppVersion": "0.0.1",
  "notice": {
    "level": "outage",
    "message": "Norte is having problems right now. We're working on it. Orders already under way continue.",
    "riderMessage": "Norte is having problems. Hand over the goods and collect cash as usual; settle in the app once it's back."
  }
}
```

Use `"level": "info"` (blue) for planned maintenance or a heads-up. Messages are cut at 280 characters.
**Turn it off** by setting `"notice": null` once the Monitoring page is healthy again.

**Orders under way.** Riders finish the hand-over in person: goods for cash as usual. They settle in the app
(`rider_settle_errand`, or `rider_settle_without_code` when the code can't be read) once the server is back; nothing
is lost by settling late. New orders can't be placed until it's back. Top-ups wait too: PayMongo's webhook retries,
and the daily `paymongo-reconcile` picks up anything missed.

**Raising `minAppVersion`.** Only when a database change breaks older builds. Bump `version` in
`apps/mobile/app.config.ts` (the runtime version follows it, so this needs a new store build), make the build, wait
until it is live on the Play Store, then raise `minAppVersion` to that version. Phones below it see "Update Norte to
keep using it" with a Play Store button. A value that isn't `x.y.z` is ignored, but a **valid-looking typo is not**: `1.0.0` for `0.1.0`, or `0.0.10` for `0.0.1`, sends every phone to the update screen with no build that satisfies it. Before saving, compare the new value with the version live on the Play Store; after saving, open `https://norte-admin-weld.vercel.app/api/app-status` and check it. A wrong minimum is undone the same way: set it back and phones resume where they were within about a minute of reopening Norte.

**If the status check itself fails** (Vercel down, item missing, bad JSON), the app shows nothing and carries on.

**Backups.** Supabase Pro takes a daily backup, kept 7 days; restoring to an exact moment (point-in-time recovery) is
a paid add-on. Free has no downloadable backups, so move to Pro before real money moves. A restore is done by
Rendyll from the Supabase dashboard → Database → Backups, and **loses everything written since that backup**
(orders, settlements, top-ups): before restoring, export the admin Finance CSV and note the latest orders so ops can
re-enter or reconcile them. Check Supabase's current backup terms before relying on these numbers.

## What we are not building early

- Multi-region active-active Postgres
- Custom sharding by customer
- Event-sourced everything
- Microservices per vertical (Pabili service, Padeliver service) — use **modules + Edge Functions** instead

## Checklist: “ready for more users”

Before marketing push or new municipality:

- [ ] `docs/DATABASE.md` indexes exist for hot paths
- [ ] RLS integration tests for customer / rider / admin paths
- [x] Location throttle shipped in mobile (15 s, `LOCATION_PUSH_RULES`)
- [ ] Pooler used from Edge and server routes
- [ ] Sentry + slow-query monitoring on
- [x] Rate limits on errand create and location RPC (quote 30 / hour → orders; location 5 s on the server; checked 2026-12-29)
- [x] Runbook for outages, payment and float incidents ("Outages and backups" above, 2026-12-29; on-call person still `OPEN_QUESTIONS.md`)

## Related docs

- `docs/DATABASE.md` — schema, indexes, lifecycle
- `docs/ARCHITECTURE.md` — stack summary
- `docs/MODULES.md` — adding capacity-sensitive features
- `docs/PAYMENTS.md` — float correctness under load