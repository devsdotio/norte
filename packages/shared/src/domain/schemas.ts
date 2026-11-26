import { z } from "zod";
import { ServiceVertical, UserRole, VehicleTier } from "./enums";

export const vehicleTierSchema = z.nativeEnum(VehicleTier);
export const serviceVerticalSchema = z.nativeEnum(ServiceVertical);
export const userRoleSchema = z.nativeEnum(UserRole);

export const serviceZoneSchema = z.object({
  id: z.string().uuid(),
  slug: z.string().min(1),
  name: z.string().min(1),
  /** ISO 3166-2 or internal code, e.g. bogo-city */
  municipalityCode: z.string().min(1),
  enabled: z.boolean(),
  phase: z.union([z.literal(1), z.literal(2)]),
});

export type ServiceZone = z.infer<typeof serviceZoneSchema>;