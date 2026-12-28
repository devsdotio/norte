import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { EXPENSE_CATEGORIES, financeTotals, percentChange, type FinanceMonth } from "./finance";

const base: FinanceMonth = {
  month: "2026-12-01", commissionCentavos: 66_000, voucherCentavos: 20_000, providerFeeCentavos: 1_000,
  providerFeesMissing: 0, adjustmentCentavos: -5_000, riderCreditHeldCentavos: 300_000,
  expenses: { hosting: 50_000, sms: 5_000 }, delivered: 100, activeCustomers: 40, newCustomers: 15, activeRiders: 8,
};

describe("finance (F7.9)", () => {
  it("net leaves out rider credit and corrections", () => {
    expect(financeTotals(base)).toEqual({
      incomeCentavos: 66_000, expenseCentavos: 76_000, netCentavos: -10_000,
      repeatCustomers: 25, netPerDeliveryCentavos: -100,
    });
  });

  it("has no net per delivery without deliveries", () => {
    expect(financeTotals({ ...base, delivered: 0 }).netPerDeliveryCentavos).toBeNull();
  });

  it("compares months, and only against a positive one", () => {
    expect(percentChange(150, 100)).toBe(50);
    expect(percentChange(50, 0)).toBeNull();
    expect(percentChange(50, -100)).toBeNull();
  });

  it("uses the same category keys as the database", () => {
    const sql = readFileSync(
      new URL("../../../../supabase/migrations/20260110090000_admin_finance.sql", import.meta.url), "utf8");
    expect(sql).toContain(`category in (${EXPENSE_CATEGORIES.map((c) => `'${c}'`).join(", ")})`);
  });
});
