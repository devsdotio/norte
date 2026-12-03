import { describe, expect, it } from "vitest";
import {
  BOGO_BARANGAYS,
  LANDMARK_MAX_CHARS,
  formatPlace,
  isBogoBarangay,
  searchBarangays,
  validateLandmark,
} from "./places";

describe("BOGO_BARANGAYS", () => {
  it("lists the 29 barangays with unique names and PSGC codes", () => {
    expect(BOGO_BARANGAYS).toHaveLength(29);
    expect(new Set(BOGO_BARANGAYS.map((b) => b.name)).size).toBe(29);
    expect(new Set(BOGO_BARANGAYS.map((b) => b.code)).size).toBe(29);
    for (const b of BOGO_BARANGAYS) expect(b.code).toMatch(/^072211\d{3}$/);
  });

  it("marks the eight poblacion barangays", () => {
    expect(BOGO_BARANGAYS.filter((b) => b.poblacion)).toHaveLength(8);
  });
});

describe("isBogoBarangay / searchBarangays", () => {
  it("matches names case-insensitively", () => {
    expect(isBogoBarangay(" cogon ")).toBe(true);
    expect(isBogoBarangay("Lahug")).toBe(false);
  });

  it("finds Santo Niño without the tilde", () => {
    expect(searchBarangays("nino").map((b) => b.name)).toEqual(["Santo Niño"]);
  });

  it("returns everything for an empty query", () => {
    expect(searchBarangays("  ")).toHaveLength(29);
  });
});

describe("validateLandmark", () => {
  it("collapses whitespace", () => {
    expect(validateLandmark("  blue   gate\nby chapel ")).toEqual({ landmark: "blue gate by chapel" });
  });

  it("rejects text too short to find", () => {
    expect(validateLandmark("gate").error).toBeDefined();
  });

  it("rejects text over the limit", () => {
    expect(validateLandmark("x".repeat(LANDMARK_MAX_CHARS + 1)).error).toBeDefined();
  });
});

describe("formatPlace", () => {
  it("joins landmark and barangay", () => {
    expect(formatPlace({ barangay: "Cogon", landmark: "Blue gate" })).toBe("Blue gate, Brgy. Cogon");
  });
});
