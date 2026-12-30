/**
 * The map page shown inside a WebView (phones) or an iframe (web): MapLibre GL JS
 * with OpenFreeMap's "liberty" style (ADR-025). No API key, works in Expo Go.
 *
 * Kept free of React Native imports so it can be unit-tested.
 */

import { brandColors, lightColors, onBrandColor } from "@norte/shared";

export type MapPinKind = "dropoff" | "pickup" | "rider";
/** `label`: a short count on a rider marker (riders around on the Home map); a rider without one is a single rider. */
export type MapPin = { id: string; kind: MapPinKind; lng: number; lat: number; label?: string };
/** Room to keep clear at each edge when fitting pins, e.g. under overlays drawn on the map. */
export type MapPadding = { top: number; right: number; bottom: number; left: number };
export type MapPoint = { lng: number; lat: number };

/** Pinned build + Subresource Integrity: the page runs exactly this file or nothing. */
export const MAPLIBRE = {
  version: "5.24.1",
  js: "https://unpkg.com/maplibre-gl@5.24.1/dist/maplibre-gl.js",
  jsIntegrity: "sha256-qcniqjbU1bY7Ex8nwScvGiiIPu7MDt3R4Nv65AM7x8k=",
  css: "https://unpkg.com/maplibre-gl@5.24.1/dist/maplibre-gl.css",
  cssIntegrity: "sha256-qx5w1Z7EBGW65+cDDaLzzPKBM/1QLmK9WY7vut/XpzI=",
} as const;

export const OPENFREEMAP_STYLE = "https://tiles.openfreemap.org/styles/liberty";

/** Messages the page sends to the app. */
export type MapMessage =
  | { type: "ready" }
  /** The map has finished drawing its tiles after the pins were set (the host stops showing "Loading map…"). */
  | { type: "drawn" }
  | { type: "center"; lng: number; lat: number; zoom: number }
  /** A marker was tapped; `id` is the pin id the host set. */
  | { type: "pin"; id: string }
  | { type: "error"; message: string };

/** Commands the app sends to the page. */
export type MapCommand =
  | { cmd: "setPins"; pins: MapPin[]; fit: boolean; padding?: MapPadding }
  | { cmd: "flyTo"; lng: number; lat: number; zoom?: number };

export const MAP_MESSAGE_SOURCE = "norte-map";
export const MAP_COMMAND_SOURCE = "norte-host";

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const inWorld = (lng: unknown, lat: unknown) =>
  finite(lng) && finite(lat) && Math.abs(lng) <= 180 && Math.abs(lat) <= 90;

/** Parses a message from the page; anything unexpected is ignored (null). */
export function parseMapMessage(raw: unknown): MapMessage | null {
  if (typeof raw !== "string" || raw.length > 2000) return null;
  let m: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed == null || typeof parsed !== "object") return null;
    m = parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  if (m.source !== MAP_MESSAGE_SOURCE) return null;
  if (m.type === "ready") return { type: "ready" };
  if (m.type === "drawn") return { type: "drawn" };
  if (m.type === "center" && inWorld(m.lng, m.lat) && finite(m.zoom)) {
    return { type: "center", lng: m.lng as number, lat: m.lat as number, zoom: m.zoom };
  }
  if (m.type === "pin" && typeof m.id === "string" && m.id.length > 0 && m.id.length <= 64) {
    return { type: "pin", id: m.id };
  }
  if (m.type === "error") {
    return { type: "error", message: typeof m.message === "string" ? m.message.slice(0, 200) : "map error" };
  }
  return null;
}

