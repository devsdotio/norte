// Pabili, the customer pays the store (customer_paid_seller): ₱800 for a new customer. No cap (the
// rider fronts nothing), no float hold, and the door total is the fees only.
import { makeCustomer, makeReadyRider } from "../lib.mjs";
import { advance, commissionOf, dropoffProof, errand, expect, ledger, order, pickAndAccept, presence, receipt, settleAndCheck, show, sumCredit } from "./errand.mjs";

const GOODS = 80000, RECEIPT = 78000;

export default async function pabiliPayStore({ phones }) {
  const c = await makeCustomer(phones[0]);
  const r = await makeReadyRider(phones[1]);

  // order() fails the step if create_errand_v2 refuses, so reaching the next line = no cap error.
  const e = await order(c, { mode: "customer_paid_seller", goods: GOODS, description: "flow pabili pay store" });
  expect("₱800 pay-the-store order from a new customer has no cap", e.goods_cap_centavos === null && e.estimated_goods_centavos === GOODS, e);

  const credit0 = sumCredit(r.id), reserved0 = presence(r.id).reserved;
  const accepted = await pickAndAccept(c, r, e.id);
  expect("confirmed with no float hold", accepted.status === "confirmed" && accepted.reserved_float_centavos === 0 && presence(r.id).reserved === reserved0, { accepted, presence: presence(r.id) });
  expect("commission still held at accept", show(ledger(e.id)) === show([`hold:${-commissionOf(accepted.delivery_fee_centavos)}`]), ledger(e.id));

  await advance(r, e.id, "purchasing");
  await receipt(r, e.id, RECEIPT);
  expect("no float hold while shopping either", errand(e.id).reserved_float_centavos === 0 && presence(r.id).reserved === reserved0, presence(r.id));
  await dropoffProof(r, e.id);
  const { s, due, e: before } = await settleAndCheck({ r, id: e.id, receiptGoods: RECEIPT, credit0, reserved0 });
  expect("door total excludes the goods", s.goods_centavos === 0 && due === before.delivery_fee_centavos + before.service_fee_centavos, { due, s });
}
