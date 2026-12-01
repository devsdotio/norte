import { z } from "zod";
import {
  ErrandStatus,
  KycStatus,
  RequestKind,
  ServiceVertical,
  SettlementMode,
  UserRole,
  VehicleTier,
} from "./enums";
import { KycDocumentKind, KycDocumentReviewStatus } from "./kyc";

export const vehicleTierSchema = z.nativeEnum(VehicleTier);
export const serviceVerticalSchema = z.nativeEnum(ServiceVertical);
export const userRoleSchema = z.nativeEnum(UserRole);
export const requestKindSchema = z.nativeEnum(RequestKind);
export const settlementModeSchema = z.nativeEnum(SettlementMode);
export const errandStatusSchema = z.nativeEnum(ErrandStatus);

export const serviceZoneSchema = z.object({
  id: z.string().uuid(),
  slug: z.string().min(1),
  name: z.string().min(1),
  municipalityCode: z.string().min(1),
  enabled: z.boolean(),
  phase: z.union([z.literal(1), z.literal(2)]),
  deliveryFeeBasePhp: z.number().nonnegative().optional(),
});

export type ServiceZone = z.infer<typeof serviceZoneSchema>;

/** Row shape from API; `deliveryFeeBaseCentavos` in DB maps to optional Php field. */
export const serviceZoneRowSchema = serviceZoneSchema.extend({
  deliveryFeeBaseCentavos: z.number().int().nonnegative(),
});

export type ServiceZoneRow = z.infer<typeof serviceZoneRowSchema>;

export const profileSchema = z.object({
  id: z.string().uuid(),
  role: userRoleSchema,
  displayName: z.string(),
  phone: z.string().nullable(),
  locale: z.string(),
});

export type Profile = z.infer<typeof profileSchema>;

export const riderProfileSchema = z.object({
  profileId: z.string().uuid(),
  vehicleTier: vehicleTierSchema,
  kycStatus: z.nativeEnum(KycStatus),
  pabiliEnabled: z.boolean(),
  padeliverEnabled: z.boolean(),
});

export type RiderProfile = z.infer<typeof riderProfileSchema>;

export const riderKycDocumentSchema = z.object({
  id: z.string().uuid(),
  riderId: z.string().uuid(),
  kind: z.nativeEnum(KycDocumentKind),
  storagePath: z.string().min(1),
  mimeType: z.string().min(1),
  sha256: z.string().nullable().optional(),
  reviewStatus: z.nativeEnum(KycDocumentReviewStatus),
  reviewNote: z.string().nullable().optional(),
  uploadedAt: z.string().datetime(),
  reviewedAt: z.string().datetime().nullable().optional(),
});

export type RiderKycDocument = z.infer<typeof riderKycDocumentSchema>;

export const riderPresenceSchema = z.object({
  riderId: z.string().uuid(),
  zoneId: z.string().uuid().nullable(),
  online: z.boolean(),
  declaredCashCentavos: z.number().int().nonnegative(),
  reservedFloatCentavos: z.number().int().nonnegative(),
});

export type RiderPresence = z.infer<typeof riderPresenceSchema>;

export const riderFloatSchema = z.object({
  riderId: z.string().uuid(),
  declaredCashOnHandPhp: z.number().nonnegative(),
  tierCapPhp: z.number().positive(),
  reservedFloatPhp: z.number().nonnegative(),
});

export type RiderFloat = z.infer<typeof riderFloatSchema>;

export const pabiliRequestSchema = z.object({
  kind: z.literal(RequestKind.Pabili),
  description: z.string().min(3),
  category: z.enum(["food", "grocery", "pharmacy", "other"]),
  estimatedGoodsPhp: z.number().positive().max(500_000),
  pickupHint: z.string().optional(),
  dropoffLandmark: z.string().min(1),
  requiresAdvancePayment: z.boolean().default(false),
  settlementMode: settlementModeSchema,
  selectedRiderId: z.string().uuid().optional(),
});

export const padeliverRequestSchema = z.object({
  kind: z.literal(RequestKind.Padeliver),
  pickupLandmark: z.string().min(1),
  dropoffLandmark: z.string().min(1),
  cargoSize: z.enum(["backpack", "backseat", "multicab_sedan"]),
  sellerPaidNote: z.string().optional(),
  settlementMode: z.literal(SettlementMode.CustomerPaidSeller),
  selectedRiderId: z.string().uuid().optional(),
});

export const errandRequestSchema = z.discriminatedUnion("kind", [
  pabiliRequestSchema,
  padeliverRequestSchema,
]);

export type ErrandRequest = z.infer<typeof errandRequestSchema>;

/** Persisted errand row (DB/API); money fields in centavos. */
export const errandRowSchema = z.object({
  id: z.string().uuid(),
  zoneId: z.string().uuid(),
  customerId: z.string().uuid(),
  riderId: z.string().uuid().nullable(),
  kind: requestKindSchema,
  status: errandStatusSchema,
  settlementMode: settlementModeSchema,
  estimatedGoodsCentavos: z.number().int().nonnegative(),
  reservedFloatCentavos: z.number().int().nonnegative(),
  deliveryFeeCentavos: z.number().int().nonnegative(),
  description: z.string().nullable(),
  dropoffLandmark: z.string(),
  confirmExpiresAt: z.string().datetime().nullable().optional(),
});

export type ErrandRow = z.infer<typeof errandRowSchema>;