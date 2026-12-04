import { describe, expect, it } from "vitest";

import { PHASE1_BOGO } from "../config/pilot-bogo";
import { defaultFareConfig, pricingMeters, validateFareConfig } from "./fares";
import { doorSettlementDueCentavos } from "./payments";
import { describeServiceFee, serviceFeeBandsProblem, serviceFeeCentavos } from "./service-fee";

const bands = [
  { overCentavos: 50_000, feeCentavos: 1_000 },
  { overCentavos: 150_000, feeCentavos: 2_000 },
];

describe("Pabili service fee (ADR-029)", () => {
  it("charges the highest band the budget is over", () => {
    expect(serviceFeeCentavos(bands, 30_000)).toBe(0);
    expect(serviceFeeCentavos(bands, 50_000)).toBe(0);
    expect(serviceFeeCentavos(bands, 50_001)).toBe(1_000);
    expect(serviceFeeCentavos(bands, 150_000)).toBe(1_000);
    expect(serviceFeeCentavos(bands, 300_000)).toBe(2_000);
  });

  it("is free until ops sets bands", () => {
    expect(defaultFareConfig().serviceFeeBands).toEqual([]);
    expect(serviceFeeCentavos([], 500_000)).toBe(0);
    expect(describeServiceFee([])).toBe("No service fee");
    expect(describeServiceFee(bands)).toBe("₱10 over ₱500, ₱20 over ₱1,500");
  });

  it("checks bands like the server", () => {
    expect(serviceFeeBandsProblem(bands)).toBeNull();
    expect(serviceFeeBandsProblem([...bands].reverse())).toMatch(/larger budget/);
    expect(serviceFeeBandsProblem([{ overCentavos: 0, feeCentavos: 100_001 }])).toMatch(/₱1,000/);
    expect(serviceFeeBandsProblem([{ overCentavos: -1, feeCentavos: 0 }])).toMatch(/₱0 to ₱100,000/);
    expect(validateFareConfig({ ...defaultFareConfig(), serviceFeeBands: [...bands].reverse() }).serviceFeeBands).toMatch(
      /larger budget/,
    );
    expect(validateFareConfig({ ...defaultFareConfig(), serviceFeeBands: bands }).serviceFeeBands).toBeUndefined();
  });

  it("is part of the door total", () => {
    expect(doorSettlementDueCentavos({ goodsCentavos: 80_000, deliveryFeeCentavos: 5_500, serviceFeeCentavos: 1_000 })).toBe(
      86_500,
    );
    expect(doorSettlementDueCentavos({ goodsCentavos: 80_000, deliveryFeeCentavos: 5_500 })).toBe(85_500);
  });
});

describe("short trips (ADR-031)", () => {
  it("prices store and drop-off under 150 m as a 0 m trip", () => {
    expect(PHASE1_BOGO.shortTripMeters).toBe(150);
    expect(pricingMeters(0)).toBe(0);
    expect(pricingMeters(149)).toBe(0);
    expect(pricingMeters(150)).toBe(150);
    expect(pricingMeters(2_400)).toBe(2_400);
  });
});
