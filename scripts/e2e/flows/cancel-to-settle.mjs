// Cancelled by ops after the receipt (riders can't cancel, 20251222090000): the rider's fronted cash becomes an open "to settle" case; ops settles
// it as the customer's fault (a no-show), and the customer's track record shows one no-show.
import { makeCustomer, makeReadyRider, rpc, srpc, stack } from "../lib.mjs";
import { advance, cancelCase, commissionOf, errand, expect, ledger, must, order, pickAndAccept, presence, receipt, refused, show, sumCredit } from "./errand.mjs";

const GOODS = 10000, RECEIPT = 9000;
const { psql } = stack();
/** customer_track_record is internal (no HTTP grant), so read it as postgres. */
const noShows = (customerId) => Number(psql(`select at_fault_cancel_count from public.customer_track_record('${customerId}')`));

export default async function cancelToSettle({ admin, phones }) {
  const c = await makeCustomer(phones[0]);
  const r = await makeReadyRider(phones[1]);

  const e = await order(c, { goods: GOODS, description: "flow cancel to settle" });
  const credit0 = sumCredit(r.id), reserved0 = presence(r.id).reserved;
  await pickAndAccept(c, r, e.id);
  await advance(r, e.id, "purchasing");
  await receipt(r, e.id, RECEIPT);
  const declared0 = presence(r.id).declared;

  refused("the customer can't cancel once the rider has shopped", await rpc(c.t, "cancel_active_errand", { p_errand_id: e.id }), /already started/);
  refused("the rider can't cancel after the receipt", await rpc(r.t, "cancel_active_errand", { p_errand_id: e.id }), /contact Norte/);
  must("ops cancels after the receipt", await srpc("admin_cancel_errand", {
    p_admin_id: admin.id, p_errand_id: e.id, p_note: "E2E: the rider asked ops to cancel",
  }));

  const after = errand(e.id);
  const k = must("a cancel case was written", { status: 200, j: cancelCase(e.id) }, cancelCase(e.id) !== null).j;
  expect("errand cancelled", after.status === "cancelled", after.status);
  expect("an open cancel case for the receipt total", k?.status === "open" && k.cancelled_from === "in_transit" && k.rider_id === r.id && k.customer_id === c.id
    && k.receipt_goods_centavos === RECEIPT && k.budget_goods_centavos === GOODS && k.assumed_spent_centavos === RECEIPT && k.customer_at_fault === null, k);
  // release_errand_float_on_cancel (20251204150000): float released, declared cash down by what was spent.
  const p = presence(r.id);
  expect("float released, declared cash down by the receipt total", after.reserved_float_centavos === 0 && p.reserved === reserved0
    && p.declared === Math.max(declared0 - RECEIPT, p.reserved), { declared0, p });
  // Accept: hold −c. Cancel: release +c only, no commission (nothing was delivered).
  const c1 = commissionOf(after.delivery_fee_centavos);
  expect("ledger: hold released, no commission", show(ledger(e.id)) === show([`hold:${-c1}`, `release:${c1}`].sort()), ledger(e.id));
  expect("rider credit back to the pre-accept balance", sumCredit(r.id) === credit0, `${credit0} -> ${sumCredit(r.id)}`);
  expect("no no-shows before ops decides", noShows(c.id) === 0, String(noShows(c.id)));

  const resolved = must("admin settles the case as the customer's fault", await srpc("admin_resolve_cancel_case", {
    p_admin_id: admin.id, p_case_id: k.id, p_outcome: "rider_kept_goods", p_paid_back_centavos: null,
    p_note: "E2E: customer did not answer at the door", p_customer_at_fault: true,
  })).j;
  expect("case resolved, customer at fault", resolved.status === "resolved" && resolved.customer_at_fault === true && resolved.resolved_by === admin.id, resolved);
  expect("customer_track_record shows 1 no-show", noShows(c.id) === 1, String(noShows(c.id)));
  // The same count through the two HTTP read paths: ops' customer list and the errand's rider.
  const listed = must("admin_customers", await srpc("admin_customers", { p_admin_id: admin.id })).j.find((x) => x.id === c.id);
  expect("admin customer list shows 1 no-show", listed?.at_fault_cancel_count === 1, listed);
  const seen = must("rider_errand_customer", await rpc(r.t, "rider_errand_customer", { p_errand_id: e.id })).j[0];
  expect("the errand's rider sees 1 no-show", seen?.at_fault_cancel_count === 1, seen);
}
