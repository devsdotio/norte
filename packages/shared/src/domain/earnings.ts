/**
 * What a rider earned (F6.4), from `errand_settlements`. Goods are not earnings: that money only passes through the
 * rider. The Philippines is UTC+8 all year (no daylight saving), so a fixed offset is exact.
 */

export type SettlementAmounts = {
  deliveryFeeCentavos: number;
  serviceFeeCentavos: number;
  tipCentavos: number;
  commissionCentavos: number;
};

export type EarningsTotal = { earnedCentavos: number; jobs: number };
export type EarningsSummary = { today: EarningsTotal; week: EarningsTotal };

const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Delivery fee + service fee + tip − Norte's commission. */
export function riderEarnedCentavos(row: SettlementAmounts): number {
  return row.deliveryFeeCentavos + row.serviceFeeCentavos + row.tipCentavos - row.commissionCentavos;
}

/** Midnight in Manila at the start of the day `now` falls in. */
export function manilaDayStart(now: Date): Date {
  const local = now.getTime() + MANILA_OFFSET_MS;
  return new Date(Math.floor(local / DAY_MS) * DAY_MS - MANILA_OFFSET_MS);
}

/** Midnight in Manila on the Monday of the week `now` falls in. */
export function manilaWeekStart(now: Date): Date {
  const day = manilaDayStart(now).getTime();
  // Sunday = 0 in UTC terms of the local date; Monday-based: Monday = 0.
  const weekday = (new Date(day + MANILA_OFFSET_MS).getUTCDay() + 6) % 7;
  return new Date(day - weekday * DAY_MS);
}

export function summarizeEarnings(
  rows: readonly (SettlementAmounts & { createdAt: string })[],
  now: Date,
): EarningsSummary {
  const day = manilaDayStart(now).getTime();
  const week = manilaWeekStart(now).getTime();
  const total = (from: number): EarningsTotal => {
    const inRange = rows.filter((row) => Date.parse(row.createdAt) >= from);
    return {
      earnedCentavos: inRange.reduce((sum, row) => sum + riderEarnedCentavos(row), 0),
      jobs: inRange.length,
    };
  };
  return { today: total(day), week: total(week) };
}
