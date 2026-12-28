// Concurrency races over HTTP (RISK_SCENARIOS M7, M13, N2, N3; ADR-034).
//
// Each race starts two RPC calls together (Promise.all) and checks both the HTTP results and the
// end state in the database. Every race uses its own customer and riders, so one failure does not
// cascade. A race whose SETUP failed (a thrown error before the checks, e.g. a refused fixture call) is
// run once more with new actors (::warning::RETRY <name> (setup)). A failed invariant or assertion
// fails at once, never retried: a retry could hide an intermittent money bug.
//
// Phones: 6399902 + run tag + 3 digits; the tag is one no earlier run on this stack used.
// Runs on a local stack after rider-flow.mjs (same CI job, same stack), so it does not ask for a
// fresh stack and reads only its own errands, riders and top-ups.
// Leaves one permanent change on the shared stack: if payment_settings has no GCash details, the
// top-up race sets them (top-ups are refused without them); the other settings are kept as they were.
// The fare race also leaves two versions in Bogo's fare history (the winner, then the restore).
//
// Credit arithmetic: c = commission = commission_for_delivery_fee(delivery fee). Accept writes hold −c; cancel writes
// release +c; settle writes release +c and commission −c. Credit baselines are taken BEFORE accept.
//   SUPABASE_WORKDIR=<dir> SUPABASE_DB_CONTAINER=supabase_db_<project> pnpm test:e2e:races
import { api, bogoPins, check, failures, makeAdmin, makeCustomer, makeReadyRider, png, rpc, srpc, stack } from "./lib.mjs";
const { psql } = stack();

const GOODS = 10000; // ₱100 budget: under the ₱300 new-customer cap, well inside a tier-2 float
const FLOAT = Math.ceil((GOODS * 11) / 10); // float_reserve_centavos(): ceil(goods × 1.1)

let n = 0;
/** Two-digit tag no earlier run on this stack used (phones restart at 001 every run). */
function freeTag() {
  const start = Math.floor(Date.now() / 1000) % 100;
  for (let k = 0; k < 100; k++) {
    const tag = String((start + k) % 100).padStart(2, "0");
    if (psql(`select count(*) from auth.users where phone like '6399902${tag}___'`) === "0") return tag;
  }
  throw new Error("No free phone tag left for 6399902xxxxx on this stack. Use a fresh stack.");
}
const tag = freeTag();
const phone = () => "6399902" + tag + String(++n).padStart(3, "0");
const won = (r) => r.status < 300;
const one = (rs) => rs.filter(won).length === 1;
const show = (x) => JSON.stringify(x);
/** Setup step: throws on a refusal; a thrown error is a setup failure and is retried with new actors. */
const need = (name, x) => { if (!won(x)) throw new Error(`${name}: ${show(x)}`); return x; };

const sumCredit = (id) => psql(`select coalesce(sum(amount_centavos), 0) from public.rider_credit_ledger where rider_id = '${id}'`);
const presence = (id) => psql(`select declared_cash_centavos || '|' || reserved_float_centavos from public.rider_presence where rider_id = '${id}'`);
const jobEntries = (errandId) => {
  const rows = psql(`select entry || ':' || count(*) from public.rider_credit_ledger where job_kind = 'errand' and job_id = '${errandId}' group by entry`);
  return Object.fromEntries(rows.split("\n").filter(Boolean).map((l) => { const [k, v] = l.split(":"); return [k, Number(v)]; }));
};

async function quote(c) {
  const { store, dropoff } = bogoPins();
  const q = need("quote", await rpc(c.t, "quote_delivery", {
    p_zone_slug: "bogo-city", p_kind: "pabili", p_dropoff_lng: dropoff.lng, p_dropoff_lat: dropoff.lat,
    p_pickup_lng: store.lng, p_pickup_lat: store.lat, p_estimated_goods_centavos: GOODS,
  }));
  return q.j.id;
}
const orderBody = (quoteId, description) => ({
  p_quote_id: quoteId, p_settlement_mode: "rider_fronts_cod", p_estimated_goods_centavos: GOODS,
  p_dropoff_landmark: "Plaza", p_description: description,
});
const commissionOf = (errandId) => Number(psql(`select public.commission_for_delivery_fee(delivery_fee_centavos) from public.errands where id = '${errandId}'`));
const order = async (c, description) => need("create errand", await rpc(c.t, "create_errand_v2", orderBody(await quote(c), description))).j.id;

