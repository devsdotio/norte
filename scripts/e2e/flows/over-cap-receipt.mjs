// A new customer's ₱300-cap COD errand: a ₱350 receipt needs the rider's confirmation
// (rider_submit_receipt, 20251206110000), then settles with the ₱350 the rider actually fronted.
import { makeCustomer, makeReadyRider, rpc } from "../lib.mjs";
import { advance, dropoffProof, errand, expect, must, order, photo, pickAndAccept, presence, receiptRows, settleAndCheck, submitReceipt, sumCredit } from "./errand.mjs";

const GOODS = 30000, CAP = 30000, RECEIPT = 35000;

export default async function overCapReceipt({ phones }) {
  const c = await makeCustomer(phones[0]);
  const r = await makeReadyRider(phones[1]);

  const e = await order(c, { goods: GOODS, description: "flow over-cap receipt" });
  expect("errand records the ₱300 new-customer cap", e.goods_cap_centavos === CAP, e);

  const credit0 = sumCredit(r.id), reserved0 = presence(r.id).reserved;
  await pickAndAccept(c, r, e.id);
  await advance(r, e.id, "purchasing");
  const path = await photo(r.t, "errand-receipts", e.id, "receipt.png");

  const plain = await submitReceipt(r, e.id, path, RECEIPT);
  must("₱350 receipt without confirmation refused with over_new_customer_cap", plain, plain.status >= 300 && plain.j?.message === "over_new_customer_cap");
  const still = errand(e.id);
  expect("nothing recorded by the refused receipt", still.status === "purchasing" && still.receipt_over_cap_confirmed_at === null && receiptRows(e.id) === 0, still);

  // F6.5 (20251218090000): ₱350 is above 110% of the ₱300 budget, so the customer approves it first.
  const ask = must("rider asks the customer for ₱350", await rpc(r.t, "rider_request_budget", { p_errand_id: e.id, p_goods_centavos: RECEIPT })).j;
  must("customer approves ₱350", await rpc(c.t, "customer_answer_budget", { p_request_id: ask.id, p_approve: true }));

  const confirmed = must("₱350 receipt with p_confirm_over_cap = true accepted", await submitReceipt(r, e.id, path, RECEIPT, true)).j;
  expect("in transit with receipt_over_cap_confirmed_at set", confirmed.status === "in_transit" && confirmed.receipt_over_cap_confirmed_at !== null && receiptRows(e.id) === 1, confirmed);

  await dropoffProof(r, e.id);
  const { s } = await settleAndCheck({ r, id: e.id, receiptGoods: RECEIPT, credit0, reserved0 });
  expect("the customer pays the confirmed ₱350 at the door", s.goods_centavos === RECEIPT, s);
}
