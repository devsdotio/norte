import { PHASE1_BOGO, haversineMeters, type LatLng } from "@norte/shared";

/** Farther than this from the zone, the phone is somewhere else (travelling, testing): show the zone instead. */
export const HOME_GPS_MAX_FROM_ZONE_METERS = 30_000;

export type HomeMapCenterSource = "gps" | "place" | "zone";

/**
 * Where the Home map centres: the customer's own position when the phone shares it and it is in or near the zone;
 * else their saved place's pin; else the zone centre.
 */
export function pickHomeMapCenter(input: {
  gps: LatLng | null;
  placePin: LatLng | null;
}): { center: LatLng; source: HomeMapCenterSource } {
  const { gps, placePin } = input;
  if (gps && haversineMeters(gps, PHASE1_BOGO.mapCenter) <= HOME_GPS_MAX_FROM_ZONE_METERS) {
    return { center: gps, source: "gps" };
  }
  if (placePin) return { center: placePin, source: "place" };
  return { center: PHASE1_BOGO.mapCenter, source: "zone" };
}
