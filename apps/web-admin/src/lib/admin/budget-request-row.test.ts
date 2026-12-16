import { describe, expect, it } from "vitest";

import { budgetRequestRow } from "./budget-request-row";

const RAW = {
  id: "r1",
  errand_id: "e1",
  requested_goods_centavos: "65000",
  budget_goods_centavos: 50000,
  service_fee_centavos: 1500,
  note: "Only the big pack left",
  created_at: "2026-12-16T01:00:00Z",
  rider: { display_name: "Ana", phone: "639171234568" },
  customer: [{ display_name: null, phone: "639171234567" }],
};

describe("budgetRequestRow (F6.5)", () => {
  it("maps a pending request with both phone numbers", () => {
    expect(budgetRequestRow(RAW)).toEqual({
      id: "r1",
      errandId: "e1",
      requestedCentavos: 65000,
      budgetCentavos: 50000,
      serviceFeeCentavos: 1500,
      note: "Only the big pack left",
      createdAt: "2026-12-16T01:00:00Z",
      riderName: "Ana",
      riderPhone: "639171234568",
      customerName: "639171234567",
      customerPhone: "639171234567",
    });
  });

  it("falls back to plain names when a profile is missing", () => {
    const row = budgetRequestRow({ ...RAW, rider: null, customer: null });
    expect(row.riderName).toBe("Rider");
    expect(row.customerName).toBe("Customer");
    expect(row.riderPhone).toBeNull();
  });
});
