// F5.2: rider A accepts a COD Pabili and gives it back; the customer can't pick A again, picks rider B, who shops,
// delivers and settles. A ends with all their float and credit back; B is held and charged on their own.
import { makeCustomer, makeReadyRider, rpc, stack } from "../lib.mjs";
import { advance, commissionOf, doorDue, dropoffProof, errand, expect, floatFor, must, order, pickAndAccept, presence, receipt, refused, show, sumCredit } from "./errand.mjs";

const GOODS = 20000, RECEIPT = 18000;
const { psql } = stack();
/** This errand's credit rows for one rider, as sorted "entry:amount" strings. */
const ledgerOf = (id, riderId) => psql(`select entry || ':' || amount_centavos from public.rider_credit_ledger
  where job_kind = 'errand' and job_id = '${id}' and rider_id = '${riderId}'`).split("\n").filter(Boolean).sort();

export default async function riderRelease({ phones }) {
  const c = await makeCustomer(phones[0]);
  const a = await makeReadyRider(phones[1]);
  const b = await makeReadyRider(phones[2]);

  const e = await order(c, { goods: GOODS, description: "flow rider release" });
  const creditA0 = sumCredit(a.id), reservedA0 = presence(a.id).reserved;
  const creditB0 = sumCredit(b.id), reservedB0 = presence(b.id).reserved;
  const hold = commissionOf(e.delivery_fee_centavos);

  await pickAndAccept(c, a, e.id);
  expect("rider A holds the float and the commission", presence(a.id).reserved === reservedA0 + floatFor(GOODS) && sumCredit(a.id) === creditA0 - hold,
    { presence: presence(a.id), credit: sumCredit(a.id) });

  refused("the customer can't give the rider's job back", await rpc(c.t, "rider_release_errand", { p_errand_id: e.id, p_reason: "vehicle" }), /not found/);
  must("rider A gives it back", await rpc(a.t, "rider_release_errand", { p_errand_id: e.id, p_reason: "vehicle" }));
  const back = errand(e.id);
  expect("the errand waits for a rider, nothing reserved", back.status === "awaiting_rider" && back.rider_id === null && back.reserved_float_centavos === 0, back);
  expect("rider A's float and credit are back", presence(a.id).reserved === reservedA0 && sumCredit(a.id) === creditA0,
    { presence: presence(a.id), credit: sumCredit(a.id) });

  refused("rider A can't be picked again for it", await rpc(c.t, "customer_select_rider", { p_errand_id: e.id, p_rider_id: a.id }), /gave this errand back/);
  await pickAndAccept(c, b, e.id);
  await advance(b, e.id, "purchasing");
  refused("rider B can't give it back while shopping", await rpc(b.t, "rider_release_errand", { p_errand_id: e.id, p_reason: "other" }), /can't be given back/);
  await receipt(b, e.id, RECEIPT);
  await dropoffProof(b, e.id);
  const due = doorDue(errand(e.id), RECEIPT);
  must("rider B settles the door total", await rpc(b.t, "rider_settle_errand", { p_errand_id: e.id, p_cash_collected_centavos: due }));

  expect("delivered", errand(e.id).status === "delivered", errand(e.id).status);
  expect("ledger for A: hold and release only", show(ledgerOf(e.id, a.id)) === show([`hold:${-hold}`, `release:${hold}`].sort()), ledgerOf(e.id, a.id));
  expect("ledger for B: hold, release and commission", show(ledgerOf(e.id, b.id)) === show([`commission:${-hold}`, `hold:${-hold}`, `release:${hold}`].sort()),
    ledgerOf(e.id, b.id));
  expect("rider A's credit unchanged, B paid the commission", sumCredit(a.id) === creditA0 && sumCredit(b.id) === creditB0 - hold,
    { a: sumCredit(a.id), b: sumCredit(b.id) });
  expect("both riders' float free", presence(a.id).reserved === reservedA0 && presence(b.id).reserved === reservedB0,
    { a: presence(a.id), b: presence(b.id) });
}
