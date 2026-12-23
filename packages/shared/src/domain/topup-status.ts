import { TopupStatus } from "./credit";

/**
 * How a rider top-up was paid (F6.3, ADR-053). Mirrors `rider_credit_topups.method` (20260104090000):
 * - `gcash_manual` the rider sends GCash and types the reference; ops checks it;
 * - `xendit` Pay with GCash through Xendit; added once Norte confirms the payment with Xendit.
 */
export const TopupMethod = {
  GcashManual: "gcash_manual",
  Xendit: "xendit",
} as const;
export type TopupMethod = (typeof TopupMethod)[keyof typeof TopupMethod];

export function isTopupMethod(value: string): value is TopupMethod {
  return (Object.values(TopupMethod) as string[]).includes(value);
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
      return method === TopupMethod.Xendit ? "Waiting for payment" : "Waiting for approval";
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
