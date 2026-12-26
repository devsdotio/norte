import { describe, expect, it, vi } from "vitest";

vi.mock("./supabase", () => ({ supabase: {} }));
vi.mock("@/prototype/backend", () => ({}));
vi.mock("@/prototype/mode", () => ({ PROTOTYPE_MODE: false }));

const { budgetDoorEstimateCentavos, budgetState, mapBudgetRequest } = await import("./budget-requests");

const ROW = {
  id: "r1",
  errand_id: "e1",
  status: "pending",
  requested_goods_centavos: 65000,
  budget_goods_centavos: 50000,
  service_fee_centavos: 1500,
  note: "Only the big pack left",
  created_at: "2026-12-16T01:00:00Z",
  decided_at: null,
};

describe("mapBudgetRequest (F6.5)", () => {
  it("maps a request row to the view both sides use", () => {
    expect(mapBudgetRequest(ROW)).toEqual({
      id: "r1",
      errandId: "e1",
      status: "pending",
      requestedCentavos: 65000,
      budgetCentavos: 50000,
      serviceFeeCentavos: 1500,
      note: "Only the big pack left",
      createdAt: "2026-12-16T01:00:00Z",
      decidedAt: null,
    });
  });

  it("reads bigint amounts sent as strings", () => {
    const view = mapBudgetRequest({ ...ROW, requested_goods_centavos: "65000", service_fee_centavos: "1500" });
    expect(view.requestedCentavos).toBe(65000);
    expect(view.serviceFeeCentavos).toBe(1500);
  });
});

describe("budgetDoorEstimateCentavos (F6.5)", () => {
  it("is the new total, the delivery fee and the request's service fee", () => {
    const request = mapBudgetRequest(ROW);
    expect(
      budgetDoorEstimateCentavos({ kind: "pabili", settlementMode: "rider_fronts_cod", deliveryFeeCentavos: 5500 }, request),
    ).toBe(65000 + 5500 + 1500);
  });

  it("takes the customer's voucher off the delivery fee, never below zero (F9.1)", () => {
    const request = mapBudgetRequest(ROW);
    const errand = { kind: "pabili", settlementMode: "rider_fronts_cod", deliveryFeeCentavos: 5500 } as const;
    expect(budgetDoorEstimateCentavos(errand, request, 2000)).toBe(65000 + 3500 + 1500);
    expect(budgetDoorEstimateCentavos(errand, request, 9900)).toBe(65000 + 1500);
  });

  it("leaves the goods out when the customer prefunded them", () => {
    const request = mapBudgetRequest(ROW);
    expect(
      budgetDoorEstimateCentavos(
        { kind: "pabili", settlementMode: "customer_prefund_rider", deliveryFeeCentavos: 5500 },
        request,
      ),
    ).toBe(5500 + 1500);
  });
});

describe("budgetState (F6.5)", () => {
  const req = (id: string, status: string, requested: number) =>
    mapBudgetRequest({ ...ROW, id, status, requested_goods_centavos: requested });

  it("is empty with no requests", () => {
    expect(budgetState([])).toEqual({ latest: null, approvedCentavos: null });
  });

  it("keeps the newest request and the highest approved total", () => {
    // Newest first, as fetchBudgetRequests returns them.
    const list = [req("r3", "pending", 70000), req("r2", "approved", 60000), req("r1", "declined", 65000)];
    expect(budgetState(list)).toEqual({ latest: list[0], approvedCentavos: 60000 });
  });
});
