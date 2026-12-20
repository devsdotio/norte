import { describe, expect, it } from "vitest";

import { PHASE1_BOGO } from "../config/pilot-bogo";

describe("Fastest rider (F2.8, ADR-027)", () => {
  it("locks the pilot defaults: 5 riders within 5 km, 45 s, widen once to 8 km", () => {
    expect(PHASE1_BOGO.fastestRiderOffers).toBe(5);
    expect(PHASE1_BOGO.fastestRiderRadiusMeters).toBe(5000);
    expect(PHASE1_BOGO.fastestRiderWidenRadiusMeters).toBe(8000);
    expect(PHASE1_BOGO.fastestRiderOfferSeconds).toBe(45);
    expect(PHASE1_BOGO.fastestRiderWidenRadiusMeters).toBeGreaterThan(PHASE1_BOGO.fastestRiderRadiusMeters);
  });
});
