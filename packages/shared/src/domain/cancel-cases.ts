/**
 * "To settle" cases (20251204150000): a `rider_fronts_cod` Pabili cancelled after
 * shopping started, so the rider may have paid for goods with their own cash.
 * Ops closes each one with what happened (`admin_resolve_cancel_case`).
 */
export const CancelCaseOutcome = {
  /** Norte (or the customer, through ops) paid the rider back; needs an amount. */
  RiderPaidBack: "rider_paid_back",
  /** The rider kept the goods instead of being paid back. */
  RiderKeptGoods: "rider_kept_goods",
  /** The goods went back to the store and the rider got their cash back. */
  GoodsReturned: "goods_returned",
  /** The rider hadn't bought anything yet. */
  NothingBought: "nothing_bought",
} as const;
export type CancelCaseOutcome = (typeof CancelCaseOutcome)[keyof typeof CancelCaseOutcome];

export const cancelCaseOutcomeLabel: Record<CancelCaseOutcome, string> = {
  [CancelCaseOutcome.RiderPaidBack]: "Rider paid back",
  [CancelCaseOutcome.RiderKeptGoods]: "Rider kept the goods",
  [CancelCaseOutcome.GoodsReturned]: "Goods returned to the store",
  [CancelCaseOutcome.NothingBought]: "Nothing was bought",
};

/** Only "Rider paid back" records an amount (the server enforces the same). */
export function cancelCaseNeedsAmount(outcome: CancelCaseOutcome): boolean {
  return outcome === CancelCaseOutcome.RiderPaidBack;
}

export const CANCEL_CASE_NOTE_MAX_CHARS = 500;
