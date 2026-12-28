// Load test: the Norte app's own calls, on the same schedule as the app, from many signed-in users at once.
// Read-mostly by design: orders are placed, matched and cancelled; nothing is accepted, so no rider money moves.
// Users come from seed.sql.mjs (phones 6399977xxxxx). Results: per call p50/p95/p99, errors, requests per second.
//
//   LT_URL=https://<ref>.supabase.co LT_ANON=<anon key> LT_PASSWORD=<seed password> LT_DIR=<scratch dir> \
//     node scripts/loadtest/run.mjs signin <riders> <customers>     # once; tokens cached in LT_DIR (ignored by git)
//   ... node scripts/loadtest/run.mjs run "100:4,300:4,1000:6"        # stages users:minutes, riders = 15%
//
// Schedules (apps/mobile): rider location every 15 s (LOCATION_PUSH_RULES), rider job check every 30 s
// (incoming + active errands + open offers, rider-work.tsx), customer nearby riders every 30 s
// (NEARBY_PREVIEW_REFRESH_MS), customer order list every 60 s; ORDER_RATE of active customers order per minute.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const { LT_URL: URL_, LT_ANON: ANON, LT_PASSWORD: PASSWORD, LT_DIR: DIR = "." } = process.env;
if (!URL_ || !ANON) throw new Error("Set LT_URL and LT_ANON.");
const PREFIX = "6399977";
const phone = (n) => PREFIX + String(n).padStart(5, "0");
const BOGO = { lng: 124.0057, lat: 11.0517 };
const ORDER_RATE = 0.01; // share of active customers placing an order each minute
const ERRAND_COLUMNS =
  "id,kind,status,settlement_mode,estimated_goods_centavos,delivery_fee_centavos,service_fee_centavos,description,dropoff_landmark,pickup_hint,confirm_expires_at,fare_basis,distance_meters,pickup_location,dropoff_location,goods_cap_centavos,rider_id";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const jitter = (ms) => ms * (0.8 + Math.random() * 0.4);
const tokensFile = `${DIR}/tokens.json`;

