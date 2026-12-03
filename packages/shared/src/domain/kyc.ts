import { VehicleTier } from "./enums";

/** Rider KYC uploads — private bucket `kyc-documents`; rows in `rider_kyc_documents`. */
export const KycDocumentKind = {
  GovernmentId: "government_id",
  DriversLicenseFront: "drivers_license_front",
  DriversLicenseBack: "drivers_license_back",
  VehicleOr: "vehicle_or",
  VehicleCr: "vehicle_cr",
  Selfie: "selfie",
  /** Taken on the Unit step, every tier (ADR-021): ops sees what the rider rides. */
  VehiclePhoto: "vehicle_photo",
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
export const KYC_CONSENT_VERSION = "2026-12-03";

/** Rejections must tell the rider what to fix. Keep in sync with the DB check. */
export const KYC_REJECTION_NOTE_MIN_CHARS = 10;

/** Documents-step uploads — all six are required for motorised tiers (2–4). */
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

/** Captured on the Unit step rather than the Documents step. */
export const UNIT_PHOTO_KIND = KycDocumentKind.VehiclePhoto;

/**
 * Every photo `rider_submit_kyc` needs: the Documents-step set for the tier
 * plus the unit photo. Mirrors `rider_required_kyc_kinds` in SQL.
 */
export function submitKycKindsForTier(tier: VehicleTier): readonly KycDocumentKind[] {
  return [...requiredKycKindsForTier(tier), UNIT_PHOTO_KIND];
}

export const kycDocumentKindLabels: Record<KycDocumentKind, string> = {
  [KycDocumentKind.GovernmentId]: "Government ID",
  [KycDocumentKind.DriversLicenseFront]: "Driver's license — front",
  [KycDocumentKind.DriversLicenseBack]: "Driver's license — back",
  [KycDocumentKind.VehicleOr]: "Vehicle OR",
  [KycDocumentKind.VehicleCr]: "Vehicle CR",
  [KycDocumentKind.Selfie]: "Verification selfie",
  [KycDocumentKind.VehiclePhoto]: "Unit photo",
};

export const kycDocumentKindHints: Record<KycDocumentKind, string> = {
  [KycDocumentKind.GovernmentId]: "Any valid ID with your photo — PhilID, passport, UMID.",
  [KycDocumentKind.DriversLicenseFront]: "Photo side with your name, license number and expiry.",
  [KycDocumentKind.DriversLicenseBack]: "Back side showing conditions and signature.",
  [KycDocumentKind.VehicleOr]: "Latest official receipt for this unit, number readable.",
  [KycDocumentKind.VehicleCr]: "Certificate of registration showing plate, engine and chassis.",
  [KycDocumentKind.Selfie]:
    "Look straight at the front camera in good light; we compare it to the photo on your ID.",
  [KycDocumentKind.VehiclePhoto]:
    "Your whole unit in frame, in daylight, with the plate readable if it has one.",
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
  licenseExpiry: "License expiry",
};

/** Optional extras: collected when available, never block submission. */
export const OPTIONAL_VEHICLE_FIELDS: readonly VehicleDetailField[] = [
  "franchiseNumber",
  "engineNumber",
  "chassisNumber",
] as const;

/**
 * Typed on the Unit step. Make, model and color are no longer asked: ops reads
 * them off the unit photo. The columns stay for rows saved before.
 */
export function requiredVehicleFieldsForTier(tier: VehicleTier): readonly VehicleDetailField[] {
  if (tier === VehicleTier.MicroMobility) return [];
  return [
    "plateNumber",
    "orNumber",
    "crNumber",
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

/** What submit still needs; a rejected photo counts as missing until retaken. */
export function missingSubmitKycKinds(
  tier: VehicleTier,
  uploadedKinds: readonly KycDocumentKind[],
): KycDocumentKind[] {
  return submitKycKindsForTier(tier).filter((kind) => !uploadedKinds.includes(kind));
}

/** Documents-step photos still missing (the unit photo is the Unit step's). */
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

/** Longest value `rider_save_vehicle` accepts for any unit text field. */
export const KYC_VEHICLE_TEXT_MAX_CHARS = 60;
/** Licenses expiring later than this are a typo. Mirrors `current_date + 7305` in SQL. */
export const LICENSE_EXPIRY_MAX_DAYS = 7305;

export type VehicleDetailErrors = Partial<Record<VehicleDetailField, string>>;

const VEHICLE_REQUIRED_MESSAGE: Record<VehicleDetailField, string> = {
  plateNumber: "Enter the plate number as printed on your OR/CR.",
  orNumber: "Enter the OR number from your official receipt.",
  crNumber: "Enter the CR number from your certificate of registration.",
  make: "Enter the make, e.g. Honda.",
  model: "Enter the model, e.g. Click 125.",
  color: "Enter the color of your unit.",
  franchiseNumber: "Enter the franchise or body number.",
  engineNumber: "Enter the engine number.",
  chassisNumber: "Enter the chassis number.",
  licenseNumber: "Enter your driver's license number.",
  licenseExpiry: "Choose the expiry date printed on your license.",
};

/** Strict `YYYY-MM-DD`; rejects rollovers such as 2030-02-31. */
function parseCalendarDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

/**
 * Field-by-field check of the unit form (F1.8). A draft may be saved with
 * gaps, but the form shows every problem before the rider moves on, so submit
 * never fails on something the rider could have fixed here. The server repeats
 * these checks in `rider_save_vehicle` and `rider_assert_kyc_complete`.
 */
/** LTO license numbers: one letter and ten digits, printed `N01-23-456789`. */
export const DRIVERS_LICENSE_NUMBER_LENGTH = 11;

/** Formats a driver's license number as printed: `N01-23-456789`. */
export function formatDriversLicenseNumber(raw: string): string {
  const kept = raw.toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, DRIVERS_LICENSE_NUMBER_LENGTH);
  return [kept.slice(0, 3), kept.slice(3, 5), kept.slice(5)].filter(Boolean).join("-");
}

export function validateRiderVehicle(
  tier: VehicleTier,
  details: VehicleDetailsInput,
  today = new Date(),
): VehicleDetailErrors {
  const errors: VehicleDetailErrors = {};
  const required = requiredVehicleFieldsForTier(tier);
  const fields = [...required, ...OPTIONAL_VEHICLE_FIELDS];

  for (const field of fields) {
    const value = (details[field] ?? "").trim();
    if (value.length === 0) {
      if (required.includes(field)) errors[field] = VEHICLE_REQUIRED_MESSAGE[field];
      continue;
    }
    if (value.length > KYC_VEHICLE_TEXT_MAX_CHARS) {
      errors[field] = `Keep this to ${KYC_VEHICLE_TEXT_MAX_CHARS} characters or fewer.`;
      continue;
    }
    if (field === "plateNumber" && normalizeKycMatchKey(value) === null) {
      errors[field] = "Enter the full plate number using letters, numbers, spaces or dashes.";
    }
    if (field === "licenseNumber") {
      if (normalizeKycMatchKey(value) === null) {
        errors[field] =
          "Enter the full driver's license number using letters, numbers, spaces or dashes.";
      } else if (value.replace(/[^0-9A-Za-z]/g, "").length !== DRIVERS_LICENSE_NUMBER_LENGTH) {
        errors[field] = `A license number has ${DRIVERS_LICENSE_NUMBER_LENGTH} characters, like N01-23-456789.`;
      }
    }
    if (field === "licenseExpiry") {
      const expiry = parseCalendarDate(value);
      const start = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
      if (!expiry) {
        errors[field] = "Choose the expiry date printed on your license.";
      } else if (expiry.getTime() < start) {
        errors[field] = "This license has expired — renew it before applying.";
      } else if (expiry.getTime() > start + LICENSE_EXPIRY_MAX_DAYS * 86_400_000) {
        errors[field] = "Check the license expiry date.";
      }
    }
  }

  return errors;
}
