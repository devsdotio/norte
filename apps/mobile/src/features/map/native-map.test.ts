import { describe, expect, it } from "vitest";

import type { MapPin } from "./map-html";
import { chooseMapEngine, cleanPins, deltaToZoom, fitFor, regionAround, zoomToDelta } from "./native-map";

describe("chooseMapEngine", () => {
  it("keeps the WebView in Expo Go on every platform", () => {
    expect(chooseMapEngine({ os: "android", expoGo: true, androidKeyConfigured: true, nativeModule: true })).toBe("webview");
    expect(chooseMapEngine({ os: "ios", expoGo: true, androidKeyConfigured: true, nativeModule: true })).toBe("webview");
  });
  it("uses the native Google map on Android only when the build has a key", () => {
    expect(chooseMapEngine({ os: "android", expoGo: false, androidKeyConfigured: true, nativeModule: true })).toBe("native");
    expect(chooseMapEngine({ os: "android", expoGo: false, androidKeyConfigured: false, nativeModule: true })).toBe("webview");
  });
  it("uses Apple Maps on iOS builds (no key needed)", () => {
    expect(chooseMapEngine({ os: "ios", expoGo: false, androidKeyConfigured: false, nativeModule: true })).toBe("native");
  });
  it("keeps the WebView when the installed build has no native map module", () => {
    expect(chooseMapEngine({ os: "android", expoGo: false, androidKeyConfigured: true, nativeModule: false })).toBe("webview");
    expect(chooseMapEngine({ os: "ios", expoGo: false, androidKeyConfigured: true, nativeModule: false })).toBe("webview");
  });
  it("never picks native for other platforms", () => {
    expect(chooseMapEngine({ os: "web", expoGo: false, androidKeyConfigured: true, nativeModule: true })).toBe("webview");
  });
});

describe("zoom and region", () => {
  it("round-trips zoom through the delta", () => {
    for (const z of [5, 12, 15, 17.5]) expect(deltaToZoom(zoomToDelta(z))).toBeCloseTo(z, 6);
  });
  it("halves the delta per zoom level", () => {
    expect(zoomToDelta(16) / zoomToDelta(15)).toBeCloseTo(0.5, 9);
  });
  it("falls back to zoom 15 for bad input", () => {
    expect(zoomToDelta(Number.NaN)).toBe(zoomToDelta(15));
    expect(deltaToZoom(0)).toBe(15);
    expect(deltaToZoom(-1)).toBe(15);
  });
  it("centres the region on the point", () => {
    const r = regionAround({ lng: 124.0057, lat: 11.0517 }, 15);
    expect(r.latitude).toBe(11.0517);
    expect(r.longitude).toBe(124.0057);
    expect(r.latitudeDelta).toBe(r.longitudeDelta);
  });
});

describe("cleanPins", () => {
  it("drops pins that are not real points or of an unknown kind", () => {
    const pins = [
      { id: "a", kind: "dropoff", lng: 124, lat: 11 },
      { id: "b", kind: "pickup", lng: Number.NaN, lat: 11 },
      { id: "c", kind: "rider", lng: 200, lat: 11 },
      { id: "d", kind: "boat", lng: 124, lat: 11 },
    ] as unknown as MapPin[];
    expect(cleanPins(pins).map((p) => p.id)).toEqual(["a"]);
  });
  it("keeps a label only when it is a short count", () => {
    const out = cleanPins([
      { id: "a", kind: "rider", lng: 124, lat: 11, label: "12" },
      { id: "b", kind: "rider", lng: 124, lat: 11, label: "99+" },
      { id: "c", kind: "rider", lng: 124, lat: 11, label: "<b>hi</b>" },
    ]);
    expect(out.map((p) => p.label)).toEqual(["12", "99+", undefined]);
  });
  it("cuts ids to 64 characters and handles no pins", () => {
    expect(cleanPins([{ id: "x".repeat(80), kind: "pickup", lng: 1, lat: 1 }])[0]?.id).toHaveLength(64);
    expect(cleanPins(undefined)).toEqual([]);
  });
});

describe("fitFor", () => {
  it("does nothing without pins", () => {
    expect(fitFor([], 15)).toEqual({ kind: "none" });
  });
  it("centres on one pin at street zoom or closer", () => {
    const fit = fitFor([{ id: "a", kind: "dropoff", lng: 124, lat: 11 }], 12);
    expect(fit.kind).toBe("center");
    if (fit.kind === "center") expect(deltaToZoom(fit.region.longitudeDelta)).toBeCloseTo(15, 6);
    const closer = fitFor([{ id: "a", kind: "dropoff", lng: 124, lat: 11 }], 17);
    if (closer.kind === "center") expect(deltaToZoom(closer.region.longitudeDelta)).toBeCloseTo(17, 6);
  });
  it("treats pins in the same spot like one pin", () => {
    const fit = fitFor(
      [
        { id: "a", kind: "dropoff", lng: 124, lat: 11 },
        { id: "b", kind: "pickup", lng: 124.0001, lat: 11.0001 },
      ],
      15,
    );
    expect(fit.kind).toBe("center");
  });
  it("fits bounds for pins apart", () => {
    const fit = fitFor(
      [
        { id: "a", kind: "dropoff", lng: 124, lat: 11 },
        { id: "b", kind: "pickup", lng: 124.01, lat: 11.01 },
      ],
      15,
    );
    expect(fit).toEqual({
      kind: "bounds",
      coordinates: [
        { latitude: 11, longitude: 124 },
        { latitude: 11.01, longitude: 124.01 },
      ],
    });
  });
});
