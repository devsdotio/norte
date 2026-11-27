import { describe, expect, it } from "vitest";
import { RequestKind, SettlementMode, VehicleTier } from "./enums";
import {
  DEFAULT_FLOAT_RESERVE_MULTIPLIER,
  computeFloatReservePhp,
  computePlatformCommissionOnDeliveryPhp,
  effectiveCashLimitPhp,
  resolveSettlementMode,
  riderMeetsFloatForPabili,
} from "./payments";
import { PHASE1_BOGO } from "../config/pilot-bogo";

describe("resolveSettlementMode", () => {
  it("uses customer_paid_seller for Padeliver", () => {
    expect(
      resolveSettlementMode({
        requestKind: RequestKind.Padeliver,
        estimatedGoodsPhp: 0,
        riderAvailableFloatPhp: 0,
        requiresAdvancePayment: false,
        customerPrefersPrefund: false,
      }),
    ).toBe(SettlementMode.CustomerPaidSeller);
  });

  it("uses rider_fronts_cod when float covers reserve buffer", () => {
    expect(
      resolveSettlementMode({
        requestKind: RequestKind.Pabili,
        estimatedGoodsPhp: 500,
        riderAvailableFloatPhp: 550,
        requiresAdvancePayment: false,
        customerPrefersPrefund: false,
      }),
    ).toBe(SettlementMode.RiderFrontsCod);
  });

  it("requires prefund when estimate fits raw float but not 110% reserve", () => {
    expect(
      resolveSettlementMode({
        requestKind: RequestKind.Pabili,
        estimatedGoodsPhp: 500,
        riderAvailableFloatPhp: 500,
        requiresAdvancePayment: false,
        customerPrefersPrefund: false,
      }),
    ).toBe(SettlementMode.CustomerPrefundRider);
  });

  it("requires prefund for advance payment or customer preference", () => {
    expect(
      resolveSettlementMode({
        requestKind: RequestKind.Pabili,
        estimatedGoodsPhp: 100,
        riderAvailableFloatPhp: 10_000,
        requiresAdvancePayment: true,
        customerPrefersPrefund: false,
      }),
    ).toBe(SettlementMode.CustomerPrefundRider);
  });
});

describe("float math", () => {
  it("reserves with default multiplier", () => {
    expect(computeFloatReservePhp(500)).toBe(550);
    expect(computeFloatReservePhp(501)).toBe(
      Math.ceil(501 * DEFAULT_FLOAT_RESERVE_MULTIPLIER),
    );
  });

  it("enforces tier-effective limit", () => {
    expect(effectiveCashLimitPhp(2_000, 1_500)).toBe(1_500);
    expect(effectiveCashLimitPhp(800, 1_500)).toBe(800);
  });

  it("aligns pilot tier caps with VehicleTier enum", () => {
    expect(PHASE1_BOGO.tierCashCapPhp[VehicleTier.MotoFleet]).toBe(1_500);
    expect(riderMeetsFloatForPabili(1_500, 1_000)).toBe(true);
    expect(riderMeetsFloatForPabili(1_500, 1_400)).toBe(false);
  });
});

describe("commission", () => {
  it("computes 12% on delivery fee (pilot)", () => {
    expect(computePlatformCommissionOnDeliveryPhp(PHASE1_BOGO.deliveryFeeBasePhp)).toBe(
      Math.round(55 * 0.12),
    );
  });
});