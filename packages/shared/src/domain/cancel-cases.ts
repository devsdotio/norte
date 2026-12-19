/**
 * "To settle" cases (`errand_cancel_cases`). Ops closes each one with what
 * happened (`admin_resolve_cancel_case`). Two kinds:
 * - `goods` (20251204150000): a `rider_fronts_cod` Pabili cancelled after
 *   shopping started, so the rider may have paid for goods with their own cash;
 * - `parcel` (20251225090000): a Padeliver cancelled after "Head to pickup"
 *   (`picking_up` or `in_transit`), so the parcel may be with the rider.
 *   Custody only: no amounts.
 */
export const CancelCaseKind = {
  Goods: "goods",
  Parcel: "parcel",
} as const;
export type CancelCaseKind = (typeof CancelCaseKind)[keyof typeof CancelCaseKind];

/** Outcomes for a `goods` case. */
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

/** Outcomes for a `parcel` case: where the parcel ended up. */
export const ParcelCaseOutcome = {
  /** The rider took the parcel back to the seller. */
  ReturnedToSeller: "parcel_returned_to_seller",
  /** Ops had the parcel brought to the customer after all. */
  Delivered: "parcel_delivered",
  /** The rider never had the parcel. */
  NotPickedUp: "parcel_not_picked_up",
} as const;
export type ParcelCaseOutcome = (typeof ParcelCaseOutcome)[keyof typeof ParcelCaseOutcome];

/** Any outcome `admin_resolve_cancel_case` accepts. */
export type AnyCancelCaseOutcome = CancelCaseOutcome | ParcelCaseOutcome;

export const parcelCaseOutcomeLabel: Record<ParcelCaseOutcome, string> = {
  [ParcelCaseOutcome.ReturnedToSeller]: "Parcel returned to the seller",
  [ParcelCaseOutcome.Delivered]: "Parcel delivered to the customer",
  [ParcelCaseOutcome.NotPickedUp]: "Parcel was never picked up",
};

/** The outcomes ops can choose for a case of this kind (the server checks the same). */
export function cancelCaseOutcomesFor(kind: CancelCaseKind): readonly AnyCancelCaseOutcome[] {
  return kind === CancelCaseKind.Parcel ? Object.values(ParcelCaseOutcome) : Object.values(CancelCaseOutcome);
}

/** Label for an outcome of either kind. */
export function anyCancelCaseOutcomeLabel(outcome: AnyCancelCaseOutcome): string {
  if (outcome in parcelCaseOutcomeLabel) return parcelCaseOutcomeLabel[outcome as ParcelCaseOutcome];
  return cancelCaseOutcomeLabel[outcome as CancelCaseOutcome];
}

/** Only "Rider paid back" records an amount (the server enforces the same). */
export function cancelCaseNeedsAmount(outcome: AnyCancelCaseOutcome): boolean {
  return outcome === CancelCaseOutcome.RiderPaidBack;
}

export const CANCEL_CASE_NOTE_MAX_CHARS = 500;
