import { describe, expect, it } from "vitest";

import { buildMapHtml, serializeMapCommand, type MapPin } from "./map-html";

/**
 * Runs the map page's own script against a fake MapLibre, to check how pins behave across setPins calls
 * (F5.3: the customer's rider pin moves in place every 15 s, the map isn't redrawn and the camera stays put).
 */
type FakeMarker = { options: { element?: object; color?: string }; lngLat: { lng: number; lat: number }; removed: boolean; el: { dataset: Record<string, string> } };

function loadPage(opts: { reduceMotion?: boolean } = {}) {
  const html = buildMapHtml({
    center: { lng: 124.0057, lat: 11.0517 },
    zoom: 15,
    interactive: false,
    colors: { dropoff: "#FF7A59", pickup: "#3760F8", rider: "#12141F" },
  });
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  const script = scripts[scripts.length - 1]?.[1];
  if (!script) throw new Error("no page script");

  const markers: FakeMarker[] = [];
  const camera: string[] = [];
  const frames: ((t: number) => void)[] = [];
  let view = { west: 123.9, east: 124.1, south: 10.9, north: 11.2 };

  class Marker {
    m: FakeMarker;
    constructor(options: FakeMarker["options"]) {
      this.m = { options, lngLat: { lng: 0, lat: 0 }, removed: false, el: { dataset: {} } };
      markers.push(this.m);
    }
    setLngLat([lng, lat]: [number, number]) {
      this.m.lngLat = { lng, lat };
      return this;
    }
    getLngLat() {
      return this.m.lngLat;
    }
    addTo() {
      return this;
    }
    getElement() {
      return this.m.el;
    }
    remove() {
      this.m.removed = true;
    }
  }
  class LngLatBounds {
    pts: [number, number][] = [];
    extend(p: [number, number]) {
      this.pts.push(p);
    }
    getCenter() {
      return { lng: this.pts[0]?.[0] ?? 0, lat: this.pts[0]?.[1] ?? 0 };
    }
  }
  const handlers: Record<string, () => void> = {};
  class FakeMap {
    on(name: string, fn: () => void) {
      handlers[name] = fn;
    }
    once() {}
    setPadding() {}
    triggerRepaint() {}
    resize() {}
    getZoom() {
      return 15;
    }
    getCenter() {
      return { lng: 124, lat: 11 };
    }
    getBounds() {
      return {
        contains: ([lng, lat]: [number, number]) =>
          lng >= view.west && lng <= view.east && lat >= view.south && lat <= view.north,
      };
    }
    fitBounds(_b: unknown, o: { duration: number }) {
      camera.push(`fit:${o.duration}`);
    }
    easeTo(o: { duration: number }) {
      camera.push(`ease:${o.duration}`);
    }
    jumpTo() {
      camera.push("jump");
    }
  }

  const win: Record<string, unknown> = {
    maplibregl: { Map: FakeMap, Marker, LngLatBounds },
    addEventListener() {},
    matchMedia: (q: string) => ({ matches: q.includes("reduced-motion") && opts.reduceMotion === true }),
    requestAnimationFrame: (fn: (t: number) => void) => frames.push(fn),
    devicePixelRatio: 1,
  };
  win.parent = win;
  const fakeEl = () => ({ style: { setProperty() {} }, dataset: {}, appendChild() {}, className: "", innerHTML: "", textContent: "" });
  const doc = { addEventListener() {}, createElement: fakeEl };
  // The page reads globals off window; run it with window's names in scope.
  new Function("window", "document", "maplibregl", "requestAnimationFrame", "cancelAnimationFrame", "setTimeout", script)(
    win,
    doc,
    win.maplibregl,
    win.requestAnimationFrame,
    () => {},
    () => 0,
  );
  const run = (win.norteMap as { run: (c: unknown) => void }).run;
  return {
    markers,
    camera,
    setView: (v: typeof view) => (view = v),
    setPins: (pins: MapPin[], fit = true) => run(JSON.parse(serializeMapCommand({ cmd: "setPins", pins, fit }))),
    /** Runs animation frames until none are left, 250 ms apart (at most `max` frames). */
    flush: (max = 100) => {
      let t = 1;
      for (let i = 0; i < max && frames.length; i++) {
        const f = frames.shift()!;
        f(t);
        t += 250;
      }
    },
  };
}

