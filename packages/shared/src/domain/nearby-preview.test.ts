import { describe, expect, it } from "vitest";

import { NEARBY_PREVIEW_MAX_CELLS, summarizeNearbyRiders } from "./nearby-preview";

describe("summarizeNearbyRiders", () => {
  it("says so when no riders are online", () => {
    expect(summarizeNearbyRiders([])).toEqual({ total: 0, pins: [], label: "No riders online nearby" });
  });

  it("counts riders across cells and uses the singular for one", () => {
    expect(summarizeNearbyRiders([{ lng: 124, lat: 11, riders: 1 }]).label).toBe("1 rider nearby");
    const s = summarizeNearbyRiders([
      { lng: 124, lat: 11, riders: 2 },
      { lng: 124.01, lat: 11.01, riders: 3 },
    ]);
    expect(s.total).toBe(5);
    expect(s.label).toBe("5 riders nearby");
  });

  it("puts the busiest cell first, one pin per cell, with stable ids", () => {
    const s = summarizeNearbyRiders([
      { lng: 124.00225, lat: 11.0517, riders: 1 },
      { lng: 124.0045, lat: 11.054, riders: 4 },
    ]);
    expect(s.pins.map((p) => p.lng)).toEqual([124.0045, 124.00225]);
    expect(s.pins[0]?.id).toBe("cell:124.00450,11.05400");
  });

  it("drops empty or broken cells and caps the pin count", () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ lng: 124 + i / 1000, lat: 11, riders: 1 }));
    const s = summarizeNearbyRiders([...many, { lng: Number.NaN, lat: 11, riders: 9 }, { lng: 124, lat: 11, riders: 0 }]);
    expect(s.pins).toHaveLength(NEARBY_PREVIEW_MAX_CELLS);
    expect(s.total).toBe(NEARBY_PREVIEW_MAX_CELLS);
  });

  it("uses the server total, which counts riders not shown as a dot", () => {
    const s = summarizeNearbyRiders([{ lng: 124, lat: 11, riders: 2 }], 5);
    expect(s.total).toBe(5);
    expect(s.label).toBe("5 riders nearby");
    expect(summarizeNearbyRiders([], 1)).toEqual({ total: 1, pins: [], label: "1 rider nearby" });
  });

  it("never reports fewer riders than the cells hold", () => {
    expect(summarizeNearbyRiders([{ lng: 124, lat: 11, riders: 3 }], 1).total).toBe(3);
  });
});
