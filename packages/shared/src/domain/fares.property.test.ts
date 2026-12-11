import * as fc from "fast-check";
import { describe, it } from "vitest";
import { arbFareConfig, arbMeters, arbMonotoneFareConfig } from "../test/arbitraries";
import { PricingModel, computeDeliveryFeeCentavos } from "./fares";

const RUNS = { numRuns: 300 };
const arbConfigAndMeters = arbFareConfig().chain((config) => fc.tuple(fc.constant(config), arbMeters(config)));

describe("computeDeliveryFeeCentavos (properties)", () => {
  it("is null beyond the max distance", () => {
    fc.assert(
      fc.property(arbConfigAndMeters, ([c, m]) => {
        const fee = computeDeliveryFeeCentavos(c, m);
        return m > c.maxDistanceMeters ? fee === null : fee !== null;
      }),
      RUNS,
    );
  });

  it("is never negative, at least the minimum, and at most the maximum when set", () => {
    fc.assert(
      fc.property(arbConfigAndMeters, ([c, m]) => {
        const fee = computeDeliveryFeeCentavos(c, m);
        if (fee === null) return true;
        return fee >= 0 && fee >= c.minFeeCentavos && (c.maxFeeCentavos === null || fee <= c.maxFeeCentavos);
      }),
      RUNS,
    );
  });

  it("is a whole multiple of the rounding step unless the minimum or maximum set it", () => {
    fc.assert(
      fc.property(arbConfigAndMeters, ([c, m]) => {
        const fee = computeDeliveryFeeCentavos(c, m);
        if (fee === null) return true;
        const clamped = fee === c.minFeeCentavos || fee === c.maxFeeCentavos;
        return clamped || fee % c.roundingStepCentavos === 0;
      }),
      RUNS,
    );
  });

  // Band fees are free-form, so only configs with non-decreasing band fees are monotone.
  it("never decreases as the distance grows", () => {
    const arbPair = arbMonotoneFareConfig().chain((c) => fc.tuple(fc.constant(c), arbMeters(c), arbMeters(c)));
    fc.assert(
      fc.property(arbPair, ([c, a, b]) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        const near = computeDeliveryFeeCentavos(c, lo);
        const far = computeDeliveryFeeCentavos(c, hi);
        fc.pre(near !== null && far !== null);
        return near! <= far!;
      }),
      RUNS,
    );
  });

  it("charges the flat base fee at every distance on a flat zone (before limits)", () => {
    fc.assert(
      fc.property(
        arbFareConfig().filter((c) => c.pricingModel === PricingModel.Flat),
        fc.nat(120_000),
        fc.nat(120_000),
        (c, a, b) => {
          const x = computeDeliveryFeeCentavos(c, Math.min(a, c.maxDistanceMeters));
          const y = computeDeliveryFeeCentavos(c, Math.min(b, c.maxDistanceMeters));
          return x === y;
        },
      ),
      RUNS,
    );
  });
});