const store: MapPin = { id: "pickup", kind: "pickup", lng: 124.0, lat: 11.05 };
const door: MapPin = { id: "dropoff", kind: "dropoff", lng: 124.01, lat: 11.06 };
const rider = (lng: number, lat: number): MapPin => ({ id: "rider:live", kind: "rider", lng, lat });

describe("map pins across updates (F5.3 live rider)", () => {
  it("moves a pin with the same id in place instead of drawing it again", () => {
    const page = loadPage();
    page.setPins([store, door, rider(124.002, 11.052)]);
    expect(page.markers).toHaveLength(3);
    page.setPins([store, door, rider(124.003, 11.053)]);
    page.flush();
    expect(page.markers).toHaveLength(3);
    expect(page.markers.some((m) => m.removed)).toBe(false);
    expect(page.markers[2]?.lngLat).toEqual({ lng: 124.003, lat: 11.053 });
  });

  it("glides between fixes over several frames", () => {
    const page = loadPage();
    page.setPins([rider(124.0, 11.05)]);
    page.setPins([rider(124.004, 11.05)]);
    // First frame starts the clock; after the second (250 ms in) the marker is part way, not yet there.
    page.flush(2);
    const mid = page.markers[0]!.lngLat.lng;
    expect(mid).toBeGreaterThan(124.0);
    expect(mid).toBeLessThan(124.004);
    page.flush();
    expect(page.markers[0]?.lngLat.lng).toBe(124.004);
  });

  it("jumps instead of gliding with reduced motion or a far move", () => {
    const page = loadPage({ reduceMotion: true });
    page.setPins([rider(124.0, 11.05)]);
    page.setPins([rider(124.001, 11.05)]);
    expect(page.markers[0]?.lngLat.lng).toBe(124.001);

    const far = loadPage();
    far.setPins([rider(124.0, 11.05)]);
    far.setPins([rider(124.1, 11.05)]);
    expect(far.markers[0]?.lngLat.lng).toBe(124.1);
  });

  it("fits once, then leaves the camera alone while every pin stays in view", () => {
    const page = loadPage();
    page.setPins([store, door, rider(124.002, 11.052)]);
    expect(page.camera).toEqual(["fit:0"]);
    page.setPins([store, door, rider(124.003, 11.053)]);
    expect(page.camera).toEqual(["fit:0"]);
    // The rider rides out of view: refit, smoothly.
    page.setView({ west: 123.99, east: 124.02, south: 11.04, north: 11.07 });
    page.setPins([store, door, rider(124.05, 11.053)]);
    expect(page.camera).toEqual(["fit:0", "fit:500"]);
  });

  it("refits when a pin appears or goes away, and removes pins no longer sent", () => {
    const page = loadPage();
    page.setPins([store, door]);
    page.setPins([store, door, rider(124.002, 11.052)]);
    expect(page.camera).toHaveLength(2);
    page.setPins([store, door]);
    expect(page.camera).toHaveLength(3);
    expect(page.markers[2]?.removed).toBe(true);
  });

  it("redraws a pin whose kind or badge changed, and keeps two pins that share an id", () => {
    const page = loadPage();
    page.setPins([{ id: "x", kind: "rider", lng: 124, lat: 11, label: "2" }]);
    page.setPins([{ id: "x", kind: "rider", lng: 124, lat: 11, label: "3" }]);
    expect(page.markers[0]?.removed).toBe(true);
    expect(page.markers).toHaveLength(2);

    const dup = loadPage();
    dup.setPins([
      { id: "same", kind: "pickup", lng: 124, lat: 11 },
      { id: "same", kind: "dropoff", lng: 124.01, lat: 11.01 },
    ]);
    expect(dup.markers.filter((m) => !m.removed)).toHaveLength(2);
  });

  it("draws a single rider as its own marker, not as a pin like the drop-off (both are coral)", () => {
    const page = loadPage();
    page.setPins([store, door, rider(124.002, 11.052)]);
    expect(page.markers.map((m) => m.options.element != null)).toEqual([false, false, true]);
  });
});