/** Storage API upload by the rider; the bucket policies need the errand in the right status. */
async function photo(t, bucket, errandId, name) {
  const path = `${errandId}/${name}`;
  need(`upload ${bucket}`, await api(`/storage/v1/object/${bucket}/${path}`, { token: t, raw: png(n % 200, 64, 64), headers: { "Content-Type": "image/png" } }));
  return path;
}

/** A Pabili COD errand picked and accepted by a fresh rider, taken to `to`. */
async function errandAt(to) {
  const c = await makeCustomer(phone());
  const r = await makeReadyRider(phone());
  const id = await order(c, `race ${to}`);
  need("pick", await rpc(c.t, "customer_select_rider", { p_errand_id: id, p_rider_id: r.id }));
  const credit0 = Number(sumCredit(r.id)); // before the accept-time hold
  need("accept", await rpc(r.t, "rider_accept_errand", { p_errand_id: id }));
  need("purchasing", await rpc(r.t, "rider_advance_errand", { p_errand_id: id, p_to_status: "purchasing" }));
  if (to === "purchasing") return { c, r, id, credit0 };
  const receipt = await photo(r.t, "errand-receipts", id, "receipt.png");
  need("receipt", await rpc(r.t, "rider_submit_receipt", { p_errand_id: id, p_storage_path: receipt, p_mime_type: "image/png", p_goods_total_centavos: GOODS }));
  const dropoff = await photo(r.t, "job-proofs", id, "dropoff.png");
  need("drop-off proof", await rpc(r.t, "rider_submit_dropoff_proof", { p_errand_id: id, p_storage_path: dropoff, p_mime_type: "image/png" }));
  return { c, r, id, credit0 };
}

// ---------------------------------------------------------------------------------------------------
// The races. Each returns [label, ok, detail] facts; the runner turns them into one check per race.
// ---------------------------------------------------------------------------------------------------

// The real contention point for "one pick": rider_accept_errand only finds an errand whose rider_id is
// the caller, so a second rider can't confirm someone else's pick at all. The race is in the pick:
// two customer_select_rider calls for two riders on one errand (both lock the errand row). Then both
// riders tap Accept at once: only the picked rider's confirm may land, and only they hold float/credit.
async function twoRidersOnePick() {
  const c = await makeCustomer(phone());
  const a = await makeReadyRider(phone()), b = await makeReadyRider(phone());
  const id = await order(c, "race pick");
  const before = { [a.id]: [presence(a.id), sumCredit(a.id)], [b.id]: [presence(b.id), sumCredit(b.id)] };

  const picks = await Promise.all([a, b].map((r) => rpc(c.t, "customer_select_rider", { p_errand_id: id, p_rider_id: r.id })));
  const [w, l] = won(picks[0]) ? [a, b] : [b, a];
  const accepts = await Promise.all([a, b].map((r) => rpc(r.t, "rider_accept_errand", { p_errand_id: id })));
  const acceptOf = (r) => accepts[r === a ? 0 : 1];

  const [status, riderId, errandFloat] = psql(`select status || '|' || coalesce(rider_id::text, '') || '|' || reserved_float_centavos from public.errands where id = '${id}'`).split("|");
  const [wCash, wReserved] = presence(w.id).split("|");
  const winnerHolds = psql(`select count(*) from public.rider_credit_ledger where job_id = '${id}' and entry = 'hold' and rider_id = '${w.id}'`);
  const c1 = commissionOf(id);
  const wCredit = Number(sumCredit(w.id)), wCredit0 = Number(before[w.id][1]);
  const loserJobRows = psql(`select count(*) from public.rider_credit_ledger where job_id = '${id}' and rider_id = '${l.id}'`);
  return [
    ["exactly one pick wins", one(picks), show(picks)],
    ["only the picked rider's confirm wins", one(accepts) && won(acceptOf(w)), show(accepts)],
    ["errand confirmed with the winning rider", status === "confirmed" && riderId === w.id, `${status} ${riderId}`],
    ["winner reserved the float once", errandFloat === String(FLOAT) && Number(wReserved) === FLOAT && wCash === before[w.id][0].split("|")[0], `${errandFloat} ${wCash}|${wReserved}`],
    ["winner holds one commission", winnerHolds === "1", winnerHolds],
    // before[] was taken before the picks, so before any hold: one hold = −c.
    ["winner's credit = baseline − hold", c1 > 0 && wCredit === wCredit0 - c1, `${wCredit0} -> ${wCredit} (c ${c1})`],
    ["loser's float untouched", presence(l.id) === before[l.id][0], `${before[l.id][0]} -> ${presence(l.id)}`],
    ["loser's credit untouched", loserJobRows === "0" && sumCredit(l.id) === before[l.id][1], `${loserJobRows} rows, ${before[l.id][1]} -> ${sumCredit(l.id)}`],
  ];
}

