import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { PHASE1_BOGO } from "../config/pilot-bogo";
import {
  DistanceBasis,
  DistanceSource,
  PricingModel,
  computeDeliveryFeeCentavos,
  defaultFareConfig,
  describeFare,
  estimateRoadMeters,
  validateFareConfig,
  type FareConfig,
} from "./fares";

type FareCase = {
  name: string;
  config: Omit<FareConfig, "distanceBasis" | "noStoreFeeCentavos" | "roadFactorPermille">;
  meters: number;
  fee: number | null;
};

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const cases = JSON.parse(read("./fare-cases.json")) as FareCase[];
const full = (c: FareCase["config"]): FareConfig => ({
  ...c,
  distanceBasis: DistanceBasis.StoreToDropoff,
  noStoreFeeCentavos: c.baseFeeCentavos,
  roadFactorPermille: 1300,
});

describe("computeDeliveryFeeCentavos", () => {
  it.each(cases.map((c) => [c.name, c] as const))("%s", (_name, c) => {
    expect(computeDeliveryFeeCentavos(full(c.config), c.meters)).toBe(c.fee);
  });

  it("refuses a negative or fractional distance", () => {
    const config = defaultFareConfig();
    expect(() => computeDeliveryFeeCentavos(config, -1)).toThrow();
    expect(() => computeDeliveryFeeCentavos(config, 1.5)).toThrow();
  });
});

describe("pricing parity with Postgres", () => {
  it("runs exactly the same cases in supabase/tests/fares.test.sql", () => {
    const sql = read("../../../../supabase/tests/fares.test.sql");
    const match = /\$cases\$([\s\S]*?)\$cases\$/.exec(sql);
    expect(match, "fares.test.sql must embed the cases between $cases$ markers").not.toBeNull();
    expect(JSON.parse(match![1]!)).toEqual(cases);
  });
});

describe("DistanceSource", () => {
  it("matches the values the database accepts", () => {
    const sql = read("../../../../supabase/migrations/20251204100000_delivery_quotes.sql");
    const m = /distance_source in \(([^)]*)\)/.exec(sql);
    expect(m).not.toBeNull();
    const values = [...m![1]!.matchAll(/'([a-z]+)'/g)].map((x) => x[1]).sort();
    expect(values).toEqual(Object.values(DistanceSource).sort());
  });
});

describe("estimateRoadMeters", () => {
  it("scales the straight line by the road factor and rounds up to the metre", () => {
    expect(estimateRoadMeters(1000, 1300)).toBe(1300);
    expect(estimateRoadMeters(995.4, 1300)).toBe(1295);
    expect(estimateRoadMeters(0, 1300)).toBe(0);
    expect(estimateRoadMeters(1000, 1000)).toBe(1000);
  });
});

describe("defaultFareConfig", () => {
  it("keeps today's flat fee so nothing changes until ops edits a zone", () => {
    const config = defaultFareConfig();
    expect(config.pricingModel).toBe(PricingModel.Flat);
    expect(config.baseFeeCentavos).toBe(PHASE1_BOGO.deliveryFeeBasePhp * 100);
    expect(config.distanceBasis).toBe(DistanceBasis.StoreToDropoff);
    expect(computeDeliveryFeeCentavos(config, 12_345)).toBe(5500);
    expect(validateFareConfig(config)).toEqual({});
  });
});

describe("validateFareConfig", () => {
  const perKm: FareConfig = {
    ...defaultFareConfig(),
    pricingModel: PricingModel.PerKm,
    includedMeters: 2000,
    perKmCentavos: 1000,
    roundingStepCentavos: 500,
  };

  it("accepts a sensible per-km config", () => {
    expect(validateFareConfig(perKm)).toEqual({});
  });

  it("refuses negative and fractional money", () => {
    expect(validateFareConfig({ ...perKm, perKmCentavos: -1 }).perKmCentavos).toBeDefined();
    expect(validateFareConfig({ ...perKm, baseFeeCentavos: 55.5 }).baseFeeCentavos).toBeDefined();
  });

  it("needs the maximum to be at least the minimum", () => {
    expect(
      validateFareConfig({ ...perKm, minFeeCentavos: 9000, maxFeeCentavos: 8000 }).maxFeeCentavos,
    ).toBeDefined();
  });

  it("bounds rounding, distance and road factor", () => {
    expect(validateFareConfig({ ...perKm, roundingStepCentavos: 0 }).roundingStepCentavos).toBeDefined();
    expect(validateFareConfig({ ...perKm, maxDistanceMeters: 500 }).maxDistanceMeters).toBeDefined();
    expect(validateFareConfig({ ...perKm, roadFactorPermille: 900 }).roadFactorPermille).toBeDefined();
  });

  it("needs ascending bands that reach the maximum distance", () => {
    const bands: FareConfig = {
      ...perKm,
      pricingModel: PricingModel.Bands,
      maxDistanceMeters: 6000,
      bands: [
        { upToMeters: 3000, feeCentavos: 5500 },
        { upToMeters: 6000, feeCentavos: 8000 },
      ],
    };
    expect(validateFareConfig(bands)).toEqual({});
    expect(validateFareConfig({ ...bands, bands: [] }).bands).toBeDefined();
    expect(validateFareConfig({ ...bands, bands: [...bands.bands].reverse() }).bands).toBeDefined();
    expect(validateFareConfig({ ...bands, maxDistanceMeters: 8000 }).bands).toBeDefined();
    expect(validateFareConfig({ ...perKm, bands: bands.bands }).bands).toBeDefined();
  });
});

describe("describeFare", () => {
  it("explains each model in one sentence", () => {
    expect(describeFare(defaultFareConfig())).toBe("₱55 per delivery (up to 20 km).");
    expect(
      describeFare({
        ...defaultFareConfig(),
        pricingModel: PricingModel.PerKm,
        includedMeters: 2000,
        perKmCentavos: 1000,
        maxFeeCentavos: 15000,
      }),
    ).toBe("₱55 for the first 2 km, then ₱10 per km (maximum ₱150, up to 20 km).");
    expect(
      describeFare({
        ...defaultFareConfig(),
        pricingModel: PricingModel.Bands,
        maxDistanceMeters: 6000,
        bands: [
          { upToMeters: 3000, feeCentavos: 5500 },
          { upToMeters: 6000, feeCentavos: 8000 },
        ],
      }),
    ).toBe("up to 3 km: ₱55, up to 6 km: ₱80 (up to 6 km).");
  });
});
