import { describe, expect, it } from "vitest";

import {
  errandsPerDay,
  formatDay,
  lastManilaDays,
  manilaDay,
  manilaDayStart,
  statusMix,
} from "./dashboard-series";

// 2026-12-05 01:30 in Manila is still 2026-12-04 in UTC.
const NOW = new Date("2026-12-04T17:30:00Z");

describe("manila days", () => {
  it("uses the Manila calendar day, not UTC", () => {
    expect(manilaDay(NOW)).toBe("2026-12-05");
    expect(manilaDay(new Date("2026-12-04T15:59:59Z"))).toBe("2026-12-04");
  });

  it("starts a day at Manila midnight", () => {
    expect(manilaDayStart(NOW, 0).toISOString()).toBe("2026-12-04T16:00:00.000Z");
    expect(manilaDayStart(NOW, 6).toISOString()).toBe("2026-11-28T16:00:00.000Z");
  });

  it("lists the last N days oldest first, ending today", () => {
    expect(lastManilaDays(NOW, 3)).toEqual(["2026-12-03", "2026-12-04", "2026-12-05"]);
  });
});

describe("errandsPerDay", () => {
  it("counts by day and kind, keeping quiet days as zeros", () => {
    const series = errandsPerDay(
      [
        { created_at: "2026-12-04T16:10:00Z", kind: "pabili" }, // Dec 5 Manila
        { created_at: "2026-12-04T17:00:00Z", kind: "padeliver" }, // Dec 5
        { created_at: "2026-12-03T05:00:00Z", kind: "pabili" }, // Dec 3
        { created_at: "2026-11-01T05:00:00Z", kind: "pabili" }, // outside window
        { created_at: "2026-12-04T17:00:00Z", kind: "sakay" }, // unknown kind
      ],
      NOW,
      3,
    );
    expect(series).toEqual([
      { day: "2026-12-03", pabili: 1, padeliver: 0 },
      { day: "2026-12-04", pabili: 0, padeliver: 0 },
      { day: "2026-12-05", pabili: 1, padeliver: 1 },
    ]);
  });
});

describe("statusMix", () => {
  it("groups statuses into buckets, zeros included, in a fixed order", () => {
    const mix = statusMix({ delivered: 2, in_transit: 1, purchasing: 1, cancelled: 0 }, 4);
    expect(mix.map((s) => [s.key, s.count, s.pct])).toEqual([
      ["delivered", 2, 50],
      ["progress", 2, 50],
      ["awaiting", 0, 0],
      ["cancelled", 0, 0],
      ["disputed", 0, 0],
    ]);
  });

  it("has no share when there are no errands", () => {
    expect(statusMix({}, 0).every((s) => s.pct === 0)).toBe(true);
  });
});

describe("formatDay", () => {
  it("formats a Manila day", () => {
    expect(formatDay("2026-12-05")).toMatch(/Dec\s+5/);
    expect(formatDay("2026-12-05", "weekday")).toBe("Sat");
  });
});