/** Serialises a command; drops pins that are not real points. */
export function serializeMapCommand(command: MapCommand): string {
  if (command.cmd === "setPins") {
    const pins = command.pins
      .filter((p) => inWorld(p.lng, p.lat) && ["dropoff", "pickup", "rider"].includes(p.kind))
      .map((p) => ({
        id: String(p.id).slice(0, 64),
        kind: p.kind,
        lng: p.lng,
        lat: p.lat,
        // Digits only, at most 3: the page draws it as text in a badge.
        ...(typeof p.label === "string" && /^[0-9]{1,3}\+?$/.test(p.label) ? { label: p.label } : {}),
      }));
    const pad = command.padding;
    const padOk =
      pad != null &&
      [pad.top, pad.right, pad.bottom, pad.left].every((n) => finite(n) && n >= 0 && n <= 300);
    return JSON.stringify({
      source: MAP_COMMAND_SOURCE,
      cmd: "setPins",
      pins,
      fit: command.fit === true,
      ...(padOk ? { padding: { top: pad.top, right: pad.right, bottom: pad.bottom, left: pad.left } } : {}),
    });
  }
  if (!inWorld(command.lng, command.lat)) return "null";
  return JSON.stringify({
    source: MAP_COMMAND_SOURCE,
    cmd: "flyTo",
    lng: command.lng,
    lat: command.lat,
    zoom: finite(command.zoom) ? command.zoom : null,
  });
}

/** JS to run in the WebView for a command (react-native-webview `injectJavaScript`). */
export function injectableCommand(command: MapCommand): string {
  // JSON of numbers and fixed strings only; escape U+2028/2029 anyway
  // (older engines end a JS line at them, even inside a string).
  const LINE_BREAKS = new RegExp("[\\u2028\\u2029]", "g");
  const json = serializeMapCommand(command).replace(LINE_BREAKS, (c) => "\\u" + c.charCodeAt(0).toString(16));
  return `window.norteMap && window.norteMap.run(${json}); true;`;
}

export type MapPageOptions = {
  center: MapPoint;
  zoom: number;
  interactive: boolean;
  /**
   * Map inside a scrolling screen: one finger (or the mouse wheel) keeps scrolling the page, two fingers
   * (or Ctrl + wheel) move the map. MapLibre `cooperativeGestures`.
   */
  cooperative?: boolean;
  /**
   * Parts of the map covered by the screen's own UI (px). The centre, `flyTo` and fits then use the clear part, so a
   * centred point sits in the middle of what the person actually sees. Each edge 0–300.
   */
  padding?: MapPadding;
  colors: Record<MapPinKind, string>;
};

function okPadding(pad: MapPadding | undefined): pad is MapPadding {
  return pad != null && [pad.top, pad.right, pad.bottom, pad.left].every((n) => finite(n) && n >= 0 && n <= 300);
}

const HEX = /^#[0-9a-fA-F]{6}$/;

