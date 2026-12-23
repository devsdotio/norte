import {
  canGoOnlineWithCredit,
  creditEntryLabel,
  topupStatusLabel,
  type CreditEntry,
  type TopupMethod,
  type TopupStatus,
} from "@norte/shared";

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

/** Pesos typed by the rider → centavos; NaN when it isn't an amount. */
export function topupAmountCentavos(input: string): number {
  const cleaned = input.replace(/[₱,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return Number.NaN;
  return Math.round(Number.parseFloat(cleaned) * 100);
}
