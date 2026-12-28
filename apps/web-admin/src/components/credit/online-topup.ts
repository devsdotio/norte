import type { TopupStatus, UiTone } from "@norte/shared";

/**
 * Whether ops can credit a PayMongo top-up in review as it is. Mirrors `admin_resolve_topup_review`
 * (20260111090000): there must be a paid amount, in PHP, and the flag must not be a reference mismatch or a
 * refund. Anything
 * else is closed with a note and corrected with a credit adjustment.
 */
export function canCreditReview(row: {
  paidAmountCentavos: number | null;
  paidCurrency: string | null;
  flag: string | null;
}): boolean {
  const flag = row.flag ?? "";
  return row.paidAmountCentavos !== null && row.paidCurrency === "PHP" && !flag.includes("reference_id") && !flag.startsWith("refunded");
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
