import { describe, expect, it } from "vitest";
import { VehicleTier } from "./enums";
import {
  availableFloatCentavos,
  centavosToPhp,
  floatReserveCentavos,
  phpToCentavos,
  tierCapCentavos,
} from "./money";

describe("money conversions", () => {
  it("converts PHP ↔ centavos", () => {
    expect(phpToCentavos(55)).toBe(5500);
    expect(centavosToPhp(5500)).toBe(55);
  });

  it("matches pilot tier caps in centavos", () => {
    expect(tierCapCentavos(VehicleTier.MotoFleet)).toBe(150_000);
  });

  it("computes available float after reserve", () => {
    expect(availableFloatCentavos(150_000, 55_000, VehicleTier.MotoFleet)).toBe(95_000);
    expect(availableFloatCentavos(200_000, 0, VehicleTier.MotoFleet)).toBe(150_000);
  });

  it("reserves 110% of goods in centavos", () => {
    expect(floatReserveCentavos(50_000)).toBe(55_000);
    expect(floatReserveCentavos(50_100)).toBe(55_110);
  });
});