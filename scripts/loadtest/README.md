# Load test

Simulates Norte's own app traffic from many signed-in users at once, on the same schedules as the app
(`apps/mobile`): rider location every 15 s, rider job check every 30 s, customer nearby riders every 30 s,
customer order list every 60 s, and 1% of active customers a minute placing an order that is matched and then
cancelled. Nothing is accepted, so no rider money moves. Users are tagged: phones `6399977xxxxx`, names "Load Test …".

| File | Does |
|------|------|
| `seed.sql.mjs` | SQL that creates the users and makes riders ready (approved KYC with placeholder document rows, ₱1,000 credit, ₱1,500 declared cash, online in Bogo) through the same RPCs the app and admin call |
| `run.mjs` | `signin` caches tokens (password grant, ~30 a minute per IP); `run "100:4,300:4,1000:6"` runs stages of users:minutes (15% riders) and prints p50/p95/p99 and errors per call |
| `realtime.mjs` | Opens one order-updates channel (postgres_changes on `errands`, as `use-live-errands.ts`) per customer and counts joins and refusals |
| `db-stats.sql` | Database-side time per hot call from `pg_stat_statements`; run before and after and compare |

```bash
S=<scratch dir>; openssl rand -hex 16 > $S/password
LT_COMMIT=1 LT_PASSWORD=$(cat $S/password) node scripts/loadtest/seed.sql.mjs 150 850 | npx supabase db query --linked
export LT_URL=https://<ref>.supabase.co LT_ANON=<publishable key> LT_DIR=$S
LT_PASSWORD=$(cat $S/password) node scripts/loadtest/run.mjs signin 150 850   # ~35 min; tokens last 1 h
node scripts/loadtest/run.mjs run "100:4,300:4,1000:6"
node scripts/loadtest/realtime.mjs 300 120
```

Riders go offline on their own once their location is stale (a few minutes), so set them online again (or seed)
right before a run. Tokens expire an hour after sign-in; the run stops if a stage would outlast them.

## Results — 2026-12-28, NorteExpress (Supabase Free, Tokyo), load from one PC in the Philippines

About 105 ms of every time below is the round trip from the test PC to Tokyo; `db mean` is time inside Postgres.

**1. HTTP calls only, 1,000 users active at once (150 riders, 850 customers): fine.** 68 requests a second,
p95 140 ms and p99 ~210 ms on every call, no errors. Riders were offline in this run (a test mistake: their
location went stale before the run), so location writes were refused and nearby riders returned nothing; run 2
covers those.

| Users | Requests/s | p95 (all calls) | Errors |
|-------|-----------|-----------------|--------|
| 100 | 6.8 | 130–330 ms (quote 330) | 0 |
| 300 | 20.8 | 210–975 ms (quote 5.7 s, create order 1.6 s); p99 4–7 s on every call at once, a stall | 0 |
| 1,000 | 67.8 | 140–290 ms (quote 290) | 0 |

**2. Riders online and 300 customers opening order updates at the same time: broke.**
- Order updates (Realtime postgres_changes): only **93 of 300** joined. The rest were refused with
  "Too many database timeouts" (195) and one "Too many connected users". Joins that worked took p50 4.2 s, p95 8.4 s.
- While that happened, HTTP calls from the test PC failed to connect (`UND_ERR_CONNECT_TIMEOUT`): 3,288 of 9,473
  requests failed, and p95 went past 2 minutes on most calls.
- Inside Postgres everything stayed quick: location update 24 ms, nearby riders 33 ms, rider offers 11 ms, order
  list 1.5 ms, create order 23 ms, match 49 ms (means). So the database wasn't the limit; the connection layer was.
  Whether Supabase's gateway or this one home connection gave out can't be told apart from one PC.

## What it means

- The database and the RPCs handle 1,000 active users comfortably on Free compute. Indexes and RPCs are not the problem.
- **Live updates are the bottleneck.** postgres_changes checks each subscriber against RLS in the database, and
  the Free plan allows 200 Realtime connections. Before the pilot: Pro (10,000 connections), and move order
  updates to Realtime Broadcast from the database (a trigger sends to a private per-user channel), which
  Supabase recommends at scale; subscribe only while an order is open.
- Next test: from a cloud machine (not one home connection), on the Pro production project, with Broadcast.
