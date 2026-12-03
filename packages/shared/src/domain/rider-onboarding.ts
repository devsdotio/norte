import { KycStatus, type VehicleTier } from "./enums";
import {
  KycDocumentReviewStatus,
  UNIT_PHOTO_KIND,
  missingKycKinds,
  missingVehicleFields,
  type KycDocumentKind,
  type VehicleDetailsInput,
} from "./kyc";

/** Where a signed-in rider belongs when the app opens. */
export type RiderStep = "tier" | "profile" | "documents" | "vehicle" | "review" | "home";

export type RiderOnboardingState = {
  kycStatus: KycStatus;
  vehicleTier: VehicleTier;
  hasIdentity: boolean;
  documents: readonly { kind: KycDocumentKind; reviewStatus: KycDocumentReviewStatus }[];
  vehicle: VehicleDetailsInput | null;
};

/** `null` = signed in but not registered as a rider yet. */
export function nextRiderStep(state: RiderOnboardingState | null): RiderStep {
  if (!state) return "tier";
  if (state.kycStatus === KycStatus.Approved) return "home";
  // Anything past draft shows the review screen with per-document remarks.
  if (state.kycStatus !== KycStatus.Draft) return "review";

  if (!state.hasIdentity) return "profile";
  // A rejected photo counts as missing until it is retaken.
  const usable = state.documents
    .filter((doc) => doc.reviewStatus !== KycDocumentReviewStatus.Rejected)
    .map((doc) => doc.kind);
  if (missingKycKinds(state.vehicleTier, usable).length > 0) return "documents";
  // Every tier photographs its unit on the Unit step (ADR-021).
  if (!usable.includes(UNIT_PHOTO_KIND)) return "vehicle";
  if (missingVehicleFields(state.vehicleTier, state.vehicle).length > 0) return "vehicle";
  return "review";
}
