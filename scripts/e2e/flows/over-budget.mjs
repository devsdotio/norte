// F6.5: a ₱100 COD Pabili. A ₱130 receipt is refused (over 110%) until the rider asks and the customer approves
// ₱130; then it goes through and settles at the door with the service fee the request showed.
import { makeCustomer, makeReadyRider, rpc } from "../lib.mjs";
import { advance, dropoffProof, errand, expect, must, order, photo, pickAndAccept, presence, receiptRows, refused, settleAndCheck, submitReceipt, sumCredit } from "./errand.mjs";

const GOODS = 10000, RECEIPT = 13000;

export default async function overBudget({ phones }) {
  const c = await makeCustomer(phones[0]);
  const r = await makeReadyRider(phones[1]);

  const e = await order(c, { goods: GOODS, description: "flow over budget" });
  const credit0 = sumCredit(r.id), reserved0 = presence(r.id).reserved;
  await pickAndAccept(c, r, e.id);
  await advance(r, e.id, "purchasing");
  const path = await photo(r.t, "errand-receipts", e.id, "receipt.png");

  refused("₱110 is the limit: a ₱130 receipt needs the customer's OK", await submitReceipt(r, e.id, path, RECEIPT), /over_budget_needs_approval/);
  expect("nothing recorded by the refused receipt", errand(e.id).status === "purchasing" && receiptRows(e.id) === 0, errand(e.id));

  refused("a total within ₱110 needs no request", await rpc(r.t, "rider_request_budget", { p_errand_id: e.id, p_goods_centavos: 11000 }), /within the budget/);
  const ask = must("rider asks for ₱130", await rpc(r.t, "rider_request_budget", { p_errand_id: e.id, p_goods_centavos: RECEIPT, p_note: "Price went up" })).j;
  expect("the request waits, with the service fee for ₱130", ask.status === "pending" && ask.requested_goods_centavos === RECEIPT && ask.service_fee_centavos >= e.service_fee_centavos, ask);
  refused("the rider can't answer their own request", await rpc(r.t, "customer_answer_budget", { p_request_id: ask.id, p_approve: true }), /not found/);
  const yes = must("customer approves ₱130", await rpc(c.t, "customer_answer_budget", { p_request_id: ask.id, p_approve: true })).j;
  expect("approved", yes.status === "approved", yes);

  must("the ₱130 receipt goes through", await submitReceipt(r, e.id, path, RECEIPT));
  expect("the door charges the service fee the customer saw", errand(e.id).service_fee_centavos === ask.service_fee_centavos,
    { errand: errand(e.id).service_fee_centavos, request: ask.service_fee_centavos });
  await dropoffProof(r, e.id);
  const { s } = await settleAndCheck({ r, id: e.id, receiptGoods: RECEIPT, credit0, reserved0 });
  expect("the customer pays the approved ₱130 for the goods", s.goods_centavos === RECEIPT, s);
}
