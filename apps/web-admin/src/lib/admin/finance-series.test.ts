import type { FinanceMonth } from "@norte/shared";
import { describe, expect, it } from "vitest";

import {
  buildChartSeries,
  buildDailyFinanceSeries,
  computeNiceAxis,
  formatFullDay,
  formatShortDay,
  monthEndDate,
  percentDelta,
  shiftDay,
} from "./finance-series";

function makeMonth(month: string, commissionCentavos: number, voucherCentavos = 0): FinanceMonth {
  return {
    month,
    commissionCentavos,
    voucherCentavos,
    providerFeeCentavos: 0,
    providerFeesMissing: 0,
    adjustmentCentavos: 0,
    riderCreditHeldCentavos: 0,
    expenses: {},
    delivered: 0,
    activeCustomers: 0,
    newCustomers: 0,
    activeRiders: 0,
  };
}

describe("finance-series (F7.9 chart)", () => {
  it("computes monthEndDate across leap, non-leap, and 31-day months", () => {
    expect(monthEndDate("2024-02-01")).toBe("2024-02-29");
    expect(monthEndDate("2026-02-01")).toBe("2026-02-28");
    expect(monthEndDate("2026-11-01")).toBe("2026-11-30");
    expect(monthEndDate("2026-12-01")).toBe("2026-12-31");
  });

  it("shifts dates across month and year boundaries in UTC", () => {
    expect(shiftDay("2026-12-26", -3)).toBe("2026-12-23");
    expect(shiftDay("2027-01-01", -1)).toBe("2026-12-31");
    expect(shiftDay("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("formats short and full day labels consistently", () => {
    expect(formatShortDay("2026-12-24")).toBe("Dec 24");
    expect(formatFullDay("2026-12-24")).toBe("Dec 24, 2026");
  });

  it("buckets daily ledger, topups, and expenses by Asia/Manila day and zero-fills quiet days", () => {
    const series = buildDailyFinanceSeries("2026-12-26", 3, {
      ledger: [
        // 2026-12-24T16:00:00Z is already 2026-12-25 00:00:00 in Asia/Manila.
        { created_at: "2026-12-24T16:00:00Z", entry: "commission", amount_centavos: "-3400" },
        // Promo is an expense.
        { created_at: "2026-12-25T10:00:00Z", entry: "promo", amount_centavos: "1000" },
        // Ignored entries / out-of-window rows.
        { created_at: "2026-12-25T10:00:00Z", entry: "topup", amount_centavos: "50000" },
        { created_at: "2026-12-23T10:00:00Z", entry: "commission", amount_centavos: "-9999" },
      ],
      topups: [
        { paid_at: "2026-12-26T02:00:00Z", fee_centavos: "230" },
        { paid_at: "2026-12-26T02:00:00Z", fee_centavos: null },
        { paid_at: null, fee_centavos: "500" },
      ],
      expenses: [
        { spent_on: "2026-12-26", amount_centavos: "1500" },
        { spent_on: "2026-12-20", amount_centavos: "9999" },
      ],
    });

    expect(series).toEqual([
      { day: "2026-12-24", incomeCentavos: 0, expenseCentavos: 0, netCentavos: 0 },
      { day: "2026-12-25", incomeCentavos: 3400, expenseCentavos: 1000, netCentavos: 2400 },
      { day: "2026-12-26", incomeCentavos: 0, expenseCentavos: 1730, netCentavos: -1730 },
    ]);
  });

  it("computes 1-decimal percentDelta and guards zero, negative, or missing baselines", () => {
    expect(percentDelta(1471, 1000)).toBe(47.1);
    expect(percentDelta(875, 1000)).toBe(-12.5);
    expect(percentDelta(1000, 1000)).toBe(0);
    expect(percentDelta(500, 0)).toBeNull();
    expect(percentDelta(500, -100)).toBeNull();
    expect(percentDelta(500, null)).toBeNull();
  });

  it("builds 7d series with previous-period comparison overlay", () => {
    const days = Array.from({ length: 14 }, (_, i) => ({
      day: shiftDay("2026-12-13", i),
      incomeCentavos: i < 7 ? 1000 : 2000,
      expenseCentavos: i < 7 ? 200 : 500,
      netCentavos: i < 7 ? 800 : 1500,
    }));

    const result = buildChartSeries("7d", [], days);
    expect(result.points).toHaveLength(7);
    expect(result.totals).toEqual({ income: 14_000, expenses: 3_500, net: 10_500 });
    expect(result.previousTotals).toEqual({ income: 7_000, expenses: 1_400, net: 5_600 });
    expect(result.points[0]?.prevIncome).toBe(1000);
    expect(result.points[0]?.prevFullLabel).toBe("Dec 13, 2026");
    expect(result.points[6]?.fullLabel).toBe("Dec 26, 2026");
    expect(result.comparisonLabel).toBe("vs previous 7 days");
    expect(result.hasAnyActivity).toBe(true);
  });

  it("builds 30d series gracefully when fewer than 60 days exist", () => {
    const days = Array.from({ length: 30 }, (_, i) => ({
      day: shiftDay("2026-11-27", i),
      incomeCentavos: 0,
      expenseCentavos: 0,
      netCentavos: 0,
    }));

    const result = buildChartSeries("30d", [], days);
    expect(result.points).toHaveLength(30);
    expect(result.previousTotals).toBeNull();
    expect(result.points[0]?.prevIncome).toBeNull();
    expect(result.hasAnyActivity).toBe(false);
  });

  it("builds 6m and 12m series from FinanceMonth rows with prior comparison", () => {
    const months = Array.from({ length: 24 }, (_, i) => {
      const d = new Date(Date.UTC(2025, i, 1));
      const key = d.toISOString().slice(0, 10);
      return makeMonth(key, i < 12 ? 1000 : 2500, 500);
    });

    const m6 = buildChartSeries("6m", months, null);
    expect(m6.points).toHaveLength(6);
    expect(m6.totals).toEqual({ income: 15_000, expenses: 3_000, net: 12_000 });
    expect(m6.previousTotals).toEqual({ income: 15_000, expenses: 3_000, net: 12_000 });
    expect(m6.comparisonLabel).toBe("vs prior 6 months");

    const m12 = buildChartSeries("12m", months, null);
    expect(m12.points).toHaveLength(12);
    expect(m12.totals).toEqual({ income: 30_000, expenses: 6_000, net: 24_000 });
    expect(m12.previousTotals).toEqual({ income: 12_000, expenses: 6_000, net: 6_000 });
    expect(m12.comparisonLabel).toBe("vs prior 12 months");
    // Year label appears on the first tick of 12m.
    expect(m12.points[0]?.axisLabel).toBe("Jan '26");
  });

  it("produces clean whole-peso Y-axis ticks for zeros, small amounts, large amounts, and negative net", () => {
    expect(computeNiceAxis([0, 0])).toEqual({
      domain: [0, 100_000],
      ticks: [0, 25_000, 50_000, 75_000, 100_000],
    });

    const small = computeNiceAxis([0, 3400]);
    expect(small.domain[0]).toBe(0);
    expect(small.domain[1]).toBeGreaterThanOrEqual(3400);
    expect(small.ticks).toEqual([0, 1000, 2000, 3000, 4000]);

    const large = computeNiceAxis([0, 446_046]);
    expect(large.domain[0]).toBe(0);
    expect(large.domain[1]).toBeGreaterThanOrEqual(446_046);
    expect(large.ticks.every((t) => t % 100 === 0)).toBe(true);

    const negative = computeNiceAxis([-1500, 3400]);
    expect(negative.domain[0]).toBeLessThanOrEqual(-1500);
    expect(negative.domain[1]).toBeGreaterThanOrEqual(3400);
    expect(negative.ticks).toContain(0);
  });
});
