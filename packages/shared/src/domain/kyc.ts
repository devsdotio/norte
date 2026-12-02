import { VehicleTier } from "./enums";

/** Rider KYC uploads — private bucket `kyc-documents`; rows in `rider_kyc_documents`. */
export const KycDocumentKind = {
  GovernmentId: "government_id",
  DriversLicenseFront: "drivers_license_front",
  DriversLicenseBack: "drivers_license_back",
  VehicleOr: "vehicle_or",
  VehicleCr: "vehicle_cr",
  Selfie: "selfie",
} as const;

export type KycDocumentKind = (typeof KycDocumentKind)[keyof typeof KycDocumentKind];

/** Ops review state per document (`rider_kyc_documents.review_status`). */
export const KycDocumentReviewStatus = {
  Pending: "pending",
  Approved: "approved",
  Rejected: "rejected",
} as const;

export type KycDocumentReviewStatus =
  (typeof KycDocumentReviewStatus)[keyof typeof KycDocumentReviewStatus];

/** Stored on `rider_profiles.kyc_consent_version`; bump when the consent text changes. */
export const KYC_CONSENT_VERSION = "2026-12-01";

/** Rejections must tell the rider what to fix. Keep in sync with the DB check. */
export const KYC_REJECTION_NOTE_MIN_CHARS = 10;

/** Phase 1 uploads — all six are required for motorised tiers (2–4). */
export const PHASE1_KYC_DOCUMENTS: readonly KycDocumentKind[] = [
  KycDocumentKind.GovernmentId,
  KycDocumentKind.DriversLicenseFront,
  KycDocumentKind.DriversLicenseBack,
  KycDocumentKind.VehicleOr,
  KycDocumentKind.VehicleCr,
  KycDocumentKind.Selfie,
] as const;

/**
 * Tier 1 is a bicycle / e-bike: there is no driver's license, plate or
 * registration for the unit, so only identity checks apply.
 */
export function requiredKycKindsForTier(tier: VehicleTier): readonly KycDocumentKind[] {
  if (tier === VehicleTier.MicroMobility) {
    return [KycDocumentKind.GovernmentId, KycDocumentKind.Selfie];
  }
  return PHASE1_KYC_DOCUMENTS;
}

export const kycDocumentKindLabels: Record<KycDocumentKind, string> = {
  [KycDocumentKind.GovernmentId]: "Government ID",
  [KycDocumentKind.DriversLicenseFront]: "Driver's license — front",
  [KycDocumentKind.DriversLicenseBack]: "Driver's license — back",
  [KycDocumentKind.VehicleOr]: "Vehicle OR",
  [KycDocumentKind.VehicleCr]: "Vehicle CR",
  [KycDocumentKind.Selfie]: "Verification selfie",
};

export const kycDocumentKindHints: Record<KycDocumentKind, string> = {
  [KycDocumentKind.GovernmentId]: "Any valid ID with your photo — PhilID, passport, UMID.",
  [KycDocumentKind.DriversLicenseFront]: "Photo side with your name, license number and expiry.",
  [KycDocumentKind.DriversLicenseBack]: "Back side showing conditions and signature.",
  [KycDocumentKind.VehicleOr]: "Latest official receipt for this unit, number readable.",
  [KycDocumentKind.VehicleCr]: "Certificate of registration showing plate, engine and chassis.",
  [KycDocumentKind.Selfie]:
    "Look straight at the front camera in good light; we compare it to your license.",
};

/**
 * KYC photos are shrunk on the phone to this long edge before upload. A full
 * 12 MP photo does not fit the hosted Edge Function limits (256 MB, 2 s CPU);
 * 1280 px keeps text on IDs and plates readable and leaves CPU headroom
 * (measured ~1.2 s for a 1600 px photo on an idle machine). `kyc-upload` refuses anything
 * larger than KYC_UPLOAD_MAX_SOURCE_EDGE_PX — keep both files in step.
 */
