/** Rider KYC uploads — bucket `kyc-documents`; rows in `rider_kyc_documents`. */
export const KycDocumentKind = {
  GovernmentId: "government_id",
  DriversLicense: "drivers_license",
  VehicleRegistration: "vehicle_registration",
} as const;

export type KycDocumentKind = (typeof KycDocumentKind)[keyof typeof KycDocumentKind];

/** Minimum docs for Phase 1 Bogo pilot review. */
export const PHASE1_REQUIRED_KYC_DOCUMENTS: readonly KycDocumentKind[] = [
  KycDocumentKind.GovernmentId,
  KycDocumentKind.DriversLicense,
] as const;

export const kycDocumentKindLabels: Record<KycDocumentKind, string> = {
  [KycDocumentKind.GovernmentId]: "Valid government ID",
  [KycDocumentKind.DriversLicense]: "Driver's license",
  [KycDocumentKind.VehicleRegistration]: "Vehicle OR / CR",
};