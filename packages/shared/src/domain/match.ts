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