async function oneQuoteTwoErrands() {
  const c = await makeCustomer(phone());
  const q = await quote(c);
  const rs = await Promise.all([1, 2].map((i) => rpc(c.t, "create_errand_v2", orderBody(q, `race quote ${i}`))));
  const errands = psql(`select count(*) from public.errands where quote_id = '${q}'`);
  // used_at and created_at are both now() of the creating transaction: equal means the winner set it.
  const used = psql(`select (q.used_at is not null)::text || '|' || (q.used_at = e.created_at)::text from public.delivery_quotes as q join public.errands as e on e.quote_id = q.id where q.id = '${q}'`);
  return [
    ["exactly one create wins", one(rs), show(rs)],
    ["the loser was told the quote was used", rs.some((r) => !won(r) && /already used/.test(r.j?.message ?? "")), show(rs)],
    ["one errand for the quote", errands === "1", errands],
    ["quote used_at set once, by the winner", used === "true|true", used],
  ];
}

async function expiredQuoteRefused() {
  const c = await makeCustomer(phone());
  const q = await quote(c);
  psql(`update public.delivery_quotes set expires_at = now() - interval '1 minute' where id = '${q}'`);
  const rs = await Promise.all([1, 2].map((i) => rpc(c.t, "create_errand_v2", orderBody(q, `race expired ${i}`))));
  const errands = psql(`select count(*) from public.errands where quote_id = '${q}'`);
  const unused = psql(`select (used_at is null)::text from public.delivery_quotes where id = '${q}'`);
  return [
    ["both creates refused as expired", rs.every((r) => !won(r) && /expired/.test(r.j?.message ?? "")), show(rs)],
    ["no errand for the quote", errands === "0", errands],
    ["quote left unused", unused === "true", unused],
  ];
}

async function receiptTwice() {
  const { r, id, credit0 } = await errandAt("purchasing");
  const path = await photo(r.t, "errand-receipts", id, "receipt.png");
  const body = { p_errand_id: id, p_storage_path: path, p_mime_type: "image/png", p_goods_total_centavos: GOODS };
  const rs = await Promise.all([1, 2].map(() => rpc(r.t, "rider_submit_receipt", body)));
  const receipts = psql(`select count(*) from public.errand_receipts where errand_id = '${id}'`);
  const [status, errandFloat] = psql(`select status || '|' || reserved_float_centavos from public.errands where id = '${id}'`).split("|");
  const reserved = presence(r.id).split("|")[1];
  const holds = jobEntries(id);
  return [
    ["exactly one receipt call wins", one(rs), show(rs)],
    ["one errand_receipts row", receipts === "1", receipts],
    ["errand in transit", status === "in_transit", status],
    ["one float hold", errandFloat === String(FLOAT) && reserved === String(FLOAT), `${errandFloat} ${reserved}`],
    ["one commission hold, nothing released", holds.hold === 1 && !holds.release && !holds.commission, show(holds)],
    ["credit = pre-accept baseline − one hold", Number(sumCredit(r.id)) === credit0 - commissionOf(id), `${credit0} -> ${sumCredit(r.id)}`],
  ];
}

