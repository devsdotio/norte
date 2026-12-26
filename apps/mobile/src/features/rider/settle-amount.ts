import { doorGoodsCentavos, doorSettlementDueCentavos, type RequestKind, type SettlementMode } from "@norte/shared";

/** The receipt total as the Jobs screen has it: read, still loading (no entry), or the lookup failed. */
export type ReceiptTotal = number | "error" | undefined;

/** What the rider collects at the door, or why it isn't known yet. */
export type SettleAmount =
  | { known: true; goodsCentavos: number; dueCentavos: number }
  | { known: false; reason: "loading" | "error" };

/**
 * F2.6 — the door amount on the settle step. On a rider-fronted Pabili the goods are part of it, so until the
 * receipt total is read the amount is unknown: never fees alone, which would have the rider collect too little.
 * Other jobs don't collect goods and need no receipt.
 */
export function settleAmount(job: {
  kind: RequestKind;
  settlementMode: SettlementMode;
  deliveryFeeCentavos: number;
  serviceFeeCentavos: number;
  receiptTotal: ReceiptTotal;
  /** F9.1: the customer's voucher, from `rider_errand_discount`; Norte adds it to the rider's credit. Unknown → no amount. */
  discountCentavos?: number | "error" | "loading";
}): SettleAmount {
  if (job.discountCentavos === "error" || job.discountCentavos === "loading") {
    return { known: false, reason: job.discountCentavos };
  }
  const needsReceipt = doorGoodsCentavos({ kind: job.kind, settlementMode: job.settlementMode, goodsCentavos: 1 }) > 0;
  if (needsReceipt && typeof job.receiptTotal !== "number") {
    return { known: false, reason: job.receiptTotal === "error" ? "error" : "loading" };
  }
  const goodsCentavos = doorGoodsCentavos({
    kind: job.kind,
    settlementMode: job.settlementMode,
    goodsCentavos: typeof job.receiptTotal === "number" ? job.receiptTotal : 0,
  });
  return {
    known: true,
    goodsCentavos,
    dueCentavos: doorSettlementDueCentavos({
      goodsCentavos,
      deliveryFeeCentavos: job.deliveryFeeCentavos - Math.min(job.discountCentavos ?? 0, job.deliveryFeeCentavos),
      serviceFeeCentavos: job.serviceFeeCentavos,
    }),
  };
}
