import { describe, expect, it } from "vitest";

import { RequestKind, SettlementMode } from "./enums";
import { goodsLimitCentavos, needsBudgetApproval } from "./goods-budget";

const pabili = (totalCentavos: number, approvedCentavos: number | null = null) => ({
  kind: RequestKind.Pabili,
  settlementMode: SettlementMode.RiderFrontsCod,
  totalCentavos,
  budgetCentavos: 10000,
  approvedCentavos,
});

describe("goodsLimitCentavos (F6.5)", () => {
  it("allows 110% of the budget, rounded up to the centavo", () => {
    expect(goodsLimitCentavos(10000, null)).toBe(11000);
    expect(goodsLimitCentavos(10001, null)).toBe(11002);
  });

  it("an approved amount above 110% becomes the limit", () => {
    expect(goodsLimitCentavos(10000, 15000)).toBe(15000);
  });

  it("an approved amount below 110% never lowers the limit", () => {
    expect(goodsLimitCentavos(10000, 10500)).toBe(11000);
  });
});

describe("needsBudgetApproval (F6.5)", () => {
  it("is needed one centavo over 110%, not at it", () => {
    expect(needsBudgetApproval(pabili(11000))).toBe(false);
    expect(needsBudgetApproval(pabili(11001))).toBe(true);
  });

  it("an approved amount covers totals up to it", () => {
    expect(needsBudgetApproval(pabili(15000, 15000))).toBe(false);
    expect(needsBudgetApproval(pabili(15001, 15000))).toBe(true);
  });

  it("never for Padeliver or goods the customer already paid", () => {
    expect(needsBudgetApproval({ ...pabili(50000), kind: RequestKind.Padeliver })).toBe(false);
    expect(needsBudgetApproval({ ...pabili(50000), settlementMode: SettlementMode.CustomerPaidSeller })).toBe(false);
  });
});
