// Suspension (admin_set_customer_status, 20251206090000; gate in customer_order_gate, 20251206100000):
// a suspended customer can't order, an errand already confirmed still runs to settlement, and
// reinstating lets them order again.
import { makeCustomer, makeReadyRider, rpc, srpc, stack } from "../lib.mjs";
import { advance, dropoffProof, expect, must, order, orderBody, pickAndAccept, presence, quote, receipt, refused, settleAndCheck, sumCredit } from "./errand.mjs";

const GOODS = 10000, RECEIPT = 9500;
const { psql } = stack();
const status = (id) => psql(`select customer_status from public.profiles where id = '${id}'`);

export default async function suspend({ admin, phones }) {
  const c = await makeCustomer(phones[0]);
  const r = await makeReadyRider(phones[1]);

  const e = await order(c, { goods: GOODS, description: "flow suspend: confirmed before" });
  const credit0 = sumCredit(r.id), reserved0 = presence(r.id).reserved;
  await pickAndAccept(c, r, e.id);

  must("admin suspends the customer", await srpc("admin_set_customer_status", { p_admin_id: admin.id, p_customer_id: c.id, p_status: "suspended", p_reason: "E2E: suspended for the flow test" }));
  expect("customer is suspended", status(c.id) === "suspended", status(c.id));

  const q = await quote(c, "pabili", GOODS);
  refused("a suspended customer's order is refused", await rpc(c.t, "create_errand_v2", orderBody(q.id, "rider_fronts_cod", GOODS, "flow suspend: refused")),
    /^Your account is on hold\. Contact Norte support\.$/);
  expect("the refused order made no errand", psql(`select count(*) from public.errands where quote_id = '${q.id}'`) === "0", "errand made");

  // The errand confirmed before the suspension runs to the end.
  await advance(r, e.id, "purchasing");
  await receipt(r, e.id, RECEIPT);
  await dropoffProof(r, e.id);
  await settleAndCheck({ r, id: e.id, receiptGoods: RECEIPT, credit0, reserved0 });

  must("admin reinstates the customer", await srpc("admin_set_customer_status", { p_admin_id: admin.id, p_customer_id: c.id, p_status: "active", p_reason: "E2E: reinstated after review" }));
  expect("customer is active again", status(c.id) === "active", status(c.id));
  const again = await order(c, { goods: GOODS, description: "flow suspend: after reinstating" });
  expect("ordering works again", again.status === "awaiting_rider", again);
}
