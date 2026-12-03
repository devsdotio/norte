import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { PHASE1_BOGO } from "../config/pilot-bogo";
import { formatDistance, haversineMeters, isLatLng, parseEwkbPoint, quoteIsFresh } from "./geo";

describe("parseEwkbPoint", () => {
  it("reads a geography point as PostgREST returns it (from hosted PostGIS)", () => {
    const p = parseEwkbPoint("0101000020E6100000956588635D005F400A68226C781A2640");
    expect(p?.lng).toBeCloseTo(124.0057, 10);
    expect(p?.lat).toBeCloseTo(11.0517, 10);
  });

  it("reads a point without an SRID", () => {
    expect(parseEwkbPoint("0101000000000000000000f03f0000000000000040")).toEqual({ lng: 1, lat: 2 });
  });

  it("rejects 3D points, other shapes, bad hex and non-strings", () => {
    expect(parseEwkbPoint("01e9030000000000000000f03f00000000000000400000000000000840")).toBeNull();
    // LINESTRING type (2) with the same length as a point
    expect(parseEwkbPoint("0102000000000000000000f03f0000000000000040")).toBeNull();
    expect(parseEwkbPoint("0101000020E6100000956588635D005F40")).toBeNull();
    expect(parseEwkbPoint("zz")).toBeNull();
    expect(parseEwkbPoint(null)).toBeNull();
    expect(parseEwkbPoint({ type: "Point", coordinates: [1, 2] })).toBeNull();
  });
});

describe("isLatLng", () => {
  it("accepts finite WGS84 points only", () => {
    expect(isLatLng({ lng: 124, lat: 11 })).toBe(true);
    expect(isLatLng({ lng: 181, lat: 11 })).toBe(false);
    expect(isLatLng({ lng: 124, lat: Number.NaN })).toBe(false);
    expect(isLatLng({ lng: "124", lat: 11 })).toBe(false);
    expect(isLatLng(null)).toBe(false);
  });
});

describe("haversineMeters", () => {
  it("is zero for the same point and about 111 km per degree of latitude", () => {
    const a = { lng: 124, lat: 11 };
    expect(haversineMeters(a, a)).toBe(0);
    expect(haversineMeters(a, { lng: 124, lat: 12 })).toBeGreaterThan(111_000);
    expect(haversineMeters(a, { lng: 124, lat: 12 })).toBeLessThan(111_400);
  });
});

describe("formatDistance", () => {
  it("shows metres under 1 km and one decimal above", () => {
    expect(formatDistance(850.4)).toBe("850 m");
    expect(formatDistance(1000)).toBe("1.0 km");
    expect(formatDistance(3249)).toBe("3.2 km");
    expect(formatDistance(-1)).toBe("");
  });
});

describe("quoteIsFresh", () => {
  const now = new Date("2026-12-03T10:00:00Z");
  it("leaves a margin for the order to reach the server", () => {
    expect(quoteIsFresh("2026-12-03T10:05:00Z", now)).toBe(true);
    expect(quoteIsFresh("2026-12-03T10:00:20Z", now)).toBe(false);
    expect(quoteIsFresh("2026-12-03T09:59:00Z", now)).toBe(false);
    expect(quoteIsFresh("not a date", now)).toBe(false);
  });
});

describe("PHASE1_BOGO.mapCenter", () => {
  it("is inside the seeded Bogo zone boundary", () => {
    const sql = readFileSync(
      new URL("../../../../supabase/migrations/20251127140001_profiles_service_zones_rls.sql", import.meta.url),
      "utf8",
    );
    const m = /POLYGON\(\(([^)]*)\)\)/.exec(sql);
    expect(m).not.toBeNull();
    const pts = m![1]!.split(",").map((p) => p.trim().split(/\s+/).map(Number) as [number, number]);
    const lngs = pts.map((p) => p[0]);
    const lats = pts.map((p) => p[1]);
    const { lng, lat } = PHASE1_BOGO.mapCenter;
    expect(lng).toBeGreaterThan(Math.min(...lngs));
    expect(lng).toBeLessThan(Math.max(...lngs));
    expect(lat).toBeGreaterThan(Math.min(...lats));
    expect(lat).toBeLessThan(Math.max(...lats));
  });
});
