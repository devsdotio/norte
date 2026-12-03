/**
 * Map points shared by the apps (ADR-025). Distances that set a fee are always
 * measured by the server (`quote_delivery`); these helpers are for display only.
 */

import type { LatLng } from "../integrations/maps";

/** True for a finite WGS84 point. */
export function isLatLng(p: unknown): p is LatLng {
  if (p == null || typeof p !== "object") return false;
  const { lng, lat } = p as Record<string, unknown>;
  return (
    typeof lng === "number" &&
    typeof lat === "number" &&
    Number.isFinite(lng) &&
    Number.isFinite(lat) &&
    lng >= -180 &&
    lng <= 180 &&
    lat >= -90 &&
    lat <= 90
  );
}

/**
 * PostgREST returns a `geography(Point)` column as hex EWKB
 * (e.g. `0101000020E6100000…`). Returns null for anything that is not a 2D point.
 */
export function parseEwkbPoint(value: unknown): LatLng | null {
  if (typeof value !== "string") return null;
  const hex = value.trim();
  if (!/^[0-9a-fA-F]+$/.test(hex) || hex.length % 2 !== 0) return null;
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  if (bytes.length < 21) return null;

  const view = new DataView(bytes.buffer);
  const little = bytes[0] === 1;
  if (bytes[0] !== 0 && bytes[0] !== 1) return null;
  const type = view.getUint32(1, little);
  const hasSrid = (type & 0x20000000) !== 0;
  // Z or M flags (EWKB high bits or ISO 1000s) mean more than a 2D point.
  if ((type & 0xc0000000) !== 0 || (type & 0x0fffffff) !== 1) return null;

  const offset = hasSrid ? 9 : 5;
  if (bytes.length !== offset + 16) return null;
  const point = { lng: view.getFloat64(offset, little), lat: view.getFloat64(offset + 8, little) };
  return isLatLng(point) ? point : null;
}

const EARTH_RADIUS_M = 6_371_008.8;

/** Great-circle distance in metres (display and prototype only). */
export function haversineMeters(a: LatLng, b: LatLng): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** "850 m" or "3.2 km". */
export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return "";
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(Math.round(meters / 100) / 10).toFixed(1)} km`;
}

/**
 * Whether a quote can still be used, leaving `marginMs` for the order request
 * to reach the server. An unreadable expiry counts as expired.
 */
export function quoteIsFresh(expiresAt: string, now: Date = new Date(), marginMs = 30_000): boolean {
  const t = Date.parse(expiresAt);
  return Number.isFinite(t) && t - marginMs > now.getTime();
}
