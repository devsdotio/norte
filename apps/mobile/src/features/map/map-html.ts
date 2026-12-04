/**
 * The map page shown inside a WebView (phones) or an iframe (web): MapLibre GL JS
 * with OpenFreeMap's "liberty" style (ADR-025). No API key, works in Expo Go.
 *
 * Kept free of React Native imports so it can be unit-tested.
 */

export type MapPinKind = "dropoff" | "pickup" | "rider";
export type MapPin = { id: string; kind: MapPinKind; lng: number; lat: number };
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
  | { type: "center"; lng: number; lat: number; zoom: number }
  | { type: "error"; message: string };

/** Commands the app sends to the page. */
export type MapCommand =
  | { cmd: "setPins"; pins: MapPin[]; fit: boolean }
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
  if (m.type === "center" && inWorld(m.lng, m.lat) && finite(m.zoom)) {
    return { type: "center", lng: m.lng as number, lat: m.lat as number, zoom: m.zoom };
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
      .map((p) => ({ id: String(p.id).slice(0, 64), kind: p.kind, lng: p.lng, lat: p.lat }));
    return JSON.stringify({ source: MAP_COMMAND_SOURCE, cmd: "setPins", pins, fit: command.fit === true });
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
  colors: Record<MapPinKind, string>;
};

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
  html, body, #map { margin: 0; padding: 0; width: 100%; height: 100%; background: #eef0f4; }
  .maplibregl-ctrl-attrib { font: 10px/1.4 sans-serif; }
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
  var map = new maplibregl.Map({
    container: "map",
    style: cfg.style,
    center: cfg.center,
    zoom: cfg.zoom,
    interactive: cfg.interactive,
    attributionControl: { compact: false },
    dragRotate: false,
    pitchWithRotate: false
  });
  if (cfg.interactive && map.touchZoomRotate) map.touchZoomRotate.disableRotation();
  map.on("load", function () { ready = true; send({ type: "ready" }); emitCenter(); });
  map.on("error", function (e) {
    if (!ready) send({ type: "error", message: String((e && e.error && e.error.message) || "map error") });
  });
  function emitCenter() {
    var c = map.getCenter();
    send({ type: "center", lng: c.lng, lat: c.lat, zoom: map.getZoom() });
  }
  map.on("moveend", emitCenter);

  var markers = [];
  function ok(n) { return typeof n === "number" && isFinite(n); }
  function setPins(pins, fit) {
    markers.forEach(function (m) { m.remove(); });
    markers = [];
    var bounds = new maplibregl.LngLatBounds();
    pins.forEach(function (p) {
      if (!ok(p.lng) || !ok(p.lat) || !cfg.colors[p.kind]) return;
      markers.push(new maplibregl.Marker({ color: cfg.colors[p.kind] }).setLngLat([p.lng, p.lat]).addTo(map));
      bounds.extend([p.lng, p.lat]);
    });
    if (!fit || markers.length === 0) return;
    if (markers.length === 1) map.jumpTo({ center: bounds.getCenter(), zoom: Math.max(map.getZoom(), 15) });
    else map.fitBounds(bounds, { padding: 48, maxZoom: 16, duration: 0 });
  }
  function run(c) {
    if (!c || c.source !== cfg.hostSource) return;
    if (c.cmd === "setPins" && Array.isArray(c.pins)) setPins(c.pins, c.fit === true);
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