async function cancelAndSettle() {
  // Riders can't cancel (20251222090000): the race is ops cancelling while the rider settles.
  const ad = await makeAdmin(phone());
  const { r, id, credit0 } = await errandAt("in_transit");
  const [due, commission] = psql(`select ${GOODS} + delivery_fee_centavos + service_fee_centavos || '|' || public.commission_for_delivery_fee(delivery_fee_centavos) from public.errands where id = '${id}'`).split("|").map(Number);
  const [cancel, settle] = await Promise.all([
    srpc("admin_cancel_errand", { p_admin_id: ad.id, p_errand_id: id, p_note: "E2E race: ops cancels" }),
    rpc(r.t, "rider_settle_errand", { p_errand_id: id, p_cash_collected_centavos: due }),
  ]);
  const delivered = won(settle);
  const status = psql(`select status from public.errands where id = '${id}'`);
  const e = jobEntries(id);
  const settlements = psql(`select count(*) from public.errand_settlements where errand_id = '${id}'`);
  const cases = psql(`select count(*) from public.errand_cancel_cases where errand_id = '${id}'`);
  const creditAfter = Number(sumCredit(r.id));
  const [errandFloat, reserved] = [psql(`select reserved_float_centavos from public.errands where id = '${id}'`), presence(r.id).split("|")[1]];
  return [
    ["exactly one of cancel / settle wins", one([cancel, settle]), show({ cancel, settle })],
    ["status matches the winner", status === (delivered ? "delivered" : "cancelled"), `${status} (settle ${settle.status}, cancel ${cancel.status})`],
    // Settle turns the hold into the charge (release + commission); cancel only releases it.
    ["hold released once; charged only if delivered", e.hold === 1 && e.release === 1 && (e.commission ?? 0) === (delivered ? 1 : 0), show(e)],
    ["settlement or cancel case, not both", settlements === (delivered ? "1" : "0") && cases === (delivered ? "0" : "1"), `${settlements} settlements, ${cases} cases`],
    // From the pre-accept baseline: cancel nets hold + release = 0; settle nets hold + release + commission = −c.
    ["credit balance right and not negative", creditAfter >= 0 && creditAfter === credit0 - (delivered ? commission : 0), `${credit0} -> ${creditAfter} (c ${commission})`],
    ["float released", errandFloat === "0" && reserved === "0", `${errandFloat} ${reserved}`],
  ];
}

async function topupApprovedTwice() {
  const ad = await makeAdmin(phone());
  // Top-ups need Norte's GCash details; set them once on this stack, keeping the other settings.
  const [noGcash, minOnline, topMin, topMax] = psql(`select (gcash_number is null)::text || '|' || min_online_credit_centavos || '|' || topup_min_centavos || '|' || topup_max_centavos from public.payment_settings where id`).split("|");
  if (noGcash === "true") need("payment settings", await srpc("admin_set_payment_settings", { p_admin_id: ad.id, p_gcash_account_name: "Norte E2E", p_gcash_number: "09170000002", p_min_online_credit_centavos: Number(minOnline), p_topup_min_centavos: Number(topMin), p_topup_max_centavos: Number(topMax) }));
  const r = await makeReadyRider(phone());
  const amount = Number(topMin);
  const ref = "9" + String(Date.now()).slice(-9) + String(n).padStart(3, "0"); // 13 digits, unique per run
  const t = need("request top-up", await rpc(r.t, "rider_request_topup", { p_amount_centavos: amount, p_gcash_reference: ref })).j;
  const before = Number(sumCredit(r.id));
  const rs = await Promise.all([1, 2].map(() => srpc("admin_review_topup", { p_admin_id: ad.id, p_topup_id: t.id, p_approve: true, p_note: null, p_verified_amount_centavos: amount })));
  const rows = psql(`select count(*) from public.rider_credit_ledger where topup_id = '${t.id}'`);
  const status = psql(`select status from public.rider_credit_topups where id = '${t.id}'`);
  const after = Number(sumCredit(r.id));
  return [
    ["exactly one approval wins", one(rs), show(rs)],
    ["one topup ledger row", rows === "1", rows],
    ["top-up approved", status === "approved", status],
    ["credit added once", after === before + amount, `${before} -> ${after}`],
  ];
}

