/**
 * Shared fast-check arbitraries for the money math. No Vitest imports: the
 * fare-case generator script (tsx) imports this too. Not exported from index.ts.
 */
import * as fc from "fast-check";
import { DistanceBasis, FARE_LIMITS, PricingModel, validateFareConfig, type FareBand, type FareConfig } from "../domain/fares";
import { SERVICE_FEE_LIMITS, serviceFeeBandsProblem, type ServiceFeeBand } from "../domain/service-fee";

const smallMoney = fc.integer({ min: 0, max: 30_000 });

/** Ascending bands whose last band reaches `maxDistanceMeters`. */
function arbBands(maxDistanceMeters: number): fc.Arbitrary<FareBand[]> {
  return fc
    .tuple(
      fc.uniqueArray(fc.integer({ min: 1, max: maxDistanceMeters - 1 }), { maxLength: FARE_LIMITS.maxBands - 1 }),
      fc.array(smallMoney, { minLength: FARE_LIMITS.maxBands, maxLength: FARE_LIMITS.maxBands }),
    )
    .map(([cuts, fees]) =>
      [...cuts.sort((a, b) => a - b), maxDistanceMeters].map((upToMeters, i) => ({
        upToMeters,
        feeCentavos: fees[i]!,
      })),
    );
}

export function arbServiceFeeBands(): fc.Arbitrary<ServiceFeeBand[]> {
  return fc
    .tuple(
      fc.uniqueArray(fc.integer({ min: 0, max: 5_000_000 }), { maxLength: SERVICE_FEE_LIMITS.maxBands }),
      fc.array(fc.integer({ min: 0, max: SERVICE_FEE_LIMITS.maxFeeCentavos }), {
        minLength: SERVICE_FEE_LIMITS.maxBands,
        maxLength: SERVICE_FEE_LIMITS.maxBands,
      }),
    )
    .map(([overs, fees]) =>
      overs.sort((a, b) => a - b).map((overCentavos, i) => ({ overCentavos, feeCentavos: fees[i]! })),
    )
    .filter((bands) => serviceFeeBandsProblem(bands) === null);
}

/** Valid fare configs only (`validateFareConfig` returns {}); covers flat, per_km and bands. */
export function arbFareConfig(): fc.Arbitrary<FareConfig> {
  return fc
    .record({
      baseFeeCentavos: smallMoney,
      includedMeters: fc.integer({ min: 0, max: 10_000 }),
      perKmCentavos: fc.integer({ min: 0, max: 5_000 }),
      minFeeCentavos: fc.integer({ min: 0, max: 20_000 }),
      maxExtra: fc.option(fc.oneof(fc.constant(0), fc.integer({ min: 0, max: 50_000 })), { nil: null }),
      roundingStepCentavos: fc.oneof(fc.constantFrom(1, 100, 500, FARE_LIMITS.maxRoundingStepCentavos), fc.integer({ min: 1, max: FARE_LIMITS.maxRoundingStepCentavos })),
      maxDistanceMeters: fc.oneof(
        fc.constantFrom(FARE_LIMITS.minMaxDistanceMeters, 20_000, FARE_LIMITS.maxMaxDistanceMeters),
        fc.integer({ min: FARE_LIMITS.minMaxDistanceMeters, max: FARE_LIMITS.maxMaxDistanceMeters }),
      ),
      pricingModel: fc.constantFrom(PricingModel.Flat, PricingModel.PerKm, PricingModel.Bands),
      distanceBasis: fc.constantFrom(DistanceBasis.StoreToDropoff, DistanceBasis.RiderStoreDropoff),
      noStoreFeeCentavos: smallMoney,
      roadFactorPermille: fc.integer({ min: FARE_LIMITS.minRoadFactorPermille, max: FARE_LIMITS.maxRoadFactorPermille }),
      serviceFeeBands: arbServiceFeeBands(),
    })
    .chain((r) =>
      (r.pricingModel === PricingModel.Bands ? arbBands(r.maxDistanceMeters) : fc.constant<FareBand[]>([])).map(
        (bands): FareConfig => ({
          pricingModel: r.pricingModel,
          baseFeeCentavos: r.baseFeeCentavos,
          includedMeters: r.includedMeters,
          perKmCentavos: r.perKmCentavos,
          bands,
          minFeeCentavos: r.minFeeCentavos,
          maxFeeCentavos: r.maxExtra === null ? null : r.minFeeCentavos + r.maxExtra,
          roundingStepCentavos: r.roundingStepCentavos,
          maxDistanceMeters: r.maxDistanceMeters,
          distanceBasis: r.distanceBasis,
          noStoreFeeCentavos: r.noStoreFeeCentavos,
          roadFactorPermille: r.roadFactorPermille,
          serviceFeeBands: r.serviceFeeBands,
        }),
      ),
    )
    .filter((c) => Object.keys(validateFareConfig(c)).length === 0);
}

/** Distances that hit the edges (0, included, max, max + 1) plus a spread past the max. */
export function arbMeters(config: FareConfig): fc.Arbitrary<number> {
  return fc.oneof(
    fc.constantFrom(0, config.includedMeters, config.maxDistanceMeters, config.maxDistanceMeters + 1),
    fc.integer({ min: 0, max: config.maxDistanceMeters + 5000 }),
  );
}

/** Valid configs whose band fees never fall with distance (running max), so fee(distance) is monotone. */
export function arbMonotoneFareConfig(): fc.Arbitrary<FareConfig> {
  return arbFareConfig()
    .map((c): FareConfig => {
      let top = 0;
      return { ...c, bands: c.bands.map((b) => ({ ...b, feeCentavos: (top = Math.max(top, b.feeCentavos)) })) };
    })
    .filter((c) => Object.keys(validateFareConfig(c)).length === 0);
}
