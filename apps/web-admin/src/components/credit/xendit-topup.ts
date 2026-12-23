import type { TopupStatus, UiTone } from "@norte/shared";

/**
 * Whether ops can credit a Xendit top-up in review as it is. Mirrors `admin_resolve_topup_review`
 * (20260104100000): there must be a paid amount, in PHP, and the flag must not be a reference mismatch. Anything
 * else is closed with a note and corrected with a credit adjustment.
 */
export function canCreditReview(row: {
  paidAmountCentavos: number | null;
  paidCurrency: string | null;
  flag: string | null;
}): boolean {
  return row.paidAmountCentavos !== null && row.paidCurrency === "PHP" && !(row.flag ?? "").includes("reference_id");
}

/** Badge tone for a top-up status in the admin tables. */
export function topupStatusTone(status: TopupStatus): UiTone {
  switch (status) {
    case "approved":
      return "success";
    case "review":
      return "warning";
    case "pending":
      return "info";
    case "rejected":
    case "failed":
      return "danger";
    case "expired":
    case "cancelled":
      return "neutral";
  }
}
