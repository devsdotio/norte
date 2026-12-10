import { z } from "zod";
import { vehicleTierSchema } from "./schemas";

export const matchedRiderSchema = z.object({
  riderId: z.string().uuid(),
  vehicleTier: vehicleTierSchema,
  distanceMeters: z.number().nonnegative(),
  availableFloatCentavos: z.number().int().nonnegative(),
  pabiliEnabled: z.boolean(),
  padeliverEnabled: z.boolean(),
});

export type MatchedRider = z.infer<typeof matchedRiderSchema>;

/** Default search radius (meters) for Bogo pilot rider picker. */
export const DEFAULT_MATCH_RADIUS_METERS = 8_000;
/**
 * Matching only offers riders whose last location is newer than this
 * (`last_location_at > now() - interval '5 minutes'` in the matching and quote
 * RPCs, ADR-032). Change both together.
 */
export const RIDER_LOCATION_FRESH_MS = 5 * 60_000;

/**
 * How ops should read a rider's presence:
 * - `online`: online and sharing a fresh location, so matching can offer them jobs;
 * - `stale`: marked online but no location for longer than {@link RIDER_LOCATION_FRESH_MS}
 *   (phone locked, app closed or no signal), so matching skips them;
 * - `offline`.
 */
export type RiderPresenceState = "online" | "stale" | "offline";

export function riderPresenceState(
  presence: { online: boolean; lastLocationAt: string | Date | null },
  now: Date = new Date(),
): RiderPresenceState {
  if (!presence.online) return "offline";
  if (presence.lastLocationAt == null) return "stale";
  const at = new Date(presence.lastLocationAt).getTime();
  if (Number.isNaN(at)) return "stale";
  return now.getTime() - at < RIDER_LOCATION_FRESH_MS ? "online" : "stale";
}