// F6.3: the webhook and the sweep settle the same paid PayMongo payment at once. The row lock and the unique
// rider_credit_ledger_topup_idx must give one credit. The unpaid PayMongo row is written straight into the database
// (no PayMongo call and no change to payment_settings on this stack).
async function onlineSettleTwice() {
  const r = await makeReadyRider(phone());
  const amount = 50000;
  const id = psql(`select gen_random_uuid()`);
  const pr = `pr-race-${id}`;
  psql(`insert into public.rider_credit_topups (id, rider_id, amount_centavos, method, provider_reference_id, provider_payment_id, checkout_url, expires_at) values ('${id}', '${r.id}', ${amount}, 'paymongo', 'norte-topup-${id}', '${pr}', 'https://checkout.test/${id}', now() + interval '30 minutes')`);
  const before = Number(sumCredit(r.id));
  const body = { p_payment_request_id: pr, p_status: "SUCCEEDED", p_amount_centavos: amount, p_currency: "PHP", p_reference_id: `norte-topup-${id}` };
  const rs = await Promise.all([1, 2].map(() => srpc("payment_settle_topup", body)));
  const outcomes = rs.map((x) => x.j).sort();
  const rows = psql(`select count(*) from public.rider_credit_ledger where topup_id = '${id}' and entry = 'topup'`);
  const status = psql(`select status from public.rider_credit_topups where id = '${id}'`);
  const after = Number(sumCredit(r.id));
  return [
    ["both calls answer", rs.every(won), show(rs)],
    ["one credited, the other unchanged", show(outcomes) === show(["credited", "unchanged"]), show(outcomes)],
    ["one topup ledger row", rows === "1", rows],
    ["top-up approved", status === "approved", status],
    ["credit added once", after === before + amount, `${before} -> ${after}`],
  ];
}

// F7.5: two admin saves reviewed against the same version. The zone row lock and the expected version id
// must let one through. Only the any-nearby-store fee differs, so it is valid under every pricing model.
async function fareChangedTwice() {
  const ad = await makeAdmin(phone());
  const [zoneId, zoneName] = psql(`select id || '|' || name from public.service_zones where slug = 'bogo-city'`).split("|");
  const current = () => psql(`select id from public.zone_fare_config where zone_id = '${zoneId}' order by created_at desc, id desc limit 1`);
  const versions = () => Number(psql(`select count(*) from public.zone_fare_config where zone_id = '${zoneId}'`));
  const expected = current();
  // The function reads the config keys by column name and ignores the row's other columns.
  const original = JSON.parse(psql(`select to_jsonb(c) from public.zone_fare_config as c where id = '${expected}'`));
  const save = (config, note, versionId) => srpc("admin_set_zone_fare", {
    p_admin_id: ad.id, p_zone_id: zoneId, p_config: config, p_note: note, p_expected_version_id: versionId, p_confirm_zone_name: zoneName,
  });
  const before = versions();
  let rs, after, restore;
  try {
    rs = await Promise.all([100, 200].map((add) => save({ ...original, no_store_fee_centavos: original.no_store_fee_centavos + add }, `E2E race: fare change +${add}`, expected)));
    after = versions();
  } finally {
    // Always put the starting fare back, even if a call threw: a retry must not start from a test fare.
    restore = await save(original, "E2E race: restore the fare", current());
  }
  return [
    ["exactly one fare change wins", one(rs), show(rs)],
    ["the loser was told the fare changed", rs.some((r) => !won(r) && r.j?.message === "The fare changed since you opened it. Reload and review again."), show(rs)],
    ["one new fare version", after === before + 1, `${before} -> ${after}`],
    ["starting fare restored", won(restore) || /same as the current fare/.test(restore.j?.message ?? ""), show(restore)],
  ];
}

// ---------------------------------------------------------------------------------------------------
// Runner: one check per race. Only a setup failure (thrown) is retried, once, with new actors.
// ---------------------------------------------------------------------------------------------------
async function race(name, fn) {
  for (let attempt = 1; ; attempt++) {
    let facts, setupFailed = false;
    try { facts = await fn(); } catch (e) { setupFailed = true; facts = [["setup", false, String(e?.message ?? e)]]; }
    const bad = facts.filter(([, ok]) => !ok).map(([label, , detail]) => `${label}: ${detail}`);
    if (setupFailed && attempt === 1) { console.log(`::warning::RETRY ${name} (setup)`, show(bad)); continue; }
    for (const [label, ok] of facts) console.log(`     ${ok ? "+" : "-"} ${label}`);
    check(name, bad.length === 0, show(bad));
    return;
  }
}

await race("two riders confirm one pick", twoRidersOnePick);
await race("one quote used for two errands", oneQuoteTwoErrands);
await race("expired quote refused", expiredQuoteRefused);
await race("receipt submitted twice", receiptTwice);
await race("cancel and settle at once", cancelAndSettle);
await race("top-up approved twice", topupApprovedTwice);
await race("online settle twice at once", onlineSettleTwice);
await race("fare changed twice at once", fareChangedTwice);

const failed = failures();
console.log(failed ? `${failed} FAILED` : "ALL OK");
process.exit(failed ? 1 : 0);
