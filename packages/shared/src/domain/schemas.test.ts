import { describe, expect, it } from "vitest";
import { KycStatus, RequestKind, SettlementMode, UserRole, VehicleTier } from "./enums";
import {
  errandRequestSchema,
  pabiliRequestSchema,
  profileSchema,
  riderProfileSchema,
} from "./schemas";

describe("profileSchema", () => {
  it("accepts a customer profile", () => {
    const result = profileSchema.safeParse({
      id: "550e8400-e29b-41d4-a716-446655440000",
      role: UserRole.Customer,
      displayName: "Ana",
      phone: "+639171234567",
      locale: "en",
    });
    expect(result.success).toBe(true);
  });
});

describe("riderProfileSchema", () => {
  it("accepts pending KYC rider", () => {
    const result = riderProfileSchema.safeParse({
      profileId: "550e8400-e29b-41d4-a716-446655440001",
      vehicleTier: VehicleTier.MotoFleet,
      kycStatus: KycStatus.Pending,
      pabiliEnabled: true,
      padeliverEnabled: true,
    });
    expect(result.success).toBe(true);
  });
});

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