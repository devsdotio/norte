// Steps and reads shared by the whole-flow tests (scripts/e2e/flows/*.mjs). Not a flow itself.
//
// Every action goes through a public RPC or the Storage API as the customer, rider or admin would;
// reads use psql (the internal helpers are not executable over HTTP, 20251207090000).
// A failed step is counted with check() and then throws Stop, so the flow ends there instead of
// piling up follow-on failures; run.mjs catches Stop without counting it again.
import { api, bogoPins, check, png, rpc, stack } from "../lib.mjs";

const { psql } = stack();
export const show = (x) => JSON.stringify(x);

export class Stop extends Error {}

/** A step that must succeed (HTTP < 300 unless `ok` says otherwise). */
export function must(name, x, ok = x.status < 300) {
  check(name, ok, show(x));
  if (!ok) throw new Stop(name);
  return x;
}

/** A step that must be refused with a message matching `re`. */
export function refused(name, x, re) {
  const ok = x.status >= 300 && re.test(x.j?.message ?? "");
  check(name, ok, show(x));
  if (!ok) throw new Stop(name);
  return x;
}

/** A plain assertion; flows keep going after it (the end state is still worth checking). */
export const expect = (name, ok, detail) => check(name, ok, typeof detail === "string" ? detail : show(detail));

// ---------------------------------------------------------------------------------------------------
// Reads (psql, as postgres)
// ---------------------------------------------------------------------------------------------------
const json = (sql) => { const t = psql(sql); return t ? JSON.parse(t) : null; };
export const errand = (id) => json(`select row_to_json(e) from public.errands as e where e.id = '${id}'`);
export const settlement = (id) => json(`select row_to_json(s) from public.errand_settlements as s where s.errand_id = '${id}'`);
export const cancelCase = (id) => json(`select row_to_json(c) from public.errand_cancel_cases as c where c.errand_id = '${id}'`);
export const receiptRows = (id) => Number(psql(`select count(*) from public.errand_receipts where errand_id = '${id}'`));
export const sumCredit = (riderId) => Number(psql(`select coalesce(sum(amount_centavos), 0) from public.rider_credit_ledger where rider_id = '${riderId}'`));
export function presence(riderId) {
  const [declared, reserved] = psql(`select declared_cash_centavos || '|' || reserved_float_centavos from public.rider_presence where rider_id = '${riderId}'`).split("|").map(Number);
  return { declared, reserved };
}
/** This errand's credit ledger rows as sorted "entry:amount" strings. */
export const ledger = (id) => psql(`select entry || ':' || amount_centavos from public.rider_credit_ledger where job_kind = 'errand' and job_id = '${id}'`).split("\n").filter(Boolean).sort();

// ---------------------------------------------------------------------------------------------------
// Money rules, recomputed here so the .mjs runs without tsx (CI's database job has no TS runtime)
// ---------------------------------------------------------------------------------------------------
/** Norte's commission rate. Equal to PILOT_PLATFORM_COMMISSION_RATE and to commission_for_delivery_fee in SQL
 * (packages/shared/src/domain/commission-rate.test.ts checks both). The only copy in the e2e scripts. */
export const COMMISSION_RATE = 0.12;
/** commission_for_delivery_fee (20251204160000): round(fee × rate), on the delivery fee only. */
export const commissionOf = (feeCentavos) => Math.round(feeCentavos * COMMISSION_RATE);
/** ceil(goods × 1.1): float_reserve_centavos (20251127160000). */
export const floatFor = (goodsCentavos) => Math.ceil((goodsCentavos * 11) / 10);
/**
 * Cash due at the door. Mirrors doorGoodsCentavos + doorSettlementDueCentavos in
 * packages/shared/src/domain/payments.ts: goods only on a rider_fronts_cod Pabili (the receipt total),
 * plus delivery fee, service fee and tip. rider_settle_errand (20251204190000) computes the same.
 */
export function doorDue(e, receiptGoodsCentavos, tipCentavos = 0) {
  const goods = e.kind === "pabili" && e.settlement_mode === "rider_fronts_cod" ? receiptGoodsCentavos : 0;
  return goods + e.delivery_fee_centavos + (e.service_fee_centavos ?? 0) + tipCentavos;
}

// ---------------------------------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------------------------------
/** quote_delivery from the store pin to the drop-off pin (about 650 m apart, inside bogo-city). */
export async function quote(c, kind, goods) {
  const { store, dropoff } = bogoPins();
  return must(`quote ${kind}`, await rpc(c.t, "quote_delivery", {
    p_zone_slug: "bogo-city", p_kind: kind, p_dropoff_lng: dropoff.lng, p_dropoff_lat: dropoff.lat,
    p_pickup_lng: store.lng, p_pickup_lat: store.lat, p_estimated_goods_centavos: kind === "pabili" ? goods : null,
  })).j;
}

