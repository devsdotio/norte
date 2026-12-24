import { DistanceBasis, PricingModel, defaultFareConfig, type FareConfig } from "@norte/shared";
import { describe, expect, it } from "vitest";

import { fareChangeReview, fareReasonLength, fareVersionAuthor } from "./fare-review";

const flat = (pesos: number, over: Partial<FareConfig> = {}): FareConfig => ({ ...defaultFareConfig(pesos), ...over });
const perKm = (perKmCentavos: number): FareConfig =>
  flat(5, { pricingModel: PricingModel.PerKm, perKmCentavos });

describe("fareVersionAuthor", () => {
  const adminId = "00000000-0000-4000-8000-000000000001";

  it("shows the admin's display name when there is one", () => {
    expect(fareVersionAuthor(adminId, "  Rendyll  ")).toBe("Rendyll");
  });

  it("says an admin saved it when the admin has no display name", () => {
    expect(fareVersionAuthor(adminId, null)).toBe("An admin");
    expect(fareVersionAuthor(adminId, "   ")).toBe("An admin");
  });

  it("says Set by migration only when nobody is recorded", () => {
    expect(fareVersionAuthor(null, null)).toBe("Set by migration");
  });
});

describe("fareReasonLength", () => {
  it("counts characters the way the database does: trimmed, an emoji is one", () => {
    expect(fareReasonLength("  pilot review  ")).toBe(12);
    expect(fareReasonLength("🛵".repeat(10))).toBe(10);
  });
});

describe("fareChangeReview", () => {
  it("prices the preview distances and the difference at each", () => {
    const { rows, changed } = fareChangeReview(perKm(200), perKm(300));
    expect(rows.map((r) => r.km)).toEqual([1, 2, 3, 5, 8, 10, 15, 20]);
    expect(rows[0]).toEqual({ km: 1, oldCentavos: 700, newCentavos: 800, diffCentavos: 100 });
    expect(rows[7]).toEqual({ km: 20, oldCentavos: 4_500, newCentavos: 6_500, diffCentavos: 2_000 });
    expect(changed).toBe(true);
  });

  it("warns at a 50% change either way, not below it", () => {
    expect(fareChangeReview(flat(20), flat(30)).warnings).toContain("big_change");
    expect(fareChangeReview(flat(20), flat(10)).warnings).toContain("big_change");
    expect(fareChangeReview(flat(20), flat(29)).warnings).toEqual([]);
  });

  it("warns when a fee becomes ₱0", () => {
    expect(fareChangeReview(flat(20), flat(0)).warnings).toContain("zero_fee");
  });

  it("warns on a shorter max distance and shows the lost distances as not served", () => {
    const { rows, warnings } = fareChangeReview(flat(20), flat(20, { maxDistanceMeters: 10_000 }));
    expect(warnings).toEqual(["shorter_max_distance"]);
    expect(rows.find((r) => r.km === 15)).toEqual({ km: 15, oldCentavos: 2_000, newCentavos: null, diffCentavos: null });
  });

  it("makes no NaN or big change from a distance that was not served", () => {
    const { rows, warnings } = fareChangeReview(flat(20, { maxDistanceMeters: 10_000 }), flat(20));
    expect(rows.find((r) => r.km === 20)).toEqual({ km: 20, oldCentavos: null, newCentavos: 2_000, diffCentavos: null });
    expect(warnings).toEqual([]);
  });

  it("does not divide by an old fee of ₱0", () => {
    const { rows, warnings } = fareChangeReview(flat(0), flat(20));
    expect(rows[0]!.diffCentavos).toBe(2_000);
    expect(warnings).toEqual([]);
  });

  it("reports no change for identical configs", () => {
    const review = fareChangeReview(flat(20), flat(20));
    expect(review.changed).toBe(false);
    expect(review.warnings).toEqual([]);
    expect(review.rules.every((r) => !r.changed)).toBe(true);
  });

  it("marks a change only in service fee bands", () => {
    const review = fareChangeReview(flat(20), flat(20, { serviceFeeBands: [{ overCentavos: 50_000, feeCentavos: 2_000 }] }));
    expect(review.changed).toBe(true);
    expect(review.rules.filter((r) => r.changed)).toEqual([
      { label: "Service fee bands", oldText: "none", newText: "over ₱500.00: ₱20.00", changed: true },
    ]);
  });

  it("lists every fare field as a rule, with distance bands summarised", () => {
    const bands = flat(0, {
      pricingModel: PricingModel.Bands,
      bands: [
        { upToMeters: 3_000, feeCentavos: 4_000 },
        { upToMeters: 6_000, feeCentavos: 6_000 },
      ],
      maxDistanceMeters: 6_000,
    });
    const { rules } = fareChangeReview(flat(20), bands);
    expect(rules).toHaveLength(Object.keys(bands).length);
    expect(rules.find((r) => r.label === "Distance bands")?.newText).toBe("up to 3 km ₱40.00 · up to 6 km ₱60.00");
  });
});

describe("fareChangeReview — one field at a time", () => {
  // Every FareConfig field (the Record type makes a new field fail to compile here until it is listed).
  const base = flat(20);
  const oneField: Record<keyof FareConfig, [change: Partial<FareConfig>, label: string]> = {
    pricingModel: [{ pricingModel: PricingModel.PerKm }, "Pricing model"],
    baseFeeCentavos: [{ baseFeeCentavos: 2_500 }, "Base fee"],
    perKmCentavos: [{ perKmCentavos: 300 }, "Per km"],
    includedMeters: [{ includedMeters: 2_000 }, "Included distance"],
    bands: [{ bands: [{ upToMeters: 20_000, feeCentavos: 2_000 }] }, "Distance bands"],
    minFeeCentavos: [{ minFeeCentavos: 1_000 }, "Minimum fee"],
    maxFeeCentavos: [{ maxFeeCentavos: 10_000 }, "Maximum fee"],
    roundingStepCentavos: [{ roundingStepCentavos: 500 }, "Round up to"],
    maxDistanceMeters: [{ maxDistanceMeters: 25_000 }, "Longest delivery"],
    distanceBasis: [{ distanceBasis: DistanceBasis.RiderStoreDropoff }, "Distance measured from"],
    roadFactorPermille: [{ roadFactorPermille: 1_400 }, "Road factor"],
    noStoreFeeCentavos: [{ noStoreFeeCentavos: 3_000 }, "Pabili, any nearby store"],
    serviceFeeBands: [{ serviceFeeBands: [{ overCentavos: 0, feeCentavos: 1_000 }] }, "Service fee bands"],
  };

  it.each(Object.entries(oneField))("%s marks only its own rule as changed", (field, [change, label]) => {
    const next = { ...base, ...change };
    expect(next[field as keyof FareConfig]).not.toEqual(base[field as keyof FareConfig]);
    const review = fareChangeReview(base, next);
    expect(review.changed).toBe(true);
    expect(review.rules.filter((r) => r.changed).map((r) => r.label)).toEqual([label]);
  });
});

describe("fareChangeReview — ₱0 on the shortest trip", () => {
  it("warns when the fee at 0 m is ₱0 even though every review distance costs more", () => {
    const zeroAtStart = flat(0, { pricingModel: PricingModel.PerKm, perKmCentavos: 200, roundingStepCentavos: 100 });
    const review = fareChangeReview(perKm(200), zeroAtStart);
    expect(review.rows.every((r) => r.newCentavos != null && r.newCentavos > 0)).toBe(true);
    expect(review.warnings).toContain("zero_fee");
  });
});
