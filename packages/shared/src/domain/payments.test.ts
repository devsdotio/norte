import { describe, expect, it } from "vitest";
import { RequestKind, SettlementMode, VehicleTier } from "./enums";
import {
  DEFAULT_FLOAT_RESERVE_MULTIPLIER,
  commissionOnDeliveryCentavos,
  computeFloatReservePhp,
  computePlatformCommissionOnDeliveryPhp,
  doorChangeCentavos,
  doorGoodsCentavos,
  doorSettlementDueCentavos,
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

  it("computes commission in centavos", () => {
    expect(commissionOnDeliveryCentavos(5500)).toBe(660);
    expect(commissionOnDeliveryCentavos(5500, 0.12)).toBe(660);
  });
});

describe("door settlement (F2.6)", () => {
  it("collects receipt goods plus delivery fee and tip", () => {
    expect(
      doorSettlementDueCentavos({
        goodsCentavos: 42_000,
        deliveryFeeCentavos: 5_500,
      }),
    ).toBe(47_500);
    expect(
      doorSettlementDueCentavos({
        goodsCentavos: 42_000,
        deliveryFeeCentavos: 5_500,
        tipCentavos: 2_000,
      }),
    ).toBe(49_500);
  });

  it("charges delivery fee only when goods were prefunded", () => {
    expect(
      doorSettlementDueCentavos({ goodsCentavos: 0, deliveryFeeCentavos: 5_500 }),
    ).toBe(5_500);
  });

  it("collects goods only on a rider-fronts-COD Pabili (F2.4)", () => {
    const goodsCentavos = 42_000;
    expect(
      doorGoodsCentavos({ kind: RequestKind.Pabili, settlementMode: SettlementMode.RiderFrontsCod, goodsCentavos }),
    ).toBe(42_000);
    expect(
      doorGoodsCentavos({ kind: RequestKind.Pabili, settlementMode: SettlementMode.CustomerPaidSeller, goodsCentavos }),
    ).toBe(0);
    expect(
      doorGoodsCentavos({ kind: RequestKind.Pabili, settlementMode: SettlementMode.CustomerPrefundRider, goodsCentavos }),
    ).toBe(0);
    expect(
      doorGoodsCentavos({ kind: RequestKind.Padeliver, settlementMode: SettlementMode.CustomerPaidSeller, goodsCentavos }),
    ).toBe(0);
  });

  it("returns change but never a negative amount", () => {
    expect(doorChangeCentavos(50_000, 47_500)).toBe(2_500);
    expect(doorChangeCentavos(47_500, 47_500)).toBe(0);
    expect(doorChangeCentavos(40_000, 47_500)).toBe(0);
  });
});