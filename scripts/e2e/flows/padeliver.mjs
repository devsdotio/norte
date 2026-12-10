// Padeliver: pickup → drop-off. No goods, no service fee, no float: the door total is the delivery fee.
import { makeCustomer, makeReadyRider } from "../lib.mjs";
import { advance, dropoffProof, expect, order, pickAndAccept, presence, settleAndCheck, sumCredit } from "./errand.mjs";

export default async function padeliver({ phones }) {
  const c = await makeCustomer(phones[0]);
  const r = await makeReadyRider(phones[1]);

  const e = await order(c, { kind: "padeliver", mode: "customer_paid_seller", goods: 0, description: "flow padeliver" });
  expect("Padeliver carries no goods and no service fee", e.estimated_goods_centavos === 0 && e.service_fee_centavos === 0 && e.goods_cap_centavos === null, e);

  const credit0 = sumCredit(r.id), reserved0 = presence(r.id).reserved;
  const accepted = await pickAndAccept(c, r, e.id);
  expect("confirmed with no float hold", accepted.status === "confirmed" && accepted.reserved_float_centavos === 0 && presence(r.id).reserved === reserved0, accepted);

  await advance(r, e.id, "picking_up");
  await advance(r, e.id, "in_transit");
  await dropoffProof(r, e.id);
  const { s, due, e: before } = await settleAndCheck({ r, id: e.id, receiptGoods: 0, credit0, reserved0 });
  expect("door total is the delivery fee only", due === before.delivery_fee_centavos && s.goods_centavos === 0 && s.service_fee_centavos === 0 && s.receipt_id === null, { due, s });
}
