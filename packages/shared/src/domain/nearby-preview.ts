/**
 * Nearby riders on the customer Home map (F5.2 preview, `nearby_riders_preview`). The server returns riders grouped
 * into ~250 m cells with a count and no ids, only cells holding 2+ riders, plus a `total` of every rider nearby (a
 * number with no position). This shapes that answer for the map.
 */

/** One grid cell from `nearby_riders_preview`. */
export type NearbyRiderCell = { lng: number; lat: number; riders: number };

/** Most cells the server returns (and the map draws). */
export const NEARBY_PREVIEW_MAX_CELLS = 12;

/** How often Home asks again while it is on screen. */
export const NEARBY_PREVIEW_REFRESH_MS = 30_000;

export type NearbyRiderSummary = {
  /** Riders across every cell. */
  total: number;
  /** One map pin per cell, busiest first. */
  pins: { id: string; lng: number; lat: number; riders: number }[];
  /** "3 riders nearby", "1 rider nearby", "No riders online nearby". */
  label: string;
};

/** `total` is the server's count of every rider nearby; without it, the riders in the cells are counted. */
export function summarizeNearbyRiders(cells: readonly NearbyRiderCell[], total?: number): NearbyRiderSummary {
  const usable = cells
    .filter((c) => Number.isFinite(c.lng) && Number.isFinite(c.lat) && c.riders > 0)
    .slice()
    .sort((a, b) => b.riders - a.riders)
    .slice(0, NEARBY_PREVIEW_MAX_CELLS);
  const inCells = usable.reduce((sum, c) => sum + Math.floor(c.riders), 0);
  const count = total != null && Number.isFinite(total) ? Math.max(Math.floor(total), inCells) : inCells;
  return {
    total: count,
    pins: usable.map((c) => ({
      id: `cell:${c.lng.toFixed(5)},${c.lat.toFixed(5)}`,
      lng: c.lng,
      lat: c.lat,
      riders: Math.floor(c.riders),
    })),
    label:
      count === 0 ? "No riders online nearby" : `${count} ${count === 1 ? "rider" : "riders"} nearby`,
  };
}
