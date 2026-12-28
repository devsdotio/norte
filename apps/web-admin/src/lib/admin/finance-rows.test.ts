import { describe, expect, it } from "vitest";

import { axisPeso, mapFinanceMonth, monthLabel, monthOptions, parseExpenseForm, parseMonth, signedPeso } from "./finance-rows";

// Already January 2027 in Manila.
const now = new Date("2026-12-31T17:00:00Z");
const form = { spentOn: "2027-01-01", amountPhp: "1,250.50", category: "sms", payee: " Semaphore ", note: "  " };

describe("finance rows (F7.9)", () => {
  it("reads the month from the address, falling back to this Manila month", () => {
    expect(parseMonth("2026-11", now)).toBe("2026-11-01");
    for (const bad of [undefined, "2026-13", "abc", "2019-12", "2027-02"]) {
      expect(parseMonth(bad, now)).toBe("2027-01-01");
    }
  });

  it("offers the last 24 months, newest first", () => {
    const options = monthOptions(now);
    expect(options).toHaveLength(24);
    expect(options[0]).toBe("2027-01-01");
    expect(options.at(-1)).toBe("2025-02-01");
  });

  it("turns bigint text into numbers", () => {
    const month = mapFinanceMonth({
      month: "2026-12-01", commission_centavos: "66000", voucher_centavos: "0", provider_fee_centavos: "230",
      provider_fees_missing: 1, adjustment_centavos: "-500", rider_credit_held_centavos: "10840",
      expenses: { sms: "15000" }, delivered: 2, active_customers: 1, new_customers: 1, active_riders: 1,
    });
    expect(month.commissionCentavos).toBe(66000);
    expect(month.adjustmentCentavos).toBe(-500);
    expect(month.expenses).toEqual({ sms: 15000 });
  });

  it("puts the minus before the peso sign", () => {
    expect(signedPeso(-10_000)).toBe("-₱100.00");
    expect(signedPeso(123_450)).toBe("₱1,234.50");
    expect(monthLabel("2026-12-01")).toBe("December 2026");
    expect([axisPeso(150_000), axisPeso(-150_000)]).toEqual(["₱1.5K", "-₱1.5K"]);
  });

  it("accepts a valid expense, up to today in Manila", () => {
    expect(parseExpenseForm(form, now)).toEqual({
      expense: { spentOn: "2027-01-01", amountCentavos: 125_050, category: "sms", payee: "Semaphore", note: null },
    });
    expect(parseExpenseForm({ ...form, spentOn: "2027-01-02" }, now).error).toMatch(/date/);
  });

  it.each([
    [{ amountPhp: "0" }, /amount/],
    [{ amountPhp: "-5" }, /amount/],
    [{ amountPhp: "1000000.01" }, /amount/],
    [{ amountPhp: "abc" }, /amount/],
    [{ spentOn: "2026-02-30" }, /date/],
    [{ spentOn: "2019-12-31" }, /date/],
    [{ category: "rent" }, /category/],
    [{ payee: "   " }, /who was paid/],
    [{ note: "x".repeat(501) }, /note/],
  ])("refuses %o", (change, message) => {
    expect(parseExpenseForm({ ...form, ...change }, now).error).toMatch(message);
  });
});
