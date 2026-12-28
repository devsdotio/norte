import { commissionOnDeliveryCentavos } from "./payments";

/**
 * Rider commission credit (ADR-028, F6.3 / F6.4 / F7.6). Mirrors
 * `public.rider_credit_ledger` and its RPCs.
 *
 * The ledger is append-only and the balance is the **sum of every row**:
 * - `topup` (+) an approved GCash top-up;
 * - `hold` (−) the job's commission, taken when the rider accepts;
 * - `release` (+) undoes that job's hold, on cancel or at delivery;
 * - `commission` (−) the charge, written at delivery right after the release;
 * - `adjustment` (±) an ops correction with a reason.
 * One hold and at most one release per job, so a hold is open until its release.
 */
export const CreditEntry = {
  Topup: "topup",
  Hold: "hold",
  Release: "release",
  Commission: "commission",
  Adjustment: "adjustment",
  /** F9.1 (ADR-039): Norte pays the rider a customer voucher (+), once per job, at delivery. */
  Promo: "promo",
} as const;
export type CreditEntry = (typeof CreditEntry)[keyof typeof CreditEntry];

export const creditEntryLabel: Record<CreditEntry, string> = {
  [CreditEntry.Topup]: "Top-up",
  [CreditEntry.Hold]: "Held for a job",
  [CreditEntry.Release]: "Hold released",
  [CreditEntry.Commission]: "Norte commission",
  [CreditEntry.Adjustment]: "Adjustment by Norte",
  [CreditEntry.Promo]: "Customer voucher, paid by Norte",
};

/**
 * Mirrors `rider_credit_topups.status` (20260104090000). A manual GCash reference top-up is only ever
 * pending / approved / rejected; an online one (PayMongo) can also end expired, failed, cancelled or in review.
 * Rider-facing words: `topupStatusLabel(status, method)` in `topup-status.ts`.
 */
export const TopupStatus = {
  Pending: "pending",
  Approved: "approved",
  Rejected: "rejected",
  Expired: "expired",
  Failed: "failed",
  Cancelled: "cancelled",
  Review: "review",
} as const;
export type TopupStatus = (typeof TopupStatus)[keyof typeof TopupStatus];

/** Ops words for a top-up status (web-admin). */
export const topupStatusAdminLabel: Record<TopupStatus, string> = {
  [TopupStatus.Pending]: "Waiting for approval",
  [TopupStatus.Approved]: "Approved",
  [TopupStatus.Rejected]: "Rejected",
  [TopupStatus.Expired]: "Expired",
  [TopupStatus.Failed]: "Failed",
  [TopupStatus.Cancelled]: "Cancelled",
  [TopupStatus.Review]: "Needs attention",
};

export function isTopupStatus(value: string): value is TopupStatus {
  return (Object.values(TopupStatus) as string[]).includes(value);
}

export function isCreditEntry(value: string): value is CreditEntry {
  return (Object.values(CreditEntry) as string[]).includes(value);
}

/** Available credit: the sum of the rider's ledger rows (holds are already negative). */
export function creditBalanceCentavos(entries: readonly { amountCentavos: number }[]): number {
  return entries.reduce((sum, entry) => sum + entry.amountCentavos, 0);
}

/** The commission held when a rider accepts a job with this delivery fee. */
export function creditHoldForDeliveryFee(deliveryFeeCentavos: number): number {
  return commissionOnDeliveryCentavos(deliveryFeeCentavos);
}

/** Mirrors the credit check in `rider_set_online`. */
export function canGoOnlineWithCredit(availableCentavos: number, minCentavos: number): boolean {
  return availableCentavos >= minCentavos;
}

/** Mirrors the credit check in the rider list, `customer_select_rider*` and `rider_accept_errand`. */
export function creditCoversJob(availableCentavos: number, deliveryFeeCentavos: number): boolean {
  return availableCentavos >= creditHoldForDeliveryFee(deliveryFeeCentavos);
}

/**
 * A GCash reference number as the rider types it: spaces and dashes removed.
 * GCash prints 13 digits; 10–16 are accepted so other wallets' formats fit.
 */
export function normalizeGcashReference(input: string): string {
  return input.replace(/[\s-]/g, "");
}

export function isValidGcashReference(input: string): boolean {
  return /^\d{10,16}$/.test(normalizeGcashReference(input));
}

export type TopupLimits = { minCentavos: number; maxCentavos: number };

/** Why a top-up request can't be sent, or null when it can. Mirrors `rider_request_topup`. */
export function topupRequestProblem(
  amountCentavos: number,
  reference: string,
  limits: TopupLimits,
): string | null {
  if (!Number.isInteger(amountCentavos) || amountCentavos <= 0) return "Enter the amount you sent.";
  if (amountCentavos < limits.minCentavos) {
    return `Top up at least ₱${(limits.minCentavos / 100).toLocaleString("en-PH")}.`;
  }
  if (amountCentavos > limits.maxCentavos) {
    return `Top up at most ₱${(limits.maxCentavos / 100).toLocaleString("en-PH")} at a time.`;
  }
  if (!isValidGcashReference(reference)) return "Enter the reference number from your GCash receipt.";
  return null;
}

/** Ops credit adjustments and top-up rejections need a reason this long (matches the SQL). */
export const CREDIT_REASON_MIN_CHARS = 10;
export const CREDIT_REASON_MAX_CHARS = 500;
/** Largest single credit adjustment ops can make, either way (₱10,000; matches the SQL). */
export const CREDIT_ADJUST_MAX_CENTAVOS = 1_000_000;

/** What is wrong with an ops credit adjustment, or null. Amount is signed (+ adds, − takes off). */
export function creditAdjustmentProblem(amountCentavos: number, reason: string): string | null {
  if (!Number.isInteger(amountCentavos) || amountCentavos === 0) return "Enter an amount to add or take off.";
  if (Math.abs(amountCentavos) > CREDIT_ADJUST_MAX_CENTAVOS) return "Adjust at most ₱10,000 at a time.";
  const length = reason.trim().length;
  if (length < CREDIT_REASON_MIN_CHARS) return `Give a reason of at least ${CREDIT_REASON_MIN_CHARS} characters.`;
  if (length > CREDIT_REASON_MAX_CHARS) return `Keep the reason under ${CREDIT_REASON_MAX_CHARS} characters.`;
  return null;
}
