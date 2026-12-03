import type { LatLng } from "@norte/shared";

/**
 * Turn-by-turn in the rider's own maps app (Google Maps, or the browser).
 * A plain directions link: no API key, no cost (ADR-025).
 */
export function directionsUrl(to: LatLng): string {
  const lat = to.lat.toFixed(6);
  const lng = to.lng.toFixed(6);
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`;
}
