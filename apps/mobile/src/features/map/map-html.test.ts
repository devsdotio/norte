import { describe, expect, it } from "vitest";

import {
  MAPLIBRE,
  OPENFREEMAP_STYLE,
  buildMapHtml,
  injectableCommand,
  parseMapMessage,
  serializeMapCommand,
} from "./map-html";

const colors = { dropoff: "#FF7A59", pickup: "#3760F8", rider: "#12141F" };
const opts = { center: { lng: 124.0057, lat: 11.0517 }, zoom: 15, interactive: true, colors };

describe("buildMapHtml", () => {
  it("loads the pinned MapLibre build with integrity and the OpenFreeMap style", () => {
    const html = buildMapHtml(opts);
    expect(html).toContain(`src="${MAPLIBRE.js}" integrity="${MAPLIBRE.jsIntegrity}" crossorigin="anonymous"`);
    expect(html).toContain(`href="${MAPLIBRE.css}" integrity="${MAPLIBRE.cssIntegrity}"`);
    expect(MAPLIBRE.js).toContain(`@${MAPLIBRE.version}/`);
    expect(html).toContain(OPENFREEMAP_STYLE);
    expect(OPENFREEMAP_STYLE).toMatch(/^https:\/\/tiles\.openfreemap\.org\//);
  });

  it("keeps the OpenStreetMap attribution visible (not collapsed)", () => {
    expect(buildMapHtml(opts)).toContain("attributionControl: { compact: false }");
  });

  it("refuses colours or a centre that could break out of the page script", () => {
    expect(() => buildMapHtml({ ...opts, colors: { ...colors, rider: "red</script>" } })).toThrow();
    expect(() => buildMapHtml({ ...opts, center: { lng: Number.NaN, lat: 11 } })).toThrow();
    expect(() => buildMapHtml({ ...opts, center: { lng: 200, lat: 11 } })).toThrow();
  });
});

describe("parseMapMessage", () => {
  const msg = (m: object) => JSON.stringify({ source: "norte-map", ...m });

  it("accepts the page's ready, centre and error messages", () => {
    expect(parseMapMessage(msg({ type: "ready" }))).toEqual({ type: "ready" });
    expect(parseMapMessage(msg({ type: "center", lng: 124, lat: 11, zoom: 15 }))).toEqual({
      type: "center",
      lng: 124,
      lat: 11,
      zoom: 15,
    });
    expect(parseMapMessage(msg({ type: "error", message: "x" }))).toEqual({ type: "error", message: "x" });
  });

  it("ignores other sources, bad points, unknown types and junk", () => {
    expect(parseMapMessage(JSON.stringify({ source: "other", type: "ready" }))).toBeNull();
    expect(parseMapMessage(msg({ type: "center", lng: 999, lat: 11, zoom: 15 }))).toBeNull();
    expect(parseMapMessage(msg({ type: "center", lng: "124", lat: 11, zoom: 15 }))).toBeNull();
    expect(parseMapMessage(msg({ type: "navigate", url: "https://x" }))).toBeNull();
    expect(parseMapMessage("not json")).toBeNull();
    expect(parseMapMessage({ type: "ready" })).toBeNull();
    expect(parseMapMessage("x".repeat(5000))).toBeNull();
  });
});

describe("map commands", () => {
  it("drops pins that are not real points or known kinds", () => {
    const out = JSON.parse(
      serializeMapCommand({
        cmd: "setPins",
        fit: true,
        pins: [
          { id: "a", kind: "dropoff", lng: 124, lat: 11 },
          { id: "b", kind: "pickup", lng: Number.NaN, lat: 11 },
          { id: "c", kind: "evil" as never, lng: 124, lat: 11 },
        ],
      }),
    );
    expect(out).toEqual({
      source: "norte-host",
      cmd: "setPins",
      fit: true,
      pins: [{ id: "a", kind: "dropoff", lng: 124, lat: 11 }],
    });
  });

  it("injects a single guarded call", () => {
    const js = injectableCommand({ cmd: "flyTo", lng: 124, lat: 11, zoom: 17 });
    expect(js).toBe(
      'window.norteMap && window.norteMap.run({"source":"norte-host","cmd":"flyTo","lng":124,"lat":11,"zoom":17}); true;',
    );
    expect(injectableCommand({ cmd: "flyTo", lng: Number.NaN, lat: 11 })).toBe(
      "window.norteMap && window.norteMap.run(null); true;",
    );
  });

  it("escapes characters that end a JS line inside pin ids", () => {
    const js = injectableCommand({ cmd: "setPins", fit: false, pins: [{ id: "a b", kind: "rider", lng: 1, lat: 2 }] });
    expect(js).not.toContain(" ");
    expect(js).toContain("\\u2028");
  });
});
