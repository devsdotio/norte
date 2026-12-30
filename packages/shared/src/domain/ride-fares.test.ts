import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { PHASE1_BOGO } from "../config/pilot-bogo";
import { FARE_LIMITS } from "./fares";
import {
  computeRideFare,
  rideCommissionCentavos,
  validateRideFareConfig,
  type RideFare,
  type RideFareConfig,
  type RideFareInput,
} from "./ride-fares";

type Cases = {
  fares: { name: string; config: RideFareConfig; input: RideFareInput; fare: RideFare | null }[];
  commissions: { name: string; fareCentavos: number; commissionPermille: number; commissionCentavos: number }[];
};

const cases = JSON.parse(readFileSync(new URL("./ride-fare-cases.json", import.meta.url), "utf8")) as Cases;

const tricycle: RideFareConfig = {
  pricingModel: "per_km",
  baseFeeCentavos: 1500,
  includedMeters: 2000,
  perKmCentavos: 500,
  bands: [],
  roundingStepCentavos: 100,
  maxDistanceMeters: 10_000,
  perPassenger: true,
  specialTripFeeCentavos: null,
  sourceReference: "City Ordinance 2026-01",
};
const motorcycle: RideFareConfig = { ...tricycle, perPassenger: false };

describe("computeRideFare", () => {
  it.each(cases.fares.map((c) => [c.name, c] as const))("%s", (_name, c) => {
    expect(computeRideFare(c.config, c.input)).toEqual(c.fare);
  });

  it("refuses a negative or fractional distance", () => {
    const input: RideFareInput = {
      type: "tricycle",
      meters: -1,
      passengers: 1,
      passengerLimit: 3,
      trip: "regular",
      discountedPassengers: 0,
      discountPermille: PHASE1_BOGO.rideDiscountPermilleDefault,
    };
    expect(() => computeRideFare(tricycle, input)).toThrow();
    expect(() => computeRideFare(tricycle, { ...input, meters: 1.5 })).toThrow();
  });

  it("gives no fare for a discount outside 0 to 1000 permille, as SQL raises", () => {
    const input: RideFareInput = {
      type: "tricycle",
      meters: 1000,
      passengers: 1,
      passengerLimit: 3,
      trip: "regular",
      discountedPassengers: 1,
      discountPermille: 1001,
    };
    expect(computeRideFare(tricycle, input)).toBeNull();
    expect(computeRideFare(tricycle, { ...input, discountPermille: -1 })).toBeNull();
    expect(computeRideFare(tricycle, { ...input, discountPermille: 200.5 })).toBeNull();
    expect(computeRideFare(tricycle, { ...input, discountPermille: 1000 })).not.toBeNull();
    expect(computeRideFare(tricycle, { ...input, discountPermille: 0 })).not.toBeNull();
  });
});

describe("rideCommissionCentavos", () => {
  it.each(cases.commissions.map((c) => [c.name, c] as const))("%s", (_name, c) => {
    expect(rideCommissionCentavos(c.fareCentavos, c.commissionPermille)).toBe(c.commissionCentavos);
  });
});

describe("validateRideFareConfig", () => {
  it("accepts the configs in the shared cases that price a ride", () => {
    for (const c of cases.fares.filter((c) => c.fare !== null)) {
      expect(validateRideFareConfig(c.input.type, c.config), c.name).toEqual([]);
    }
  });

  it("refuses a per-passenger or special-trip motorcycle fare", () => {
    expect(validateRideFareConfig("motorcycle", motorcycle)).toEqual([]);
    expect(validateRideFareConfig("motorcycle", { ...motorcycle, perPassenger: true })).toHaveLength(1);
    expect(validateRideFareConfig("motorcycle", { ...motorcycle, specialTripFeeCentavos: 5000 })).toHaveLength(1);
  });

  it("refuses a tricycle fare that is not per passenger", () => {
    expect(validateRideFareConfig("tricycle", { ...tricycle, perPassenger: false })).toHaveLength(1);
  });

  it("needs a source reference of at most 200 characters", () => {
    expect(validateRideFareConfig("tricycle", { ...tricycle, sourceReference: "" })).toHaveLength(1);
    expect(validateRideFareConfig("tricycle", { ...tricycle, sourceReference: "   " })).toHaveLength(1);
    expect(validateRideFareConfig("tricycle", { ...tricycle, sourceReference: "x".repeat(200) })).toEqual([]);
    expect(validateRideFareConfig("tricycle", { ...tricycle, sourceReference: "x".repeat(201) })).toHaveLength(1);
  });

  it("holds the distance price to the delivery fare rules", () => {
    expect(validateRideFareConfig("tricycle", { ...tricycle, baseFeeCentavos: -1 })).toHaveLength(1);
    expect(validateRideFareConfig("tricycle", { ...tricycle, pricingModel: "bands" })).toHaveLength(1);
    expect(validateRideFareConfig("tricycle", { ...tricycle, specialTripFeeCentavos: 1.5 })).toHaveLength(1);
  });

  it("caps the special-trip fee at the same ₱10,000 as the other fees", () => {
    const max = FARE_LIMITS.maxFeeCentavos;
    expect(validateRideFareConfig("tricycle", { ...tricycle, specialTripFeeCentavos: max })).toEqual([]);
    expect(validateRideFareConfig("tricycle", { ...tricycle, specialTripFeeCentavos: max + 1 })).toHaveLength(1);
  });
});

describe("ride pilot defaults", () => {
  it("are 12% commission (30% at most) and a 20% discount", () => {
    expect(PHASE1_BOGO.rideCommissionPermilleDefault).toBe(120);
    expect(PHASE1_BOGO.rideCommissionPermilleMax).toBe(300);
    expect(PHASE1_BOGO.rideDiscountPermilleDefault).toBe(200);
  });
});
