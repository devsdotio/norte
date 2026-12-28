import { describe, expect, it } from "vitest";

import { parseOnlineFilter } from "./online-filter";

// 2026-12-23 10:00 in Bogo (UTC+8).
const NOW = new Date("2026-12-23T02:00:00Z");

describe("parseOnlineFilter", () => {
  it("is empty with no params", () => {
    expect(parseOnlineFilter({}, NOW)).toEqual({ status: null, day: null, startIso: null, endIso: null });
  });

  it("keeps a known status", () => {
    expect(parseOnlineFilter({ status: "review" }, NOW).status).toBe("review");
  });

  it("drops an unknown status, an array, or SQL-looking text", () => {
    expect(parseOnlineFilter({ status: "paid" }, NOW).status).toBeNull();
    expect(parseOnlineFilter({ status: ["review", "approved"] }, NOW).status).toBeNull();
    expect(parseOnlineFilter({ status: "review,approved" }, NOW).status).toBeNull();
  });

  it("turns a Manila day into its UTC window", () => {
    expect(parseOnlineFilter({ day: "2026-12-20" }, NOW)).toEqual({
      status: null,
      day: "2026-12-20",
      startIso: "2026-12-19T16:00:00.000Z",
      endIso: "2026-12-20T16:00:00.000Z",
    });
  });

  it("accepts today in Manila even while it is still yesterday in UTC", () => {
    // 2026-12-23 07:30 in Bogo is 2026-12-22 23:30 UTC.
    const early = new Date("2026-12-22T23:30:00Z");
    expect(parseOnlineFilter({ day: "2026-12-23" }, early).day).toBe("2026-12-23");
  });

  it("drops a future day, an impossible date, and other shapes", () => {
    expect(parseOnlineFilter({ day: "2026-12-24" }, NOW).day).toBeNull();
    expect(parseOnlineFilter({ day: "2026-02-30" }, NOW).day).toBeNull();
    expect(parseOnlineFilter({ day: "2026-12-2" }, NOW).day).toBeNull();
    expect(parseOnlineFilter({ day: "20261220" }, NOW).day).toBeNull();
    expect(parseOnlineFilter({ day: ["2026-12-20"] }, NOW).day).toBeNull();
  });
});