export function buildMapHtml(opts: MapPageOptions): string {
  if (!inWorld(opts.center.lng, opts.center.lat)) throw new Error("map center is not a point");
  for (const c of Object.values(opts.colors)) {
    if (!HEX.test(c)) throw new Error(`map colour must be #rrggbb, got ${c}`);
  }
  const config = JSON.stringify({
    center: [opts.center.lng, opts.center.lat],
    zoom: finite(opts.zoom) ? opts.zoom : 15,
    interactive: opts.interactive === true,
    ...(opts.cooperative === true ? { cooperative: true } : {}),
    ...(okPadding(opts.padding)
      ? { padding: { top: opts.padding.top, right: opts.padding.right, bottom: opts.padding.bottom, left: opts.padding.left } }
      : {}),
    colors: opts.colors,
    style: OPENFREEMAP_STYLE,
    source: MAP_MESSAGE_SOURCE,
    hostSource: MAP_COMMAND_SOURCE,
  });

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<link rel="stylesheet" href="${MAPLIBRE.css}" integrity="${MAPLIBRE.cssIntegrity}" crossorigin="anonymous">
<style>
  html, body, #map { margin: 0; padding: 0; width: 100%; height: 100%; background: ${lightColors.muted}; }
  .maplibregl-ctrl-attrib { font: 10px/1.4 sans-serif; }
  .norte-rider { width: 40px; height: 48px; cursor: pointer; }
  .norte-rider .disc { position: absolute; left: 2px; top: 0; width: 36px; height: 36px; box-sizing: border-box;
    border-radius: 18px; border: 2.5px solid ${brandColors.white}; display: flex; align-items: center; justify-content: center;
    box-shadow: 0 3px 8px rgba(0,0,0,.35); }
  .norte-rider .disc svg { width: 22px; height: 22px; }
  .norte-rider .tip { position: absolute; left: 14px; top: 31px; width: 12px; height: 12px; transform: rotate(45deg);
    border-right: 2.5px solid ${brandColors.white}; border-bottom: 2.5px solid ${brandColors.white}; box-sizing: border-box; border-radius: 0 0 3px 0; }
  .norte-rider .count { position: absolute; right: -4px; top: -5px; min-width: 18px; height: 18px; padding: 0 4px;
    box-sizing: border-box; border-radius: 9px; background: ${brandColors.sunsetCoral}; color: ${onBrandColor.sunsetCoral}; border: 2px solid ${brandColors.white};
    font: 800 10px/14px system-ui, sans-serif; text-align: center; }
  .norte-rider .disc::after { content: ""; position: absolute; inset: -3px; border-radius: 999px;
    border: 2px solid var(--ring, ${brandColors.graphiteNavy}); opacity: 0; animation: norte-pulse 2.4s ease-out infinite; pointer-events: none; }
  @keyframes norte-pulse { 0% { transform: scale(1); opacity: .55; } 100% { transform: scale(2.1); opacity: 0; } }
  @media (prefers-reduced-motion: reduce) { .norte-rider .disc::after { animation: none; } }
</style>
</head>
<body>
<div id="map"></div>
<script src="${MAPLIBRE.js}" integrity="${MAPLIBRE.jsIntegrity}" crossorigin="anonymous"></script>
<script>
(function () {
  var cfg = ${config};
  function send(m) {
    m.source = cfg.source;
    var s = JSON.stringify(m);
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(s);
    else if (window.parent && window.parent !== window) window.parent.postMessage(s, "*");
  }
  if (!window.maplibregl) { send({ type: "error", message: "map-unavailable" }); return; }

  var ready = false;
  var map;
  // Creating the map throws when WebGL is unavailable (old phone, or too many maps open): report it, don't go blank.
  try {
  map = new maplibregl.Map({
    container: "map",
    style: cfg.style,
    center: cfg.center,
    zoom: cfg.zoom,
    interactive: cfg.interactive,
    attributionControl: { compact: false },
    dragRotate: false,
    pitchWithRotate: false,
    cooperativeGestures: cfg.cooperative === true
  });
  // Covered edges: the centre is the middle of the clear part (set before the first frame, so it opens there).
  if (cfg.padding) map.setPadding(cfg.padding);
  } catch (err) {
    send({ type: "error", message: "map-init: " + String((err && err.message) || err) });
    return;
  }
  if (cfg.interactive && map.touchZoomRotate) map.touchZoomRotate.disableRotation();
  // Redraw at the right size when the frame is resized or the screen's pixel ratio changes (browser zoom, a phone
  // emulator toggled), so the map never stays drawn into one corner of its box.
  window.addEventListener("resize", function () { map.resize(); });
  (function watchPixelRatio() {
    if (!window.matchMedia) return;
    var mq = window.matchMedia("(resolution: " + window.devicePixelRatio + "dppx)");
    var onChange = function () {
      if (map.setPixelRatio) map.setPixelRatio(window.devicePixelRatio);
      map.resize();
      if (mq.removeEventListener) mq.removeEventListener("change", onChange);
      else if (mq.removeListener) mq.removeListener(onChange);
      watchPixelRatio();
    };
    // Older Safari has only addListener.
    if (mq.addEventListener) mq.addEventListener("change", onChange);
    else if (mq.addListener) mq.addListener(onChange);
  })();
  map.on("load", function () { ready = true; send({ type: "ready" }); emitCenter(); });
  // A load that never finishes (style or tiles stuck on a bad connection) counts as a failure, so the app reloads.
  setTimeout(function () { if (!ready) send({ type: "error", message: "map-timeout" }); }, 12000);
  // Only a failure to load the map itself is fatal. A tile, glyph or sprite that fails (common on a weak signal) is
  // retried by the map and must not blank it; those errors carry a source or tile.
  map.on("error", function (e) {
    if (ready || (e && (e.tile || e.sourceId || e.source))) return;
    send({ type: "error", message: String((e && e.error && e.error.message) || "map error") });
  });
  function emitCenter() {
    var c = map.getCenter();
    send({ type: "center", lng: c.lng, lat: c.lat, zoom: map.getZoom() });
  }
  map.on("moveend", emitCenter);
  // Tap a rider marker to zoom in on that area. Through the map's own click (it turns phone taps into clicks;
  // a plain DOM click never fires on touch because the map cancels touchstart).
  var lastZoom = 0;
  function zoomToRider(target) {
    if (Date.now() - lastZoom < 400) return false;
    var el = target && target.closest ? target.closest(".norte-rider") : null;
    if (!el || !cfg.interactive) return false;
    var lng = Number(el.dataset.lng), lat = Number(el.dataset.lat);
    if (!ok(lng) || !ok(lat)) return false;
    lastZoom = Date.now();
    map.easeTo({ center: [lng, lat], zoom: Math.min(map.getZoom() + 1.5, 17), duration: 450 });
    return true;
  }
  // Tap any marker to tell the host which pin it was. Works on read-only maps too: the map's own click
  // (interactive map) and a plain DOM click (read-only map, where the map does not cancel touchstart).
  var lastPin = 0;
  function tapPin(target) {
    if (Date.now() - lastPin < 400) return false;
    var el = target && target.closest ? target.closest(".maplibregl-marker") : null;
    var id = el && el.dataset ? el.dataset.pinId : null;
    if (typeof id !== "string" || !id) return false;
    lastPin = Date.now();
    send({ type: "pin", id: id });
    return true;
  }
  map.on("click", function (e) {
    var t = e.originalEvent && e.originalEvent.target;
    zoomToRider(t);
    tapPin(t);
  });
  document.addEventListener("click", function (e) {
    zoomToRider(e.target);
    tapPin(e.target);
  }, true);

  // Markers by pin id, kept across setPins calls: a pin that comes back with the same id and look moves in place
  // (a live rider pin glides to its new fix) instead of being drawn again.
  var markers = {};
  var fittedOnce = false;
  var reduceMotion = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  function ok(n) { return typeof n === "number" && isFinite(n); }
  // Glide a marker to a new point over ~1 s. A jump of more than ~2 km (or reduced motion) just moves it.
  function glide(entry, lng, lat) {
    if (entry.anim) cancelAnimationFrame(entry.anim);
    entry.anim = null;
    var from = entry.marker.getLngLat();
    var far = Math.abs(lng - from.lng) > 0.02 || Math.abs(lat - from.lat) > 0.02;
    if (reduceMotion || far || !window.requestAnimationFrame) { entry.marker.setLngLat([lng, lat]); return; }
    var t0 = 0;
    function step(t) {
      if (!t0) t0 = t;
      var k = Math.min(1, (t - t0) / 1000);
      var e = k * (2 - k);
      entry.marker.setLngLat([from.lng + (lng - from.lng) * e, from.lat + (lat - from.lat) * e]);
      entry.anim = k < 1 ? requestAnimationFrame(step) : null;
    }
    entry.anim = requestAnimationFrame(step);
  }
  // Motorbike rider (static markup, no data in it).
  var RIDER_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="${brandColors.white}" stroke-width="2" stroke-linecap="round" ' +
    'stroke-linejoin="round"><circle cx="5" cy="16.5" r="3"/><circle cx="19" cy="16.5" r="3"/>' +
    '<path d="M5 16.5h4.5l3.5-5h3.5"/><path d="M14.5 6.5h2l2.5 10"/><path d="M8 11.5h4.5"/></svg>';
  // A rider marker pointing at the spot; with a label, how many riders are around it (approximate area, no ids).
  // A single rider has no count and no "tap to zoom", so no spot in its dataset.
  function badge(p) {
    var el = document.createElement("div");
    el.className = "norte-rider";
    var bg = cfg.colors[p.kind];
    var disc = document.createElement("div");
    disc.className = "disc";
    disc.style.background = bg;
    disc.innerHTML = RIDER_SVG;
    var tip = document.createElement("div");
    tip.className = "tip";
    tip.style.background = bg;
    el.appendChild(tip);
    el.appendChild(disc);
    el.style.setProperty("--ring", bg);
    if (typeof p.label === "string") {
      var count = document.createElement("div");
      count.className = "count";
      count.textContent = p.label;
      el.appendChild(count);
      el.dataset.lng = String(p.lng);
      el.dataset.lat = String(p.lat);
    }
    return el;
  }
  function setPins(pins, fit, padding) {
    var before = Object.keys(markers).sort().join("|");
    var next = {};
    var points = [];
    var bounds = new maplibregl.LngLatBounds();
    pins.forEach(function (p) {
      if (!ok(p.lng) || !ok(p.lat) || !cfg.colors[p.kind]) return;
      var id = String(p.id).slice(0, 64);
      // Two pins with one id both stay on the map (the second gets its own key).
      var key = id;
      for (var n = 2; next[key]; n++) key = id + "#" + n;
      var label = typeof p.label === "string" ? p.label : null;
      var entry = markers[key];
      if (entry && entry.kind === p.kind && entry.label === label) {
        var at = entry.marker.getLngLat();
        if (at.lng !== p.lng || at.lat !== p.lat || entry.anim) glide(entry, p.lng, p.lat);
        // A badge keeps its spot for "tap to zoom".
        var bel = entry.marker.getElement();
        if (bel && bel.dataset.lng !== undefined) { bel.dataset.lng = String(p.lng); bel.dataset.lat = String(p.lat); }
      } else {
        if (entry) { if (entry.anim) cancelAnimationFrame(entry.anim); entry.marker.remove(); }
        var marker = label !== null || p.kind === "rider"
          ? new maplibregl.Marker({ element: badge(p), anchor: "bottom" })
          : new maplibregl.Marker({ color: cfg.colors[p.kind] });
        marker.setLngLat([p.lng, p.lat]).addTo(map);
        var mel = marker.getElement();
        if (mel) mel.dataset.pinId = id;
        entry = { marker: marker, kind: p.kind, label: label, anim: null };
      }
      next[key] = entry;
      delete markers[key];
      points.push([p.lng, p.lat]);
      bounds.extend([p.lng, p.lat]);
    });
    Object.keys(markers).forEach(function (key) {
      var gone = markers[key];
      if (gone.anim) cancelAnimationFrame(gone.anim);
      gone.marker.remove();
    });
    markers = next;
    // Tell the host once everything in view has drawn; the repaint makes sure "idle" fires even if nothing moved.
    map.once("idle", function () { send({ type: "drawn" }); });
    map.triggerRepaint();
    if (!fit || points.length === 0) return;
    // The same pins, all still in view (a live rider pin moved a little): leave the camera where it is.
    var view = map.getBounds();
    var same = before === Object.keys(markers).sort().join("|");
    if (fittedOnce && same && points.every(function (pt) { return view.contains(pt); })) return;
    var duration = fittedOnce && !reduceMotion ? 500 : 0;
    fittedOnce = true;
    if (points.length === 1) map.easeTo({ center: bounds.getCenter(), zoom: Math.max(map.getZoom(), 15), duration: duration });
    else map.fitBounds(bounds, { padding: padding || 48, maxZoom: 16, duration: duration });
  }
  function run(c) {
    if (!c || c.source !== cfg.hostSource) return;
    if (c.cmd === "setPins" && Array.isArray(c.pins)) {
      var pd = c.padding;
      var padOk = pd && [pd.top, pd.right, pd.bottom, pd.left].every(ok);
      setPins(c.pins, c.fit === true, padOk ? pd : null);
    }
    else if (c.cmd === "flyTo" && ok(c.lng) && ok(c.lat)) {
      map.easeTo({ center: [c.lng, c.lat], zoom: ok(c.zoom) ? c.zoom : map.getZoom(), duration: 400 });
    }
  }
  window.norteMap = { run: run };
  // Web: commands arrive from the parent page.
  window.addEventListener("message", function (e) {
    if (e.source !== window.parent || typeof e.data !== "string") return;
    try { run(JSON.parse(e.data)); } catch (err) {}
  });
})();
</script>
</body>
</html>`;
}
