import type { LatLng } from "@norte/shared";

/*
 * F2.7 admin Stores page: reading the pin ops type in (latitude, longitude), and the link to check it on a map.
 * Pure, so it is tested without a server.
 */

/** Bogo sits near 11.05 N, 124.0 E: latitude is the smaller number, a swapped pair is a common slip. */
export function parseStorePin(latText: string, lngText: string): { pin: LatLng } | { error: string } {
  const lat = Number.parseFloat(latText.trim());
  const lng = Number.parseFloat(lngText.trim());
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return { error: "Enter the latitude and longitude." };
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return { error: "That isn't a place on the map." };
  if (Math.abs(lat) > Math.abs(lng) && Math.abs(lng) <= 90) {
    return { error: "Latitude and longitude look swapped (Bogo is about 11.05, 124.00)." };
  }
  return { pin: { lat, lng } };
}

/** "11.051 124.005" or "11.051, 124.005" pasted from a map app, split into the two fields. */
export function splitPastedPin(text: string): { lat: string; lng: string } | null {
  const m = text.trim().match(/^(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)$/);
  return m ? { lat: m[1] as string, lng: m[2] as string } : null;
}

export function mapsLink(pin: LatLng): string {
  return `https://www.google.com/maps/search/?api=1&query=${pin.lat},${pin.lng}`;
}
