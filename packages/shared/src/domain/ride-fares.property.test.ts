import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { PHASE1_BOGO } from "../config/pilot-bogo";
import { arbMeters, arbMonotoneFareConfig } from "../test/arbitraries";
import type { FareConfig } from "./fares";
import {
  computeRideFare,
  rideCommissionCentavos,
  validateRideFareConfig,
  type RideFareConfig,
  type RideFareInput,
} from "./ride-fares";
import { RideType } from "./rides";

const RUNS = { numRuns: 300 };

/** A valid ride fare config and a ride it prices. Band fees don't decrease, so gross is monotone. */
const arbRide = fc
  .record({
    type: fc.constantFrom(RideType.Tricycle, RideType.Motorcycle),
    shape: arbMonotoneFareConfig(),
    special: fc.option(fc.integer({ min: 0, max: 30_000 }), { nil: null }),
    passengerLimit: fc.integer({ min: 1, max: 6 }),
    discountPermille: fc.integer({ min: 0, max: 1000 }),
  })
  .chain((r) => {
    const tricycle = r.type === RideType.Tricycle;
    const config: RideFareConfig = {
      ...pickShape(r.shape),
      perPassenger: tricycle,
      specialTripFeeCentavos: tricycle ? r.special : null,
      sourceReference: "City Ordinance",
    };
    return fc.integer({ min: 1, max: tricycle ? r.passengerLimit : 1 }).chain((passengers) =>
      fc.record({
        config: fc.constant(config),
        a: arbMeters(r.shape),
        b: arbMeters(r.shape),
        input: fc.record({
          type: fc.constant(r.type),
          meters: fc.constant(0),
          passengers: fc.constant(passengers),
          passengerLimit: fc.constant(r.passengerLimit),
          trip: config.specialTripFeeCentavos === null ? fc.constant("regular" as const) : fc.constantFrom("regular" as const, "special" as const),
          discountedPassengers: fc.integer({ min: 0, max: passengers }),
          discountPermille: fc.constant(r.discountPermille),
        }),
      }),
    );
  });

function pickShape(c: FareConfig) {
  const { pricingModel, baseFeeCentavos, includedMeters, perKmCentavos, bands, roundingStepCentavos, maxDistanceMeters } = c;
  return { pricingModel, baseFeeCentavos, includedMeters, perKmCentavos, bands, roundingStepCentavos, maxDistanceMeters };
}

const fareAt = (c: RideFareConfig, input: RideFareInput, meters: number) => computeRideFare(c, { ...input, meters });

describe("computeRideFare (properties)", () => {
  it("is built from valid configs, and is null only beyond the max distance", () => {
    fc.assert(
      fc.property(arbRide, ({ config, input, a }) => {
        expect(validateRideFareConfig(input.type, config)).toEqual([]);
        return (fareAt(config, input, a) === null) === a > config.maxDistanceMeters;
      }),
      RUNS,
    );
  });

  it("is never negative or above the gross", () => {
    fc.assert(
      fc.property(arbRide, ({ config, input, a }) => {
        const fare = fareAt(config, input, a);
        fc.pre(fare !== null);
        return fare!.fareCentavos >= 0 && fare!.fareCentavos <= fare!.grossCentavos;
      }),
      RUNS,
    );
  });

  it("gives no discount when nobody is discounted", () => {
    fc.assert(
      fc.property(arbRide, ({ config, input, a }) => {
        const fare = fareAt(config, { ...input, discountedPassengers: 0 }, a);
        fc.pre(fare !== null);
        return fare!.discountCentavos === 0;
      }),
      RUNS,
    );
  });

  it("never decreases its gross as the distance grows", () => {
    fc.assert(
      fc.property(arbRide, ({ config, input, a, b }) => {
        const near = fareAt(config, input, Math.min(a, b));
        const far = fareAt(config, input, Math.max(a, b));
        fc.pre(near !== null && far !== null);
        return near!.grossCentavos <= far!.grossCentavos;
      }),
      RUNS,
    );
  });
});

describe("rideCommissionCentavos (properties)", () => {
  const max = PHASE1_BOGO.rideCommissionPermilleMax;

  it("is between 0 and the highest rate's share of the fare", () => {
    fc.assert(
      fc.property(fc.nat(10_000_000), fc.integer({ min: 0, max }), (fare, permille) => {
        const commission = rideCommissionCentavos(fare, permille);
        // Rounded: 30% of 5 centavos is 1.5, which rounds to 2.
        return Number.isInteger(commission) && commission >= 0 && commission <= Math.round((fare * max) / 1000);
      }),
      RUNS,
    );
  });
});
