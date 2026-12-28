import { TopupStatus } from "./credit";

/**
 * How a rider top-up was paid (F6.3, ADR-053 / ADR-066). Mirrors `rider_credit_topups.method` (20260111090000):
 * - `gcash_manual` the rider sends GCash and types the reference; ops checks it;
 * - `paymongo` paid online through PayMongo (GCash, Maya or QR Ph); added once Norte confirms it with PayMongo;
 * - `xendit` the earlier online provider: history only, no new rows.
 */
export const TopupMethod = {
  GcashManual: "gcash_manual",
  Xendit: "xendit",
  Paymongo: "paymongo",
} as const;
export type TopupMethod = (typeof TopupMethod)[keyof typeof TopupMethod];

export function isTopupMethod(value: string): value is TopupMethod {
  return (Object.values(TopupMethod) as string[]).includes(value);
}

/** Paid online through a provider (PayMongo now, Xendit before): credited on the provider's confirmation. */
export function isOnlineTopupMethod(method: TopupMethod): boolean {
  return method !== TopupMethod.GcashManual;
}

export type TopupStatusLabel =
  | "Waiting for payment"
  | "Added"
  | "Expired"
  | "Failed"
  | "Cancelled"
  | "Being checked by Norte"
  | "Waiting for approval"
  | "Not approved";

/** The rider's words for a top-up's status. The only place the app gets them from. */
export function topupStatusLabel(status: TopupStatus, method: TopupMethod): TopupStatusLabel {
  switch (status) {
    case TopupStatus.Pending:
      return isOnlineTopupMethod(method) ? "Waiting for payment" : "Waiting for approval";
    case TopupStatus.Approved:
      return "Added";
    case TopupStatus.Rejected:
      return "Not approved";
    case TopupStatus.Expired:
      return "Expired";
    case TopupStatus.Failed:
      return "Failed";
    case TopupStatus.Cancelled:
      return "Cancelled";
    case TopupStatus.Review:
      return "Being checked by Norte";
  }
}
