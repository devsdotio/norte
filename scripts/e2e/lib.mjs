// Shared helpers for the HTTP end-to-end scripts (rider-flow, races, flows, device seeding).
// Local Supabase stack only. See docs/TESTING.md.
//   SUPABASE_WORKDIR=<dir> SUPABASE_DB_CONTAINER=supabase_db_<project> SUPABASE_CLI=<cmd>
import { execFileSync, execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const WORKDIR = process.env.SUPABASE_WORKDIR ?? ".";
const DB = process.env.SUPABASE_DB_CONTAINER ?? "supabase_db_norte";
const CLI = process.env.SUPABASE_CLI ?? "npx supabase";

const psql = (sql) =>
  execFileSync("docker", ["exec", "-i", DB, "psql", "-U", "postgres", "-qtA"], { input: sql })
    .toString()
    .trim();

let cached;
/** Local stack coordinates. Throws unless the API is on 127.0.0.1 / localhost. */
export function stack() {
  if (cached) return cached;
  const env = Object.fromEntries(
    execSync(CLI + ' status -o env --workdir "' + WORKDIR + '"', { stdio: ["ignore", "pipe", "ignore"] })
      .toString().split("\n").map((l) => l.match(/^(\w+)="?(.*?)"?\r?$/)).filter(Boolean).map((m) => [m[1], m[2]]));
  const url = env.API_URL, anon = env.ANON_KEY, service = env.SERVICE_ROLE_KEY;
  if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(url ?? "")) throw new Error("Local Supabase only.");
  cached = { url, anon, service, psql };
  return cached;
}

/** Throws if the stack already has rows (the scripts create users, so they need a fresh one). */
export function freshStack(tableCheck = "select count(*) from public.profiles") {
  const { psql: q } = stack();
  if (q(tableCheck) !== "0") throw new Error("This stack is not fresh. Use a fresh one (docs/TESTING.md).");
}

let failed = 0;
export const check = (name, ok, extra = "") => { if (!ok) failed++; console.log(ok ? "ok  " : "FAIL", name, ok ? "" : extra); };
/** Number of failed checks so far. Process exit is the caller's job. */
export const failures = () => failed;