export const orderBody = (quoteId, mode, goods, description) => ({
  p_quote_id: quoteId, p_settlement_mode: mode, p_estimated_goods_centavos: goods,
  p_dropoff_landmark: "Plaza", p_description: description,
});

/** quote_delivery → create_errand_v2. Returns the errand row. */
export async function order(c, { kind = "pabili", mode = "rider_fronts_cod", goods = 0, description }) {
  const q = await quote(c, kind, goods);
  return must(`create ${kind} (${mode})`, await rpc(c.t, "create_errand_v2", orderBody(q.id, mode, goods, description))).j;
}

/**
 * The customer picks the rider and the rider accepts.
 * customer_select_rider, not _v2: the seeded Bogo fare is priced store → drop-off, and _v2 takes a
 * per-rider quote that quote_rider_fees only makes for a rider_store_dropoff fare (20251204100000).
 */
export async function pickAndAccept(c, r, id) {
  must("customer picks the rider", await rpc(c.t, "customer_select_rider", { p_errand_id: id, p_rider_id: r.id }));
  return must("rider accepts", await rpc(r.t, "rider_accept_errand", { p_errand_id: id })).j;
}

export const advance = async (r, id, to) => must(`rider advances to ${to}`, await rpc(r.t, "rider_advance_errand", { p_errand_id: id, p_to_status: to })).j;

/** Storage upload by the rider; the bucket policies need the errand in the right status. */
export async function photo(t, bucket, id, name) {
  const path = `${id}/${name}`;
  must(`upload ${bucket}/${name}`, await api(`/storage/v1/object/${bucket}/${path}`, { token: t, raw: png(7, 64, 64), headers: { "Content-Type": "image/png" } }));
  return path;
}

export const submitReceipt = (r, id, path, goods, confirm) => rpc(r.t, "rider_submit_receipt", {
  p_errand_id: id, p_storage_path: path, p_mime_type: "image/png", p_goods_total_centavos: goods,
  ...(confirm === undefined ? {} : { p_confirm_over_cap: confirm }),
});

/** Receipt photo + rider_submit_receipt (which moves the errand from purchasing to in_transit). */
export async function receipt(r, id, goods) {
  const path = await photo(r.t, "errand-receipts", id, "receipt.png");
  return must(`receipt ₱${goods / 100}`, await submitReceipt(r, id, path, goods)).j;
}

export async function dropoffProof(r, id) {
  const path = await photo(r.t, "job-proofs", id, "dropoff.png");
  must("drop-off proof", await rpc(r.t, "rider_submit_dropoff_proof", { p_errand_id: id, p_storage_path: path, p_mime_type: "image/png" }));
}

/**
 * Settles at the door with exactly the recomputed due: one centavo less must be refused, the exact
 * amount accepted (so the server's due equals ours), then checks the money at the end.
 */
export async function settleAndCheck({ r, id, receiptGoods, credit0, reserved0 }) {
  const e = errand(id);
  const due = doorDue(e, receiptGoods);
  if (due > 0) refused("one centavo under the door total is refused", await rpc(r.t, "rider_settle_errand", { p_errand_id: id, p_cash_collected_centavos: due - 1 }), /below the amount due/);
  must("rider settles the exact door total", await rpc(r.t, "rider_settle_errand", { p_errand_id: id, p_cash_collected_centavos: due }));

  const after = errand(id);
  const s = settlement(id) ?? {};
  const c = commissionOf(e.delivery_fee_centavos);
  const doorGoods = e.kind === "pabili" && e.settlement_mode === "rider_fronts_cod" ? receiptGoods : 0;
  expect("status delivered", after.status === "delivered", after.status);
  expect("settlement: door total = goods at the door + delivery fee + service fee", s.goods_centavos === doorGoods
    && s.delivery_fee_centavos === e.delivery_fee_centavos && s.service_fee_centavos === (e.service_fee_centavos ?? 0)
    && s.tip_centavos === 0 && s.cash_collected_centavos === due && s.change_centavos === 0, { due, s });
  expect("settlement commission = 12% of the delivery fee", s.commission_centavos === c, { c, s });
  // Accept: hold −c. Settle: release +c, commission −c (20251204170000 / 20251204190000).
  const rows = ledger(id), want = [`commission:${-c}`, `hold:${-c}`, `release:${c}`].sort();
  expect("ledger: hold, release and a commission of 12% of the fee", show(rows) === show(want), { rows, want });
  expect("rider credit = pre-accept balance − commission", sumCredit(r.id) === credit0 - c, `${credit0} -> ${sumCredit(r.id)} (c ${c})`);
  const p = presence(r.id);
  expect("float released", after.reserved_float_centavos === 0 && p.reserved === reserved0, `errand ${after.reserved_float_centavos}, rider ${reserved0} -> ${p.reserved}`);
  return { e, due, c, s };
}
