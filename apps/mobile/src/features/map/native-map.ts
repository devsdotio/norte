/**
 * Rules for the native map (react-native-maps; Google's Maps SDK on Android, Apple Maps on iOS), amended ADR-035.
 * Kept free of React Native imports so it can be unit-tested.
 *
 * Cost: map loads from Google's mobile SDK without a map ID are a no-cost SKU, so the app never uses a map ID
 * (cloud styling) and moving a marker on an open map is never a billable call.
 */

import type { MapPin, MapPoint } from "./map-html";

/** Which map a phone draws. */
export type MapEngine = "native" | "webview";

/**
 * Native when the build can draw it: it contains react-native-maps (a build older than the library does not), it is
 * not Expo Go (we don't control its key), and on Android only when the build was
 * made with a Google Maps key (without one the Google map is blank). iOS uses Apple Maps, which needs no key.
 * Anything else keeps the OpenFreeMap WebView (ADR-025), so a build without a key still has a working map.
 */
export function chooseMapEngine(opts: {
  os: string;
  expoGo: boolean;
  androidKeyConfigured: boolean;
  nativeModule: boolean;
}): MapEngine {
  if (opts.expoGo || !opts.nativeModule) return "webview";
  if (opts.os === "android") return opts.androidKeyConfigured ? "native" : "webview";
  if (opts.os === "ios") return "native";
  return "webview";
}

/** The map's region at a zoom level: Web-Mercator degrees of longitude across a ~360 pt wide view. */
const VIEW_WIDTH_PT = 360;
const TILE_PT = 256;

export type Region = { latitude: number; longitude: number; latitudeDelta: number; longitudeDelta: number };

export function zoomToDelta(zoom: number): number {
  const z = Number.isFinite(zoom) ? Math.min(Math.max(zoom, 1), 20) : 15;
  return (360 * VIEW_WIDTH_PT) / (TILE_PT * 2 ** z);
}

export function deltaToZoom(longitudeDelta: number): number {
  if (!Number.isFinite(longitudeDelta) || longitudeDelta <= 0) return 15;
  return Math.log2((360 * VIEW_WIDTH_PT) / (TILE_PT * longitudeDelta));
}

export function regionAround(point: MapPoint, zoom: number): Region {
  const d = zoomToDelta(zoom);
  return { latitude: point.lat, longitude: point.lng, latitudeDelta: d, longitudeDelta: d };
}

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const KINDS = new Set(["dropoff", "pickup", "rider"]);

/** Pins that are real points of a known kind; ids at most 64 chars; a label only as a short count (like the WebView). */
export function cleanPins(pins: readonly MapPin[] | undefined): MapPin[] {
  return (pins ?? [])
    .filter((p) => finite(p.lng) && finite(p.lat) && Math.abs(p.lng) <= 180 && Math.abs(p.lat) <= 90 && KINDS.has(p.kind))
    .map((p) => ({
      id: String(p.id).slice(0, 64),
      kind: p.kind,
      lng: p.lng,
      lat: p.lat,
      ...(typeof p.label === "string" && /^[0-9]{1,3}\+?$/.test(p.label) ? { label: p.label } : {}),
    }));
}

/** How the map should frame its pins after they change (`fitPins`). */
export type PinFit =
  | { kind: "none" }
  | { kind: "center"; region: Region }
  | { kind: "bounds"; coordinates: { latitude: number; longitude: number }[] };

/** Pins this close together (degrees, ~50 m) are framed like one pin, so a fit never zooms in past street level. */
const SAME_SPOT_DEG = 0.0005;

export function fitFor(pins: readonly MapPin[], currentZoom: number): PinFit {
  if (pins.length === 0) return { kind: "none" };
  const lats = pins.map((p) => p.lat);
  const lngs = pins.map((p) => p.lng);
  const spread = Math.max(Math.max(...lats) - Math.min(...lats), Math.max(...lngs) - Math.min(...lngs));
  if (pins.length === 1 || spread < SAME_SPOT_DEG) {
    const lat = (Math.max(...lats) + Math.min(...lats)) / 2;
    const lng = (Math.max(...lngs) + Math.min(...lngs)) / 2;
    return { kind: "center", region: regionAround({ lat, lng }, Math.max(currentZoom, 15)) };
  }
  return { kind: "bounds", coordinates: pins.map((p) => ({ latitude: p.lat, longitude: p.lng })) };
}

/** Default room around fitted pins, matching the WebView's 48 px. */
export const FIT_EDGE_PADDING = { top: 48, right: 48, bottom: 48, left: 48 } as const;

/** The ids of a pin list, in a fixed order, to tell "the same pins moved" from "a pin came or went". */
export function pinIdsKey(pins: readonly MapPin[]): string {
  return pins
    .map((p) => p.id)
    .sort()
    .join("|");
}

/** Whether a point is inside a region (its visible box). */
export function regionContains(region: Region, point: MapPoint): boolean {
  return (
    Math.abs(point.lat - region.latitude) <= region.latitudeDelta / 2 &&
    Math.abs(point.lng - region.longitude) <= region.longitudeDelta / 2
  );
}

/**
 * F5.3: after the first fit, refit only when a pin came or went, or one left the view. A live rider pin that
 * moves every 15 s inside the view leaves the camera alone (same rule as the WebView page).
 */
export function needsRefit(opts: {
  fittedOnce: boolean;
  previousIds: string | null;
  pins: readonly MapPin[];
  /** The visible region; null while unknown (then refit). */
  view: Region | null;
}): boolean {
  if (!opts.fittedOnce || opts.view == null) return true;
  if (opts.previousIds !== pinIdsKey(opts.pins)) return true;
  const view = opts.view;
  return !opts.pins.every((p) => regionContains(view, p));
}

/** Glide time between two fixes of a live pin. */
export const PIN_GLIDE_MS = 1000;
/** Moves farther than this (degrees, ~2 km) jump instead of gliding across town. */
export const PIN_GLIDE_MAX_DEG = 0.02;

/** Where a gliding pin is `elapsedMs` into a glide from `from` to `to` (ease-out; lands exactly on `to`). */
export function glidePoint(from: MapPoint, to: MapPoint, elapsedMs: number, durationMs = PIN_GLIDE_MS): MapPoint {
  const far = Math.abs(to.lng - from.lng) > PIN_GLIDE_MAX_DEG || Math.abs(to.lat - from.lat) > PIN_GLIDE_MAX_DEG;
  if (far || !(durationMs > 0) || !(elapsedMs < durationMs)) return { lng: to.lng, lat: to.lat };
  const k = Math.max(0, elapsedMs) / durationMs;
  const e = k * (2 - k);
  return { lng: from.lng + (to.lng - from.lng) * e, lat: from.lat + (to.lat - from.lat) * e };
}
