# Load test

Simulates Norte's own app traffic from many signed-in users at once, on the same schedules as the app
(`apps/mobile`): rider location every 15 s, rider job check every 30 s, customer nearby riders every 30 s,
customer order list every 60 s, and 1% of active customers a minute placing an order that is matched and then
cancelled. Nothing is accepted, so no rider money moves. Users are tagged: phones `6399977xxxxx`, names "Load Test …".

| File | Does |
|------|------|
| `seed.sql.mjs` | SQL that creates the users and makes riders ready (approved KYC with placeholder document rows, ₱1,000 credit, ₱1,500 declared cash, online in Bogo) through the same RPCs the app and admin call |
| `run.mjs` | `signin` caches tokens (password grant, ~30 a minute per IP); `run "100:4,300:4,1000:6"` runs stages of users:minutes (15% riders) and prints p50/p95/p99 and errors per call |
| `realtime.mjs` | Opens one live-updates channel per customer and counts joins, refusals and events that arrive. Default `LT_MODE=broadcast`: the private `user:<uid>` Broadcast the app uses (ADR-067, `live-updates.ts`); `LT_MODE=postgres_changes`: the old order-updates channel, for comparison |
| `db-stats.sql` | Database-side time per hot call from `pg_stat_statements`; run before and after and compare |

```bash
S=<scratch dir>; openssl rand -hex 16 > $S/password
LT_COMMIT=1 LT_PASSWORD=$(cat $S/password) node scripts/loadtest/seed.sql.mjs 150 850 | npx supabase db query --linked
export LT_URL=https://<ref>.supabase.co LT_ANON=<publishable key> LT_DIR=$S
LT_PASSWORD=$(cat $S/password) node scripts/loadtest/run.mjs signin 150 850   # ~35 min; tokens last 1 h
node scripts/loadtest/run.mjs run "100:4,300:4,1000:6"
node scripts/loadtest/realtime.mjs 150 120   # Free: stay under 200 connections for the whole organisation
```

**Clean up afterwards** (the users only exist for the test; a customer-only run leaves nothing else behind):

```bash
npx supabase db query --linked "delete from auth.users where phone like '6399977%'"
npx supabase db query --linked "delete from realtime.messages where payload ? 'lt_sent_ms'"
rm $S/tokens.json $S/password
```

A run with riders or orders (`run.mjs run`) also writes errands, quotes, KYC rows and credit ledger entries for the
test users; the delete above does not cover those, so try the cleanup rolled back first.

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

## Results — 2026-12-29, live updates on Broadcast (ADR-067), NorteExpress (Supabase Free, Tokyo)

Capped at 150 connections so Free's 200 (counted for the whole organisation) wasn't crossed again; the
2026-12-28 run at 300 had put the organisation over quota. 150 customers only (no riders, no orders), same home PC,
nothing else running. Each mode was run on its own, one after the other, with the same 150 users.

| Channel | Joined | Refused | Join p50 / p95 | Held | Test event arrived |
|---------|--------|---------|----------------|------|--------------------|
| **Broadcast `user:<uid>`** (the app now) | **150 / 150** | 0 | 2.4 s / 3.9 s | 150 for 150 s, none dropped | **150 / 150** |
| postgres_changes (before ADR-067) | 85 / 150 | 65, "Too many database timeouts" (from the 64th) | 4.3 s / 7.2 s | 150 sockets for 30 s | not sent |

- **Broadcast fixed the bottleneck at this size.** The old channel already fails at 150; the new one takes all
  150 and delivers to each of them. The event was written to `realtime.messages` from SQL, the way the database's
  triggers write (`realtime_notify_users`).
- Join time is mostly the round trip to Tokyo plus 20 joins a second from one PC; time from send to arrival isn't
  reported because this PC's clock and the database's differ by a few hundred ms.
- **Not shown:** anything past 200 connections (needs Pro), Broadcast while orders and riders are busy, or load
  from more than one connection. Those are still the next test.
