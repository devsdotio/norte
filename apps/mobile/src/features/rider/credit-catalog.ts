import {
  canGoOnlineWithCredit,
  creditEntryLabel,
  topupStatusLabel,
  type CreditEntry,
  type TopupMethod,
  type TopupStatus,
} from "@norte/shared";

import type { IconName } from "../../components/kit/Icon";
import { pesoFromCentavos } from "../shared/money";

type Summary = {
  availableCentavos: number;
  heldCentavos: number;
  minOnlineCentavos: number;
  pendingTopupCentavos: number;
};

/** True when the rider can't go online until they top up. */
export function needsCreditToGoOnline(summary: Summary): boolean {
  return !canGoOnlineWithCredit(summary.availableCentavos, summary.minOnlineCentavos);
}

/** The line under the balance on Home: what's held and what's waiting. */
export function creditSummaryDetail(summary: Summary): string {
  const parts = ["Available"];
  if (summary.heldCentavos > 0) parts.push(`${pesoFromCentavos(summary.heldCentavos)} held for jobs`);
  if (summary.pendingTopupCentavos > 0) {
    parts.push(`${pesoFromCentavos(summary.pendingTopupCentavos)} waiting for approval`);
  }
  return parts.join(" · ");
}

/** One credit history row: a label, and the amount with its sign. */
export function creditHistoryLine(row: { entry: CreditEntry; amountCentavos: number; reason: string | null }): {
  label: string;
  amount: string;
  detail: string | null;
} {
  const sign = row.amountCentavos > 0 ? "+" : "−";
  return {
    label: creditEntryLabel[row.entry],
    amount: `${sign}${pesoFromCentavos(Math.abs(row.amountCentavos))}`,
    detail: row.reason,
  };
}

/** Top-up status words (shared `topupStatusLabel`, F6.3) and pill tone for the rider. */
export function topupStatusForRider(
  status: TopupStatus,
  method: TopupMethod = "gcash_manual",
): { label: string; tone: "muted" | "blue" | "danger" } {
  const label = topupStatusLabel(status, method);
  switch (status) {
    case "approved":
      return { label, tone: "blue" };
    case "rejected":
    case "failed":
      return { label, tone: "danger" };
    default:
      return { label, tone: "muted" };
  }
}

export const topupStatusIcon: Record<TopupStatus, IconName> = {
  pending: "time-outline",
  approved: "checkmark-circle",
  rejected: "close-circle",
  expired: "hourglass-outline",
  failed: "alert-circle",
  cancelled: "ban-outline",
  review: "search-outline",
};

export const topupMethodLabel: Record<TopupMethod, string> = {
  paymongo: "Paid online",
  xendit: "Paid online",
  gcash_manual: "GCash you sent",
};

export const creditEntryIcon: Record<CreditEntry, IconName> = {
  topup: "add-circle-outline",
  hold: "lock-closed-outline",
  release: "lock-open-outline",
  commission: "receipt-outline",
  adjustment: "create-outline",
  promo: "pricetag-outline",
};

/** What a credit change means (docs/PAYMENTS.md → Rider commission credit). */
export const creditEntryExplained: Record<CreditEntry, string> = {
  topup: "A top-up was added to your credit.",
  hold: "Set aside when you accepted a job, to cover Norte's commission.",
  release: "The amount held for a job came back to your credit. If you delivered it, the commission is taken separately.",
  commission: "Norte's commission for a job you delivered.",
  adjustment: "Norte changed your credit by hand.",
  promo: "The customer used a voucher, so Norte paid you that part as credit.",
};

/** Top-ups the rider or Norte still has to finish: the count on the Top-ups tab. */
export function openTopupCount(topups: readonly { status: TopupStatus }[]): number {
  return topups.filter((t) => t.status === "pending" || t.status === "review").length;
}

export function creditShortDate(iso: string): string {
  return new Date(iso).toLocaleString("en-PH", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/** Pesos typed by the rider → centavos; NaN when it isn't an amount. */
export function topupAmountCentavos(input: string): number {
  const cleaned = input.replace(/[₱,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return Number.NaN;
  return Math.round(Number.parseFloat(cleaned) * 100);
}
