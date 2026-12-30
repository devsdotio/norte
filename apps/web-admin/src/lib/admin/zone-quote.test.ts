import { PricingModel, defaultFareConfig, type FareConfig } from "@norte/shared";
import { describe, expect, it } from "vitest";

import {
  nextDistanceBandDefault,
  nextServiceFeeBandDefault,
  simulateZoneQuote,
  summarizeFareLimits,
} from "./zone-quote";

const baseConfig: FareConfig = {
  ...defaultFareConfig(30),
  pricingModel: PricingModel.PerKm,
  includedMeters: 1000,
  perKmCentavos: 500,
  roundingStepCentavos: 500,
  maxDistanceMeters: 10_000,
  serviceFeeBands: [
    { overCentavos: 50_000, feeCentavos: 1_000 },
    { overCentavos: 150_000, feeCentavos: 2_000 },
  ],
};

describe("simulateZoneQuote", () => {
  it("prices a Shop errand with service fee and commission on delivery fee only", () => {
    // 3 km => ₱30 base + 2 extra km * ₱5 = ₱40 delivery (4000 centavos)
    // ₱600 goods budget > ₱500 => ₱10 service fee (1000 centavos)
    const quote = simulateZoneQuote(baseConfig, {
      distanceKm: 3,
      goodsBudgetPhp: 600,
      kind: "shop",
    });

    expect(quote).not.toBeNull();
    expect(quote).toMatchObject({
      served: true,
      deliveryFeeCentavos: 4000,
      serviceFeeCentavos: 1000,
      customerTotalFeesCentavos: 5000,
    });
    if (quote && quote.served) {
      expect(quote.riderPayCentavos).toBe(
        quote.deliveryFeeCentavos + quote.serviceFeeCentavos - quote.commissionCentavos,
      );
      expect(quote.commissionCentavos).toBeGreaterThan(0);
    }
  });

  it("ignores goods budget for Delivery errands (service fee is always 0)", () => {
    const quote = simulateZoneQuote(baseConfig, {
      distanceKm: 3,
      goodsBudgetPhp: 2000,
      kind: "delivery",
    });

    expect(quote).toMatchObject({
      served: true,
      deliveryFeeCentavos: 4000,
      serviceFeeCentavos: 0,
      customerTotalFeesCentavos: 4000,
    });
  });

  it("returns not served when distance exceeds maxDistanceMeters", () => {
    expect(
      simulateZoneQuote(baseConfig, {
        distanceKm: 12,
        goodsBudgetPhp: 500,
        kind: "shop",
      }),
    ).toEqual({ served: false, maxDistanceKm: 10 });
  });

  it("returns null for negative or non-finite distance", () => {
    expect(simulateZoneQuote(baseConfig, { distanceKm: -1, goodsBudgetPhp: 0, kind: "shop" })).toBeNull();
    expect(simulateZoneQuote(baseConfig, { distanceKm: Number.NaN, goodsBudgetPhp: 0, kind: "shop" })).toBeNull();
  });
});

describe("band defaults and limits summary", () => {
  it("builds ascending distance band defaults", () => {
    expect(nextDistanceBandDefault([], "15", "45")).toEqual({ upToKm: "3", fee: "45" });
    expect(nextDistanceBandDefault([{ upToKm: "3", fee: "40" }], "15", "45")).toEqual({
      upToKm: "5",
      fee: "50",
    });
  });

  it("builds ascending service fee band defaults", () => {
    expect(nextServiceFeeBandDefault([])).toEqual({ over: "500", fee: "10" });
    expect(nextServiceFeeBandDefault([{ over: "500", fee: "10" }])).toEqual({
      over: "1000",
      fee: "20",
    });
  });

  it("summarizes fare limits compactly", () => {
    expect(summarizeFareLimits(baseConfig)).toBe("Max 10 km · Round ₱5.00 · Min ₱0.00 · No cap");
    expect(summarizeFareLimits({ ...baseConfig, maxFeeCentavos: 12_000 })).toBe(
      "Max 10 km · Round ₱5.00 · Min ₱0.00 · Max ₱120.00",
    );
  });
});
