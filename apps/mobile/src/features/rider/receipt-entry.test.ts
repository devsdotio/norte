import { RequestKind, SettlementMode } from "@norte/shared";
import { describe, expect, it } from "vitest";

import {
  RECEIPT_MAX_PESO_DIGITS,
  formatReceiptEntry,
  pressReceiptKey,
  receiptCheck,
  receiptTotalCentavos,
  type ReceiptKey,
} from "./receipt-entry";

const type = (keys: string) => [...keys].reduce((v, k) => pressReceiptKey(v, k as ReceiptKey), "");

describe("pressReceiptKey", () => {
  it("types pesos and centavos", () => {
    expect(type("462.50")).toBe("462.50");
  });

  it("allows at most 2 centavo digits and one dot", () => {
    expect(type("12.345")).toBe("12.34");
    expect(type("1.2.3")).toBe("1.23");
  });

  it("drops a leading zero but keeps 0.", () => {
    expect(type("05")).toBe("5");
    expect(type("00")).toBe("0");
    expect(type(".5")).toBe("0.5");
    expect(type("0.5")).toBe("0.5");
  });

  it(`stops at ${RECEIPT_MAX_PESO_DIGITS} peso digits`, () => {
    expect(type("123456789")).toBe("1234567");
    expect(type("123456789.5")).toBe("1234567.5");
  });

  it("back removes the last character, and does nothing on empty", () => {
    expect(pressReceiptKey("46.5", "back")).toBe("46.");
    expect(pressReceiptKey("", "back")).toBe("");
  });
});

describe("receiptTotalCentavos", () => {
  it("reads the typed amount", () => {
    expect(receiptTotalCentavos("462.5")).toBe(46_250);
    expect(receiptTotalCentavos("0.")).toBeNull();
    expect(receiptTotalCentavos("")).toBeNull();
    expect(receiptTotalCentavos("0")).toBeNull();
  });
});

describe("formatReceiptEntry", () => {
  it("groups thousands and keeps what was typed after the dot", () => {
    expect(formatReceiptEntry("")).toBe("0");
    expect(formatReceiptEntry("1250")).toBe("1,250");
    expect(formatReceiptEntry("1250.5")).toBe("1,250.5");
    expect(formatReceiptEntry("0.")).toBe("0.");
  });
});

describe("receiptCheck", () => {
  const base = {
    kind: RequestKind.Pabili,
    settlementMode: SettlementMode.RiderFrontsCod,
    budgetCentavos: 50_000,
    approvedCentavos: null,
  };

  it("is empty with nothing typed", () => {
    expect(receiptCheck({ ...base, totalCentavos: null })).toBe("empty");
  });

  it("is within at or under the budget", () => {
    expect(receiptCheck({ ...base, totalCentavos: 50_000 })).toBe("within");
  });

  it("is over between the budget and 110% of it", () => {
    expect(receiptCheck({ ...base, totalCentavos: 55_000 })).toBe("over");
  });

  it("needs approval above 110%, unless the customer approved more", () => {
    expect(receiptCheck({ ...base, totalCentavos: 55_001 })).toBe("needs_approval");
    expect(receiptCheck({ ...base, totalCentavos: 60_000, approvedCentavos: 60_000 })).toBe("over");
  });

  it("never needs approval when the customer paid the store", () => {
    expect(
      receiptCheck({ ...base, settlementMode: SettlementMode.CustomerPaidSeller, totalCentavos: 90_000 }),
    ).toBe("over");
  });
});
