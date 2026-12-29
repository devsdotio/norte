// Live-update connections: how many customers can hold the app's live-updates channel at once, and whether an event
// sent to each of them arrives. Opens one WebSocket per signed-in load-test customer, 20 a second (under the Free
// plan's 100 joins a second), holds them with heartbeats, and counts joins that succeed and the first refusals.
//
// LT_MODE picks the channel:
//   broadcast (default)  what the app does since ADR-067 (live-updates.ts): private Broadcast on `user:<uid>`,
//                        authorised once at join by the realtime_own_user_topic policy (20260112090000)
//   postgres_changes     the old order-updates channel (use-live-errands.ts before ADR-067), for comparison
//
// While the sockets are held, send one event to every load-test customer from SQL to see it arrive (broadcast mode;
// the lt_sent_ms key tags the test rows so they can be deleted afterwards):
//   npx supabase db query --linked "insert into realtime.messages (id, payload, event, topic, private, extension)
//     select gen_random_uuid(), jsonb_build_object('lt_sent_ms', (extract(epoch from clock_timestamp()) * 1000)::bigint),
//            'errand', 'user:' || u.id, true, 'broadcast'
//     from auth.users u where u.phone like '6399977%'"
//
// Stay under the plan's connection limit (Free: 200 at once, counted for the whole organisation).
//   LT_URL=… LT_ANON=… LT_DIR=<dir with tokens.json> node scripts/loadtest/realtime.mjs <max sockets> [hold seconds]
import { readFileSync } from "node:fs";

const { LT_URL: URL_, LT_ANON: ANON, LT_DIR: DIR = ".", LT_MODE: MODE = "broadcast" } = process.env;
if (MODE !== "broadcast" && MODE !== "postgres_changes") throw new Error(`LT_MODE must be broadcast or postgres_changes`);
const [max = 150, holdSeconds = 60] = process.argv.slice(2).map(Number);
const users = Object.values(JSON.parse(readFileSync(`${DIR}/tokens.json`, "utf8"))).filter((u) => !u.rider).slice(0, max);
const ws = URL_.replace(/^http/, "ws") + `/realtime/v1/websocket?apikey=${encodeURIComponent(ANON)}&vsn=1.0.0`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let ok = 0, refused = 0, closed = 0, firstRefusal = null;
const reasons = {};
const sockets = [];
const joinMs = [];
const gotEvent = new Set();

function joinMessage(u, i) {
  if (MODE === "broadcast") {
    return {
      topic: `realtime:user:${u.id}`, event: "phx_join", ref: "1", join_ref: "1",
      payload: { config: { broadcast: { self: false, ack: false }, presence: { key: "" }, postgres_changes: [], private: true }, access_token: u.t },
    };
  }
  return {
    topic: `realtime:loadtest-${i}`, event: "phx_join", ref: "1", join_ref: "1",
    payload: { config: { broadcast: { self: false }, presence: { key: "" }, postgres_changes: [{ event: "*", schema: "public", table: "errands", filter: `customer_id=eq.${u.id}` }] }, access_token: u.t },
  };
}

function open(u, i) {
  return new Promise((resolve) => {
    const s = new WebSocket(ws);
    const t0 = performance.now();
    let done = false;
    const finish = (good, reason) => {
      if (done) return;
      done = true;
      if (good) { ok++; joinMs.push(performance.now() - t0); }
      else { refused++; reasons[reason] = (reasons[reason] ?? 0) + 1; firstRefusal ??= { at: i + 1, reason }; }
      resolve();
    };
    s.onopen = () => s.send(JSON.stringify(joinMessage(u, i)));
    s.onmessage = (m) => {
      const msg = JSON.parse(m.data);
      if (msg.event === "phx_reply" && msg.ref === "1") {
        if (msg.payload?.status !== "ok") finish(false, JSON.stringify(msg.payload?.response ?? msg.payload).slice(0, 120));
        else if (MODE === "broadcast") finish(true);
      } else if (MODE === "postgres_changes" && msg.event === "system" && msg.payload?.extension === "postgres_changes") {
        finish(msg.payload.status === "ok", msg.payload.message?.slice(0, 120) ?? "system error");
      } else if (msg.event === "broadcast") {
        gotEvent.add(i);
      } else if (msg.event === "phx_error" || msg.event === "phx_close") finish(false, msg.event);
    };
    s.onerror = () => finish(false, "socket error");
    s.onclose = (e) => { closed++; finish(false, `closed ${e.code} ${e.reason}`.trim()); };
    setTimeout(() => finish(false, "no answer in 15 s"), 15_000);
    sockets.push(s);
  });
}

const pct = (a, p) => Math.round(a[Math.min(a.length - 1, Math.floor(a.length * p))]);

console.log(`mode ${MODE}: opening ${users.length} sockets`);
const pending = [];
for (const [i, u] of users.entries()) {
  pending.push(open(u, i));
  if (i % 20 === 19) await sleep(1000);
}
await Promise.all(pending);
console.log(`joined ${ok} of ${users.length}; refused ${refused}; first refusal ${JSON.stringify(firstRefusal)}`);
console.log("refusals:", reasons);
const a = joinMs.sort((x, y) => x - y);
if (a.length) console.log(`join time p50 ${pct(a, 0.5)} ms, p95 ${pct(a, 0.95)} ms`);
console.log(`holding ${holdSeconds}s: send the test event now (see the top of this file)`);

let ref = 2;
const beat = setInterval(() => { for (const s of sockets) if (s.readyState === 1) s.send(JSON.stringify({ topic: "phoenix", event: "heartbeat", payload: {}, ref: String(ref++) })); }, 25_000);
const closedBefore = closed;
await sleep(holdSeconds * 1000);
clearInterval(beat);
console.log(`after holding ${holdSeconds}s: ${sockets.filter((s) => s.readyState === 1).length} still open (${closed - closedBefore} closed while holding)`);
// No arrival time: this PC's clock and the database's differ by a few hundred ms (2026-12-29 run).
console.log(`events: ${gotEvent.size} of ${ok} joined sockets got one`);
for (const s of sockets) try { s.close(); } catch {}
await sleep(1000);
process.exit(0);
