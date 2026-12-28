import { describe, expect, it } from "vitest";

import type { MapPin } from "./map-html";
import { PIN_GLIDE_MS, glidePoint, needsRefit, pinIdsKey, regionContains, type Region } from "./native-map";

const view: Region = { latitude: 11.05, longitude: 124.0, latitudeDelta: 0.02, longitudeDelta: 0.02 };
const store: MapPin = { id: "pickup", kind: "pickup", lng: 124.0, lat: 11.05 };
const rider = (lng: number, lat: number): MapPin => ({ id: "rider:live", kind: "rider", lng, lat });

describe("needsRefit (F5.3 live rider on the native map)", () => {
  const ids = pinIdsKey([store, rider(124.001, 11.051)]);

  it("fits the first time and while the view is unknown", () => {
    expect(needsRefit({ fittedOnce: false, previousIds: ids, pins: [store], view })).toBe(true);
    expect(needsRefit({ fittedOnce: true, previousIds: ids, pins: [store, rider(124.001, 11.051)], view: null })).toBe(true);
  });

  it("leaves the camera alone when the same pins move inside the view", () => {
    expect(needsRefit({ fittedOnce: true, previousIds: ids, pins: [store, rider(124.005, 11.055)], view })).toBe(false);
    // Order doesn't matter.
    expect(needsRefit({ fittedOnce: true, previousIds: ids, pins: [rider(124.005, 11.055), store], view })).toBe(false);
  });

  it("refits when the rider leaves the view, or a pin comes or goes", () => {
    expect(needsRefit({ fittedOnce: true, previousIds: ids, pins: [store, rider(124.02, 11.05)], view })).toBe(true);
    expect(needsRefit({ fittedOnce: true, previousIds: ids, pins: [store], view })).toBe(true);
    expect(needsRefit({ fittedOnce: true, previousIds: pinIdsKey([store]), pins: [store, rider(124.001, 11.05)], view })).toBe(true);
  });

  it("regionContains: inside the box, not past its edge", () => {
    expect(regionContains(view, { lng: 124.0099, lat: 11.0599 })).toBe(true);
    expect(regionContains(view, { lng: 124.0101, lat: 11.05 })).toBe(false);
  });
});

describe("glidePoint", () => {
  const a = { lng: 124.0, lat: 11.05 };
  const b = { lng: 124.004, lat: 11.054 };

  it("starts at the old fix, eases out, and lands exactly on the new one", () => {
    expect(glidePoint(a, b, 0)).toEqual(a);
    const mid = glidePoint(a, b, PIN_GLIDE_MS / 2);
    // Ease-out: three quarters of the way at half time.
    expect(mid.lng).toBeCloseTo(124.003, 6);
    expect(glidePoint(a, b, PIN_GLIDE_MS)).toEqual(b);
    expect(glidePoint(a, b, PIN_GLIDE_MS * 3)).toEqual(b);
  });

  it("jumps on a far move or a zero duration", () => {
    expect(glidePoint(a, { lng: 124.1, lat: 11.05 }, 10)).toEqual({ lng: 124.1, lat: 11.05 });
    expect(glidePoint(a, b, 10, 0)).toEqual(b);
  });
});
