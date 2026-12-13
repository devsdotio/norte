import { describe, expect, it } from "vitest";

import { receiptView } from "./receipt-row";

describe("receiptView", () => {
  it("says how far the receipt is over the budget", () => {
    expect(receiptView(65000, 50000, null)).toEqual({ goodsCentavos: 65000, overBudgetCentavos: 15000, url: null });
  });

  it("is not over at or under the budget", () => {
    expect(receiptView(50000, 50000, "u").overBudgetCentavos).toBe(0);
    expect(receiptView(48000, 50000, "u").overBudgetCentavos).toBe(0);
  });
});
