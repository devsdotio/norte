// Pabili, rider fronts the cash (COD): ₱250 budget for a new customer, ₱240 receipt, settled at the door.
import { makeCustomer, makeReadyRider, rpc } from "../lib.mjs";
import { advance, commissionOf, dropoffProof, expect, floatFor, ledger, must, order, pickAndAccept, presence, receipt, settleAndCheck, show, sumCredit } from "./errand.mjs";

const GOODS = 25000, RECEIPT = 24000, NEW_CUSTOMER_CAP = 30000, FEE = 5500;

export default async function pabiliCod({ phones }) {
  const c = await makeCustomer(phones[0]);
  const r = await makeReadyRider(phones[1]);

  const e = await order(c, { goods: GOODS, description: "flow pabili cod" });
  expect("₱250 COD under the new-customer cap, cap recorded", e.goods_cap_centavos === NEW_CUSTOMER_CAP, e);
  expect("Bogo delivery fee is ₱55", e.delivery_fee_centavos === FEE, e.delivery_fee_centavos);
  // Why the flows pick with customer_select_rider and not _v2: the seeded fare is store → drop-off.
  // A plain check, not a Stop: if a rider-basis fare appears this only fails here, the flow still runs.
  const riderFees = await rpc(c.t, "quote_rider_fees", { p_errand_id: e.id });
  expect("per-rider fees only exist for a rider-basis fare", riderFees.status >= 300 && /does not depend on the rider/.test(riderFees.j?.message ?? ""), riderFees);

  const credit0 = sumCredit(r.id), reserved0 = presence(r.id).reserved; // before the accept-time hold
  const accepted = await pickAndAccept(c, r, e.id);
  expect("confirmed with a float hold of ceil(₱250 × 1.1)", accepted.status === "confirmed" && accepted.reserved_float_centavos === floatFor(GOODS)
    && presence(r.id).reserved === reserved0 + floatFor(GOODS), { accepted, presence: presence(r.id) });
  expect("commission held at accept", show(ledger(e.id)) === show([`hold:${-commissionOf(FEE)}`]), ledger(e.id));

  await advance(r, e.id, "purchasing");
  const inTransit = await receipt(r, e.id, RECEIPT);
  must("receipt moves the errand to in_transit", { status: 200, j: inTransit.status }, inTransit.status === "in_transit");
  await dropoffProof(r, e.id);
  const { s } = await settleAndCheck({ r, id: e.id, receiptGoods: RECEIPT, credit0, reserved0 });
  expect("goods collected at the door are the receipt total (₱240), not the budget", s.goods_centavos === RECEIPT, s);
  expect("commission is ₱6.60 (12% of ₱55)", s.commission_centavos === 660, s);
}
