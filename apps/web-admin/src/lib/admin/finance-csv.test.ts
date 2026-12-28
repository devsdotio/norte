import { financeTotals, type FinanceMonth } from "@norte/shared";
import { describe, expect, it } from "vitest";

import { financeCsv } from "./finance-csv";
import type { ExpenseRow } from "./finance-rows";

const month: FinanceMonth = {
  month: "2026-12-01", commissionCentavos: 66_000, voucherCentavos: 20_000, providerFeeCentavos: 1_050,
  providerFeesMissing: 0, adjustmentCentavos: -5_000, riderCreditHeldCentavos: 300_000,
  expenses: { hosting: 50_000, sms: 5_000 }, delivered: 10, activeCustomers: 4, newCustomers: 1, activeRiders: 2,
};
const row = (change: Partial<ExpenseRow>): ExpenseRow => ({
  id: "e", spentOn: "2026-12-05", amountCentavos: 5_000, category: "sms", payee: "Semaphore", note: null,
  addedBy: "Ana", voidedAt: null, voidReason: null, ...change,
});
const linesOf = (expenses: ExpenseRow[]) => financeCsv(month, expenses).slice(1).trimEnd().split("\r\n");

describe("finance CSV (F7.9)", () => {
  it("starts with a byte-order mark, the header, then the automatic lines", () => {
    expect(financeCsv(month, []).charCodeAt(0)).toBe(0xfeff);
    expect(linesOf([])).toEqual([
      "Date,Type,Category,Paid to,Note,Amount (PHP),Status,Added by",
      "2026-12,Income,Commission,,,660.00,Counted,Automatic",
      "2026-12,Expense,Vouchers,,,-200.00,Counted,Automatic",
      "2026-12,Expense,Payment provider fees,,,-10.50,Counted,Automatic",
    ]);
  });

  it("counted amounts add up to net; voided ones don't count", () => {
    const lines = linesOf([
      row({}),
      row({ category: "hosting", amountCentavos: 50_000 }),
      row({ amountCentavos: 99_999, voidedAt: "2026-12-06T00:00:00Z", voidReason: "entered by mistake" }),
    ]).slice(1).map((l) => l.split(","));
    const counted = lines.filter((l) => l[6] === "Counted").reduce((sum, l) => sum + Math.round(Number(l[5]) * 100), 0);
    expect(counted).toBe(financeTotals(month).netCentavos);
    expect(lines.at(-1)?.[6]).toBe("Voided");
  });

  it("quotes commas and quotes", () => {
    expect(linesOf([row({ payee: 'Globe, "Cebu"' })]).at(-1)).toContain('"Globe, ""Cebu"""');
  });

  it("never lets typed text run as a formula", () => {
    for (const start of ["=", "+", "-", "@", "\t", "\r"]) {
      const csv = financeCsv(month, [row({ payee: `${start}HYPERLINK`, note: `${start}1` })]);
      expect(csv).toContain(`'${start}HYPERLINK`);
      expect(csv).toContain(`'${start}1`);
    }
    expect(linesOf([row({})]).at(-1)).toContain(",-50.00,");
  });
});
