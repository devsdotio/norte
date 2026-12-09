// Cases come from scripts/gen-fare-cases.mjs; supabase/tests/fares_generated.test.sql checks the same cases in Postgres.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { DistanceBasis, computeDeliveryFeeCentavos, type FareConfig } from "./fares";

type FareCase = {
  name: string;
  config: Omit<FareConfig, "distanceBasis" | "noStoreFeeCentavos" | "roadFactorPermille" | "serviceFeeBands">;
  meters: number;
  fee: number | null;
};

const cases = JSON.parse(
  readFileSync(new URL("./fare-cases.generated.json", import.meta.url), "utf8"),
) as FareCase[];

describe("generated fare cases", () => {
  it("has cases", () => expect(cases.length).toBeGreaterThan(200));
  for (const c of cases) {
    it(`generated: ${c.name}`, () => {
      const config: FareConfig = {
        ...c.config,
        distanceBasis: DistanceBasis.StoreToDropoff,
        noStoreFeeCentavos: c.config.baseFeeCentavos,
        roadFactorPermille: 1300,
        serviceFeeBands: [],
      };
      expect(computeDeliveryFeeCentavos(config, c.meters)).toBe(c.fee);
    });
  }
});
