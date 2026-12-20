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
  it("accepts drawn, and the page sends it once the view is idle after pins are set", () => {
    expect(parseMapMessage(msg({ type: "drawn" }))).toEqual({ type: "drawn" });
    expect(parseMapMessage(JSON.stringify({ source: "other", type: "drawn" }))).toBeNull();
    const html = buildMapHtml(opts);
    expect(html).toContain('map.once("idle"');
    expect(html).toContain('send({ type: "drawn" })');
  });

  it("accepts a marker tap with a valid pin id and drops the rest", () => {
    expect(parseMapMessage(msg({ type: "pin", id: "rider:abc" }))).toEqual({ type: "pin", id: "rider:abc" });
    expect(parseMapMessage(msg({ type: "pin", id: "" }))).toBeNull();
    expect(parseMapMessage(msg({ type: "pin", id: 3 }))).toBeNull();
    expect(parseMapMessage(msg({ type: "pin", id: "x".repeat(65) }))).toBeNull();
    expect(parseMapMessage(msg({ type: "pin" }))).toBeNull();
  });

  it("tags markers with their pin id and sends a tap message", () => {
    const html = buildMapHtml(opts);
    expect(html).toContain("mel.dataset.pinId");
    expect(html).toContain('send({ type: "pin", id: id })');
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

describe("map badges and fit padding", () => {
  it("keeps a short numeric label and drops anything else", () => {
    const out = JSON.parse(
      serializeMapCommand({
        cmd: "setPins",
        fit: false,
        pins: [
          { id: "a", kind: "rider", lng: 124, lat: 11, label: "3" },
          { id: "b", kind: "rider", lng: 124, lat: 11, label: "<img>" },
          { id: "c", kind: "rider", lng: 124, lat: 11, label: "12345" },
        ],
      }),
    );
    expect(out.pins).toEqual([
      { id: "a", kind: "rider", lng: 124, lat: 11, label: "3" },
      { id: "b", kind: "rider", lng: 124, lat: 11 },
      { id: "c", kind: "rider", lng: 124, lat: 11 },
    ]);
  });

  it("sends padding only when every edge is a sane number", () => {
    const ok = JSON.parse(
      serializeMapCommand({ cmd: "setPins", fit: true, pins: [], padding: { top: 52, right: 28, bottom: 76, left: 28 } }),
    );
    expect(ok.padding).toEqual({ top: 52, right: 28, bottom: 76, left: 28 });
    const bad = JSON.parse(
      serializeMapCommand({ cmd: "setPins", fit: true, pins: [], padding: { top: Number.NaN, right: 0, bottom: 0, left: 0 } }),
    );
    expect(bad.padding).toBeUndefined();
  });
});

describe("cooperative map", () => {
  it("turns on cooperative gestures only when asked", () => {
    expect(buildMapHtml({ ...opts, cooperative: true })).toContain('"cooperative":true');
    expect(buildMapHtml(opts)).not.toContain('"cooperative":true');
  });
});

describe("map load errors", () => {
  it("does not treat a failed tile or source as a failed map", () => {
    expect(buildMapHtml(opts)).toContain("e.tile || e.sourceId || e.source");
  });

  it("gives up on a load that never finishes", () => {
    expect(buildMapHtml(opts)).toContain('"map-timeout"');
  });
});

describe("view padding (centre in the clear part)", () => {
  const base = { center: { lng: 124, lat: 11 }, zoom: 15, interactive: true, colors };

  it("passes valid padding to the page and applies it to the camera", () => {
    const html = buildMapHtml({ ...base, padding: { top: 120, right: 0, bottom: 0, left: 0 } });
    expect(html).toContain('"padding":{"top":120,"right":0,"bottom":0,"left":0}');
    expect(html).toContain("map.setPadding(cfg.padding)");
  });

  it("drops padding that is out of range", () => {
    expect(buildMapHtml({ ...base, padding: { top: -5, right: 0, bottom: 0, left: 0 } })).not.toContain('"padding"');
    expect(buildMapHtml({ ...base, padding: { top: 900, right: 0, bottom: 0, left: 0 } })).not.toContain('"padding"');
  });
});