export const KYC_PHOTO_MAX_EDGE_PX = 1280;
export const KYC_UPLOAD_MAX_SOURCE_EDGE_PX = 1600;

/** Target size for a capture, or null when it is already small enough. */
export function kycPhotoResize(
  width: number,
  height: number,
): { width: number } | { height: number } | null {
  if (!(width > 0 && height > 0)) return null;
  if (Math.max(width, height) <= KYC_PHOTO_MAX_EDGE_PX) return null;
  return width >= height ? { width: KYC_PHOTO_MAX_EDGE_PX } : { height: KYC_PHOTO_MAX_EDGE_PX };
}

/** Structured unit details — read straight off the license and OR/CR. */
export type VehicleDetailField =
  | "plateNumber"
  | "orNumber"
  | "crNumber"
  | "make"
  | "model"
  | "color"
  | "franchiseNumber"
  | "engineNumber"
  | "chassisNumber"
  | "licenseNumber"
  | "licenseExpiry";

export const kycVehicleFieldLabels: Record<VehicleDetailField, string> = {
  plateNumber: "Plate number",
  orNumber: "OR number",
  crNumber: "CR number",
  make: "Make (e.g. Honda)",
  model: "Model (e.g. Click 125)",
  color: "Color",
  franchiseNumber: "LTFRB / TODA franchise or body no.",
  engineNumber: "Engine number",
  chassisNumber: "Chassis number",
  licenseNumber: "Driver's license number",
  licenseExpiry: "License expiry (YYYY-MM-DD)",
};

/** Optional extras: collected when available, never block submission. */
export const OPTIONAL_VEHICLE_FIELDS: readonly VehicleDetailField[] = [
  "franchiseNumber",
  "engineNumber",
  "chassisNumber",
] as const;

export function requiredVehicleFieldsForTier(tier: VehicleTier): readonly VehicleDetailField[] {
  if (tier === VehicleTier.MicroMobility) return [];
  return [
    "plateNumber",
    "orNumber",
    "crNumber",
    "make",
    "model",
    "color",
    "licenseNumber",
    "licenseExpiry",
  ] as const;
}

export type VehicleDetailsInput = Partial<
  Record<VehicleDetailField, string | null | undefined>
>;

function hasValue(value: string | null | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

export function missingKycKinds(
  tier: VehicleTier,
  uploadedKinds: readonly KycDocumentKind[],
): KycDocumentKind[] {
  return requiredKycKindsForTier(tier).filter((kind) => !uploadedKinds.includes(kind));
}

export function missingVehicleFields(
  tier: VehicleTier,
  details: VehicleDetailsInput | null | undefined,
): VehicleDetailField[] {
  const required = requiredVehicleFieldsForTier(tier);
  if (!details) return [...required];
  return required.filter((field) => !hasValue(details[field]));
}

/**
 * Normalizes a plate, OR/CR or license number for cross-account comparison:
 * case- and punctuation-insensitive, O/0 and I/1 folded, short junk ignored.
 * Non-ASCII input gives no key: look-alike letters would otherwise slip past the
 * one-account rule. Mirrors `kyc_match_key` in SQL.
 */
export function normalizeKycMatchKey(value: string | null | undefined): string | null {
  const trimmed = (value ?? "").trim();
  if (!/^[A-Za-z0-9 ./-]+$/.test(trimmed)) return null;
  const normalized = trimmed.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (normalized.length < 4) return null;
  return normalized.replace(/O/g, "0").replace(/I/g, "1");
}

/** `licenseExpiry` is a plain `YYYY-MM-DD` string from the form / DB `date`. */
export function isLicenseExpired(licenseExpiry: string, today = new Date()): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(licenseExpiry.trim());
  if (!match) return false;
  const expiry = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  const current = new Date(
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()),
  );
  return expiry.getTime() < current.getTime();
}