async function call(path, { token, method = "POST", body } = {}) {
  const t0 = performance.now();
  try {
    const r = await fetch(URL_ + path, {
      method,
      headers: { apikey: ANON, Authorization: `Bearer ${token ?? ANON}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await r.text();
    let j; try { j = JSON.parse(text); } catch { j = text; }
    return { status: r.status, j, ms: performance.now() - t0 };
  } catch (e) {
    return { status: 0, j: String(e?.cause?.code ?? e), ms: performance.now() - t0 };
  }
}

// ---- sign in (password grant: ~30 a minute per IP on Supabase Auth, so this paces itself) ----
async function signin(riders, customers) {
  mkdirSync(DIR, { recursive: true });
  let have = {}; try { have = JSON.parse(readFileSync(tokensFile, "utf8")); } catch {}
  const want = Array.from({ length: riders + customers }, (_, i) => phone(i + 1));
  for (const p of want) {
    const cur = have[p];
    if (cur && cur.exp * 1000 - Date.now() > 50 * 60_000) continue;
    for (let attempt = 0; ; attempt++) {
      const r = await call("/auth/v1/token?grant_type=password", { body: { phone: p, password: PASSWORD } });
      if (r.status === 200) {
        const exp = JSON.parse(Buffer.from(r.j.access_token.split(".")[1], "base64url")).exp;
        have[p] = { t: r.j.access_token, id: r.j.user.id, exp, rider: Number(p.slice(-5)) <= riders };
        break;
      }
      if (r.status === 429 && attempt < 40) { await sleep(2100); continue; }
      throw new Error(`sign-in ${p.slice(-5)}: ${r.status} ${JSON.stringify(r.j).slice(0, 200)}`);
    }
    if (Object.keys(have).length % 50 === 0) { writeFileSync(tokensFile, JSON.stringify(have)); console.log("signed in", Object.keys(have).length); }
  }
  writeFileSync(tokensFile, JSON.stringify(have));
  const oldest = Math.min(...Object.values(have).map((u) => u.exp));
  console.log(`signed in ${Object.keys(have).length}; first token expires ${new Date(oldest * 1000).toISOString()}`);
}

// ---- metrics ----
const stats = new Map();
function rec(name, r) {
  let s = stats.get(name);
  if (!s) stats.set(name, (s = { ms: [], codes: {}, samples: [] }));
  s.ms.push(r.ms);
  s.codes[r.status] = (s.codes[r.status] ?? 0) + 1;
  if ((r.status === 0 || r.status >= 400) && s.samples.length < 3) s.samples.push(`${r.status} ${JSON.stringify(r.j).slice(0, 160)}`);
  return r;
}
const pct = (a, p) => (a.length ? a[Math.min(a.length - 1, Math.floor((p / 100) * a.length))] : 0);
function report(label, seconds) {
  const rows = [];
  let total = 0;
  for (const [name, s] of [...stats].sort()) {
    const a = s.ms.slice().sort((x, y) => x - y);
    const errors = Object.entries(s.codes).filter(([c]) => c === "0" || Number(c) >= 400).reduce((n, [, v]) => n + v, 0);
    total += a.length;
    rows.push({ call: name, n: a.length, rps: +(a.length / seconds).toFixed(1), p50: Math.round(pct(a, 50)), p95: Math.round(pct(a, 95)), p99: Math.round(pct(a, 99)), max: Math.round(a.at(-1) ?? 0), errors, samples: s.samples });
  }
  console.log(`\n=== ${label}: ${total} requests in ${seconds}s (${(total / seconds).toFixed(1)}/s) ===`);
  console.table(rows.map(({ samples, ...r }) => r));
  for (const r of rows) for (const s of r.samples) console.log(`  ${r.call}: ${s}`);
  stats.clear();
  return { label, seconds, total, rows };
}

// ---- simulated users ----
const near = (k) => ({ lng: BOGO.lng + (((k * 7919) % 13) - 6) * 0.0015, lat: BOGO.lat + (((k * 104729) % 13) - 6) * 0.0015 });
const rpc = (name, u, body) => call(`/rest/v1/rpc/${name}`, { token: u.t, body }).then((r) => rec(name, r));
const get = (name, u, path) => call(path, { token: u.t, method: "GET" }).then((r) => rec(name, r));

function every(ms, fn, alive) {
  (async () => { await sleep(Math.random() * ms); while (alive()) { const t = Date.now(); await fn(); await sleep(Math.max(0, jitter(ms) - (Date.now() - t))); } })();
}

function startRider(u, k, alive) {
  let pos = near(k);
  every(15_000, async () => {
    pos = { lng: pos.lng + (Math.random() - 0.5) * 0.0006, lat: pos.lat + (Math.random() - 0.5) * 0.0006 };
    await rpc("rider_update_location", u, { p_lng: pos.lng, p_lat: pos.lat });
  }, alive);
  every(30_000, () => Promise.all([
    get("rider incoming errands", u, `/rest/v1/errands?select=${ERRAND_COLUMNS}&rider_id=eq.${u.id}&status=eq.awaiting_confirm`),
    get("rider active errands", u, `/rest/v1/errands?select=${ERRAND_COLUMNS}&rider_id=eq.${u.id}&status=in.(confirmed,purchasing,picking_up,in_transit)`),
    rpc("rider_open_offers", u, {}),
  ]), alive);
}

const ordered = new Set();
async function order(u, k) {
  ordered.add(u.id);
  const drop = near(k + 3), store = near(k + 7);
  const q = await rpc("quote_delivery", u, { p_zone_slug: "bogo-city", p_kind: "pabili", p_dropoff_lng: drop.lng, p_dropoff_lat: drop.lat, p_pickup_lng: store.lng, p_pickup_lat: store.lat, p_estimated_goods_centavos: 10000 });
  if (q.status >= 300) return;
  const e = await rpc("create_errand_v2", u, { p_quote_id: q.j.id, p_settlement_mode: "rider_fronts_cod", p_estimated_goods_centavos: 10000, p_dropoff_landmark: "Plaza", p_description: "loadtest order", p_category: null, p_pickup_hint: null, p_cargo_size: null, p_requires_advance_payment: false });
  if (e.status >= 300) return;
  await rpc("customer_match_riders", u, { p_errand_id: e.j.id });
  await sleep(10_000);
  await rpc("customer_cancel_errand", u, { p_errand_id: e.j.id });
}

function startCustomer(u, k, alive) {
  const home = near(k);
  every(30_000, () => rpc("nearby_riders_preview", u, { p_zone_slug: "bogo-city", p_lng: home.lng, p_lat: home.lat }), alive);
  every(60_000, () => get("customer order list", u, `/rest/v1/errands?select=${ERRAND_COLUMNS},created_at&customer_id=eq.${u.id}&status=neq.draft&order=created_at.desc&limit=20`), alive);
  every(60_000, async () => { if (!ordered.has(u.id) && Math.random() < ORDER_RATE) await order(u, k); }, alive);
}

async function run(spec) {
  const users = Object.values(JSON.parse(readFileSync(tokensFile, "utf8")));
  const riders = users.filter((u) => u.rider), customers = users.filter((u) => !u.rider);
  const stages = spec.split(",").map((s) => s.split(":").map(Number));
  const results = [];
  let running = { r: 0, c: 0 };
  let stageNo = 0;
  for (const [n, minutes] of stages) {
    stageNo++;
    const endsAt = Date.now() + minutes * 60_000;
    const minExp = Math.min(...users.map((u) => u.exp)) * 1000;
    if (minExp < endsAt + 60_000) { console.log(`stop: tokens expire before stage ${n} ends; sign in again`); break; }
    const wantR = Math.min(riders.length, Math.round(n * 0.15)), wantC = Math.min(customers.length, n - wantR);
    // Users stay on into the next stage (alive until the whole run ends), like a growing crowd.
    for (; running.r < wantR; running.r++) startRider(riders[running.r], running.r, () => Date.now() < runEnd);
    for (; running.c < wantC; running.c++) startCustomer(customers[running.c], running.c + 1000, () => Date.now() < runEnd);
    console.log(`stage ${stageNo}: ${wantR} riders + ${wantC} customers for ${minutes} min`);
    await sleep(30_000); stats.clear(); // ramp-up: measure the steady part only
    const t0 = Date.now();
    await sleep(Math.max(0, endsAt - Date.now()));
    results.push(report(`${wantR + wantC} users (${wantR} riders, ${wantC} customers)`, Math.round((Date.now() - t0) / 1000)));
  }
  runEnd = 0;
  writeFileSync(`${DIR}/results-${Date.now()}.json`, JSON.stringify(results, null, 2));
  await sleep(12_000); // let open orders cancel
  process.exit(0);
}
let runEnd = Infinity;

const [cmd, a, b] = process.argv.slice(2);
if (cmd === "signin") await signin(Number(a), Number(b));
else if (cmd === "run") await run(a);
else throw new Error("usage: signin <riders> <customers> | run <users:minutes,...>");
