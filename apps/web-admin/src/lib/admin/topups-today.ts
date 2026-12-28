import { manilaDay } from "./dashboard-series";

/** A top-up row as the dashboard reads it (approved rows only). */
export type TopupTodayDbRow = {
  method: string;
  status: string;
  amount_centavos: number;
  paid_amount_centavos: number | null;
  fee_centavos: number | null;
  paid_at: string | null;
  reviewed_at: string | null;
};

export type TopupsToday = {
  onlineCentavos: number;
  onlineFeesCentavos: number;
  onlineCount: number;
  manualCentavos: number;
  manualCount: number;
};

/**
 * Credit bought today (Bogo day, Asia/Manila), F6.3:
 * - PayMongo: approved PayMongo rows paid today, at the amount credited (the paid amount), with PayMongo's fees (Norte's cost);
 * - manual: approved manual GCash rows reviewed today.
 */
export function topupsToday(rows: readonly TopupTodayDbRow[], now: Date): TopupsToday {
  const today = manilaDay(now);
  const isToday = (iso: string | null) => iso !== null && manilaDay(new Date(iso)) === today;
  const totals: TopupsToday = { onlineCentavos: 0, onlineFeesCentavos: 0, onlineCount: 0, manualCentavos: 0, manualCount: 0 };

  for (const row of rows) {
    if (row.status !== "approved") continue;
    if (row.method !== "gcash_manual" && isToday(row.paid_at)) {
      totals.onlineCentavos += Number(row.paid_amount_centavos ?? row.amount_centavos);
      totals.onlineFeesCentavos += Number(row.fee_centavos ?? 0);
      totals.onlineCount += 1;
    } else if (row.method === "gcash_manual" && isToday(row.reviewed_at)) {
      totals.manualCentavos += Number(row.amount_centavos);
      totals.manualCount += 1;
    }
  }
  return totals;
}