export async function api(path, { token, key, method = "POST", body, raw, headers = {} } = {}) {
  const s = stack();
  const k = key ?? s.anon;
  const r = await fetch(s.url + path, {
    method,
    headers: { apikey: k, Authorization: `Bearer ${token ?? s.anon}`, ...(raw ? {} : { "Content-Type": "application/json" }), ...headers },
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
  return { status: r.status, j };
}
export const rpc = (t, fn, body = {}) => api(`/rest/v1/rpc/${fn}`, { token: t, body });
export const srpc = (fn, body) => { const { service } = stack(); return api(`/rest/v1/rpc/${fn}`, { token: service, key: service, body }); };
const sget = (path) => { const { service } = stack(); return api(path, { token: service, key: service, method: "GET" }); };

/** OTP sign-in with code 123456. Only for the phones in `[auth.sms.test_otp]`. */
export async function login(phone) {
  const a = await api("/auth/v1/otp", { body: { phone, create_user: true } });
  const b = await api("/auth/v1/verify", { body: { phone, token: "123456", type: "sms" } });
  check(`OTP login ${phone.slice(-4)}`, a.status === 200 && !!b.j.access_token, JSON.stringify([a, b.j]));
  return { t: b.j.access_token, id: b.j.user?.id };
}

const runPassword = randomBytes(12).toString("hex");
// Setup helpers (makeUser, makeAdmin, makeCustomer, makeReadyRider) throw on failure and never call
// check(), so a caller that retries (races.mjs) doesn't count a setup failure it recovered from.

/** Confirmed phone user via the GoTrue admin API, signed in with a per-run password. Any phone works. */
export async function makeUser(phone) {
  const { service } = stack();
  const c = await api("/auth/v1/admin/users", { token: service, key: service, body: { phone, password: runPassword, phone_confirm: true } });
  const s = await api("/auth/v1/token?grant_type=password", { body: { phone, password: runPassword } });
  if (c.status >= 300 || !s.j.access_token) throw new Error(`makeUser ${phone} failed: ${JSON.stringify([c, s.j])}`);
  return { t: s.j.access_token, id: s.j.user?.id };
}

export async function makeAdmin(phone) {
  const u = await makeUser(phone);
  stack().psql(`update public.profiles set role = 'admin' where id = '${u.id}'`);
  return u;
}

function privacyVersion() {
  const src = readFileSync(new URL("../../packages/shared/src/domain/customer-trust.ts", import.meta.url), "utf8");
  const m = src.match(/CUSTOMER_PRIVACY_VERSION\s*=\s*"([^"]+)"/);
  if (!m) throw new Error("CUSTOMER_PRIVACY_VERSION not found in customer-trust.ts");
  return m[1];
}

/** Name + privacy consent for a signed-in user `{ t, id }`, as the customer app's first screen does. */
export async function completeCustomerProfile(u, name = "Test Customer") {
  const x = await rpc(u.t, "customer_complete_profile", { p_display_name: name, p_privacy_version: privacyVersion() });
  if (x.status >= 300) throw new Error(`customer profile ${u.id}: ${JSON.stringify(x)}`);
  return u;
}

export async function makeCustomer(phone, name = "Test Customer") {
  return completeCustomerProfile(await makeUser(phone), name);
}

function crc(buf) { let c = ~0; for (const x of buf) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; }
export function png(seed, w = 400, h = 400) {
  const rows = Buffer.alloc((w * 3 + 1) * h, seed);
  for (let y = 0; y < h; y++) rows[y * (w * 3 + 1)] = 0;
  const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]); const l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(crc(b)); return Buffer.concat([l, b, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

export async function upload(t, kind, seed, w, h) {
  const f = new FormData(); f.append("kind", kind); f.append("file", new Blob([png(seed, w, h)], { type: "image/png" }), "x.png");
  return api("/functions/v1/kyc-upload", { token: t, raw: f });
}

// Every tier also photographs its unit (`vehicle_photo`, 20251203100000).
export const KINDS = ["government_id", "drivers_license_front", "drivers_license_back", "vehicle_or", "vehicle_cr", "selfie"];
export const ALL_KINDS = [...KINDS, "vehicle_photo"];
export const riderRow = async (id) => (await sget(`/rest/v1/rider_profiles?profile_id=eq.${id}&select=*`)).j[0];
export const vehicleArgs = (plate, lic) => ({ p_plate_number: plate, p_or_number: "OR1", p_cr_number: "CR1", p_make: "Honda", p_model: "Click", p_color: "Black", p_franchise_number: null, p_engine_number: null, p_chassis_number: null, p_license_number: lic, p_license_expiry: "2031-01-01" });

export const BOGO_CENTER = { lng: 124.0057, lat: 11.0517 }; // PHASE1_BOGO.mapCenter, inside bogo-city
/** Two points inside bogo-city, roughly 650 m apart (more than the 150 m zero-distance threshold). */
export const bogoPins = () => ({
  dropoff: { ...BOGO_CENTER },
  store: { lng: BOGO_CENTER.lng + 0.006, lat: BOGO_CENTER.lat },
});

const KYC_ADMIN_PHONE = "639990000000";
let adminForKyc;
/**
 * Id of the shared reviewing admin (KYC reviews and credit are srpc calls with p_admin_id, so no token).
 * Reuses the admin if an earlier script or process on this stack made it; creates it otherwise.
 */
async function ensureKycAdmin() {
  const { psql: q } = stack();
  const find = () => q(`select u.id from auth.users as u join public.profiles as p on p.id = u.id where u.phone = '${KYC_ADMIN_PHONE}' and p.role = 'admin'`);
  const found = find();
  if (found) return { id: found };
  try {
    return { id: (await makeAdmin(KYC_ADMIN_PHONE)).id };
  } catch (e) {
    // Another process may have made it a moment ago (or the user exists without the admin role).
    q(`update public.profiles set role = 'admin' where id = (select id from auth.users where phone = '${KYC_ADMIN_PHONE}')`);
    const again = find();
    if (again) return { id: again };
    throw e;
  }
}

/**
 * A rider ready to accept: approved KYC, credit, declared cash, online in Bogo.
 * Declared cash must not exceed the tier cap (rider_update_declared_cash; tier_cap_centavos: tier 2 =
 * PHP 1,500, DEFAULT_TIER_CASH_CAP_PHP in shared). PHP 1,500 covers the largest float the races and flows
 * reserve: ceil(PHP 300 x 1.1) = PHP 330 (over-cap-receipt).
 */
export async function makeReadyRider(phone, opts = {}) {
  return readyRider(await makeUser(phone), phone, opts);
}

const riderStep = (phone) => (name, x) => { if (x.status >= 300) throw new Error(`rider ${phone}: ${name} ${JSON.stringify(x)}`); return x; };

/**
 * Registers a signed-in user `{ t, id }` as a rider on `phone` and submits complete KYC (identity,
 * unit, every photo). The application is left pending, as a new rider's is.
 */
export async function submitRiderKyc(u, phone, { tier = 2 } = {}) {
  const d = phone.replace(/\D/g, "");
  const seed = Number(d.slice(-3)) % 200;
  const step = riderStep(phone);

  step("register", await rpc(u.t, "rider_register", { p_vehicle_tier: tier }));
  step("consent", await rpc(u.t, "rider_accept_kyc_consent", { p_version: "2026-12-01" }));
  // rider_name_is_valid (20251203090000) refuses digits and symbols, so the phone's last six digits
  // become letters (0→a … 9→j): one name per phone. ID, plate and licence numbers keep digits:
  // kyc_match_key allows [A-Za-z0-9 ./-] and they stay unique per phone (rider_unique_claims).
  const letters = d.slice(-6).replace(/\d/g, (x) => "abcdefghij"[Number(x)]);
  step("identity", await rpc(u.t, "rider_save_identity", { p_first_name: "Test", p_middle_name: null, p_last_name: "Rider " + letters[0].toUpperCase() + letters.slice(1), p_birthdate: "1990-01-01", p_government_id_type: "philsys", p_government_id_number: "E2E" + d }));
  step("vehicle", await rpc(u.t, "rider_save_vehicle", vehicleArgs("E2E " + d.slice(-6), "N01-" + d.slice(-8))));
  for (const [i, k] of ALL_KINDS.entries()) step("upload " + k, await upload(u.t, k, seed + i));
  step("submit", await rpc(u.t, "rider_submit_kyc"));
  return u;
}

/** A user on a fresh phone who submits complete KYC; left pending for review. */
export async function makePendingRider(phone, opts = {}) {
  return submitRiderKyc(await makeUser(phone), phone, opts);
}

/**
 * makeReadyRider for a user who is already signed in (`{ t, id }`, e.g. from login() on a test_otp
 * phone, since the device tests sign in by OTP).
 */
export async function readyRider(u, phone, { tier = 2, cashPhp = 1500, creditCentavos = 100000 } = {}) {
  // A failed attempt must not stay cached, or every later rider would fail with it.
  adminForKyc ??= ensureKycAdmin().catch((e) => { adminForKyc = undefined; throw e; });
  const ad = await adminForKyc;
  const step = riderStep(phone);
  await submitRiderKyc(u, phone, { tier });

  const sub = (await riderRow(u.id)).kyc_submitted_at;
  for (const k of ALL_KINDS) step("review " + k, await srpc("admin_review_kyc_document", { p_admin_id: ad.id, p_rider_id: u.id, p_kind: k, p_approve: true, p_note: null, p_submitted_at: sub }));
  step("approve", await srpc("admin_set_rider_status", { p_admin_id: ad.id, p_rider_id: u.id, p_status: "approved", p_note: null, p_submitted_at: sub }));
  step("credit", await srpc("admin_adjust_rider_credit", { p_admin_id: ad.id, p_rider_id: u.id, p_amount_centavos: creditCentavos, p_reason: "e2e: starting credit" }));

  step("declared cash", await rpc(u.t, "rider_update_declared_cash", { p_declared_centavos: cashPhp * 100 }));
  step("service toggles", await rpc(u.t, "rider_set_service_toggles", { p_pabili_enabled: true, p_padeliver_enabled: true }));
  const z = (await api("/rest/v1/service_zones?slug=eq.bogo-city&select=id", { token: u.t, method: "GET" })).j[0].id;
  // rider_update_location refuses an offline rider, so go online first (at the zone centre), then share location.
  step("online", await rpc(u.t, "rider_set_online", { p_online: true, p_zone_id: z, p_lng: BOGO_CENTER.lng, p_lat: BOGO_CENTER.lat }));
  step("location", await rpc(u.t, "rider_update_location", { p_lng: BOGO_CENTER.lng, p_lat: BOGO_CENTER.lat }));
  return u;
}
