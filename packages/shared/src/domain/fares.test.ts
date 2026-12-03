import { describe, expect, it } from "vitest";

import { PHASE1_BOGO, pilotFareRates } from "../config/pilot-bogo";
import {
  computeDeliveryFare,
  describeFareRates,
  roadMetersFromStraight,
  validateFareRates,
  type FareRates,
} from "./fares";

const pilot: FareRates = pilotFareRates();

/** Straight-line metres that make exactly `km` road km (÷ 1.3). */
const straightForRoadKm = (km: number) => Math.floor((km * 1000 * 10) / 13);

describe("pilot fare (₱55 covers 3 km, then ₱7/km, round up to ₱5)", () => {
  it("matches the locked pilot numbers", () => {
    expect(pilot).toEqual({ baseFeeCentavos: 5500, includedMeters: 3000, perKmCentavos: 700 });
    expect(PHASE1_BOGO.deliveryFeeBasePhp).toBe(55);
    expect(PHASE1_BOGO.deliveryFeeIncludedKm).toBe(3);
    expect(PHASE1_BOGO.deliveryFeePerKmPhp).toBe(7);
  });

  it.each([
    [1, 5500],
    [3, 5500],
    [5, 7000], // 55 + 14 = 69 → 70
    [8, 9000], // 55 + 35 = 90
    [12, 12000], // 55 + 63 = 118 → 120
  ])("%i road km costs %i centavos", (km, total) => {
    expect(computeDeliveryFare(pilot, straightForRoadKm(km)).totalCentavos).toBe(total);
  });

  it("charges the base fee when the distance is unknown", () => {
    expect(computeDeliveryFare(pilot, null)).toEqual({
      roadMeters: 0,
      baseFeeCentavos: 5500,
      distanceCentavos: 0,
      totalCentavos: 5500,
    });
  });

  it("pro-rates past the included distance, then rounds up to ₱5", () => {
    // 3.2 road km: 0.2 km × ₱7 = ₱1.40 → ₱56.40 → ₱60
    const fare = computeDeliveryFare(pilot, straightForRoadKm(3.2));
    expect(fare.distanceCentavos).toBe(140);
    expect(fare.totalCentavos).toBe(6000);
  });

  it("never lowers a fee below the base", () => {
    expect(computeDeliveryFare(pilot, 0).totalCentavos).toBe(5500);
    expect(computeDeliveryFare(pilot, -50).totalCentavos).toBe(5500);
  });
});

describe("roadMetersFromStraight", () => {
  it("applies the 1.3 road factor, rounding up to whole metres", () => {
    expect(roadMetersFromStraight(1000)).toBe(1300);
    expect(roadMetersFromStraight(1)).toBe(2);
    expect(roadMetersFromStraight(0)).toBe(0);
    expect(roadMetersFromStraight(Number.NaN)).toBe(0);
  });
});

describe("describeFareRates", () => {
  it("reads like a rate card", () => {
    expect(describeFareRates(pilot)).toBe("₱55 for the first 3 km, then ₱7/km");
    expect(describeFareRates({ ...pilot, perKmCentavos: 0 })).toBe("₱55 flat");
    expect(describeFareRates({ ...pilot, includedMeters: 2500, perKmCentavos: 750 })).toBe(
      "₱55 for the first 2.5 km, then ₱7.50/km",
    );
  });
});

describe("validateFareRates", () => {
  it("accepts the pilot rates", () => {
    expect(validateFareRates(pilot)).toBeNull();
  });

  it("rejects negatives, fractions and out-of-range values", () => {
    expect(validateFareRates({ ...pilot, baseFeeCentavos: -1 })).toBe("base_fee_invalid");
    expect(validateFareRates({ ...pilot, baseFeeCentavos: 100_001 })).toBe("base_fee_invalid");
    expect(validateFareRates({ ...pilot, includedMeters: 1.5 })).toBe("included_km_invalid");
    expect(validateFareRates({ ...pilot, perKmCentavos: 10_001 })).toBe("per_km_invalid");
  });
});
