// Live-update connections: how many customers can hold the app's order-updates channel at once
// (use-live-errands.ts: postgres_changes on public.errands for the customer's own rows). Opens one WebSocket
// per signed-in load-test customer, 20 a second (under the Free plan's 100 joins a second), holds them with
// heartbeats, and counts joins that succeed and the first refusals (too_many_connections and friends).
//   LT_URL=… LT_ANON=… LT_DIR=<dir with tokens.json> node scripts/loadtest/realtime.mjs <max sockets> [hold seconds]
import { readFileSync } from "node:fs";

const { LT_URL: URL_, LT_ANON: ANON, LT_DIR: DIR = "." } = process.env;
const [max = 300, holdSeconds = 60] = process.argv.slice(2).map(Number);
const users = Object.values(JSON.parse(readFileSync(`${DIR}/tokens.json`, "utf8"))).filter((u) => !u.rider).slice(0, max);
const ws = URL_.replace(/^http/, "ws") + `/realtime/v1/websocket?apikey=${encodeURIComponent(ANON)}&vsn=1.0.0`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let ok = 0, refused = 0, closed = 0, firstRefusal = null;
const reasons = {};
const sockets = [];
const joinMs = [];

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
    s.onopen = () => s.send(JSON.stringify({
      topic: `realtime:loadtest-${i}`, event: "phx_join", ref: "1", join_ref: "1",
      payload: { config: { broadcast: { self: false }, presence: { key: "" }, postgres_changes: [{ event: "*", schema: "public", table: "errands", filter: `customer_id=eq.${u.id}` }] }, access_token: u.t },
    }));
    s.onmessage = (m) => {
      const msg = JSON.parse(m.data);
      if (msg.event === "phx_reply" && msg.ref === "1") {
        if (msg.payload?.status !== "ok") finish(false, JSON.stringify(msg.payload?.response ?? msg.payload).slice(0, 120));
      } else if (msg.event === "system" && msg.payload?.extension === "postgres_changes") {
        finish(msg.payload.status === "ok", msg.payload.message?.slice(0, 120) ?? "system error");
      } else if (msg.event === "phx_error" || msg.event === "phx_close") finish(false, msg.event);
    };
    s.onerror = () => finish(false, "socket error");
    s.onclose = (e) => { closed++; finish(false, `closed ${e.code} ${e.reason}`.trim()); };
    setTimeout(() => finish(false, "no answer in 15 s"), 15_000);
    sockets.push(s);
  });
}

const pending = [];
for (const [i, u] of users.entries()) {
  pending.push(open(u, i));
  if (i % 20 === 19) await sleep(1000);
}
await Promise.all(pending);
console.log(`joined ${ok} of ${users.length}; refused ${refused}; first refusal ${JSON.stringify(firstRefusal)}`);
console.log("refusals:", reasons);
const a = joinMs.sort((x, y) => x - y);
if (a.length) console.log(`join time p50 ${Math.round(a[Math.floor(a.length / 2)])} ms, p95 ${Math.round(a[Math.floor(a.length * 0.95)])} ms`);

let ref = 2;
const beat = setInterval(() => { for (const s of sockets) if (s.readyState === 1) s.send(JSON.stringify({ topic: "phoenix", event: "heartbeat", payload: {}, ref: String(ref++) })); }, 25_000);
const closedBefore = closed;
await sleep(holdSeconds * 1000);
clearInterval(beat);
console.log(`after holding ${holdSeconds}s: ${sockets.filter((s) => s.readyState === 1).length} still open (${closed - closedBefore} closed while holding)`);
for (const s of sockets) try { s.close(); } catch {}
await sleep(1000);
process.exit(0);
