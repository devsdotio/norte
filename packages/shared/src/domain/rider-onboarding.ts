import { KycStatus, type VehicleTier } from "./enums";
import {
  KycDocumentReviewStatus,
  UNIT_PHOTO_KIND,
  missingKycKinds,
  missingVehicleFields,
  type KycDocumentKind,
  type VehicleDetailsInput,
} from "./kyc";

/**
 * Which rider screens are open to this account (F1.8 / ADR-022).
 * - "home": approved — home, cash, online, jobs.
 * - "jobs": not approved but still carrying an errand (e.g. suspended mid-trip):
 *   only the jobs screen, to finish it (the server lets them settle).
 * - "review": submitted, sent back, rejected or suspended — the review screen.
 * - "register": no rider profile yet.
 * The server enforces the real rules; this keeps the app from showing a home
 * screen to someone ops has not approved.
 */
export type RiderArea = "home" | "jobs" | "review" | "register";

export function riderAreaAccess(
  kycStatus: KycStatus | null | undefined,
  hasActiveErrand: boolean,
): RiderArea {
  if (kycStatus == null) return "register";
  if (kycStatus === KycStatus.Approved) return "home";
  if (hasActiveErrand) return "jobs";
  return "review";
}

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
