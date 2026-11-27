import { describe, expect, it } from "vitest";
import { RequestKind, SettlementMode } from "./enums";
import { errandRequestSchema, pabiliRequestSchema } from "./schemas";

describe("errandRequestSchema", () => {
  it("accepts valid Pabili", () => {
    const result = pabiliRequestSchema.safeParse({
      kind: RequestKind.Pabili,
      description: "2 order nga siopao",
      category: "food",
      estimatedGoodsPhp: 120,
      dropoffLandmark: "Near Bogo church",
      requiresAdvancePayment: false,
      settlementMode: SettlementMode.RiderFrontsCod,
    });
    expect(result.success).toBe(true);
  });

  it("rejects Pabili without description", () => {
    const result = errandRequestSchema.safeParse({
      kind: RequestKind.Pabili,
      description: "ab",
      category: "food",
      estimatedGoodsPhp: 120,
      dropoffLandmark: "x",
      settlementMode: SettlementMode.RiderFrontsCod,
    });
    expect(result.success).toBe(false);
  });

  it("accepts Padeliver with fixed settlement", () => {
    const result = errandRequestSchema.safeParse({
      kind: RequestKind.Padeliver,
      pickupLandmark: "GCash shop",
      dropoffLandmark: "Home",
      cargoSize: "backpack",
      settlementMode: SettlementMode.CustomerPaidSeller,
    });
    expect(result.success).toBe(true);
  });
});