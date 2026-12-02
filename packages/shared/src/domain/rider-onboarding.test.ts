import { describe, expect, it } from "vitest";
import { KycStatus, VehicleTier } from "./enums";
import {
  KycDocumentReviewStatus,
  PHASE1_KYC_DOCUMENTS,
  requiredKycKindsForTier,
} from "./kyc";
import { nextRiderStep, type RiderOnboardingState } from "./rider-onboarding";

const complete: RiderOnboardingState = {
  kycStatus: KycStatus.Draft,
  vehicleTier: VehicleTier.MotoFleet,
  hasIdentity: true,
  documents: PHASE1_KYC_DOCUMENTS.map((kind) => ({
    kind,
    reviewStatus: KycDocumentReviewStatus.Pending,
  })),
  vehicle: {
    plateNumber: "GAB 1234",
    orNumber: "1",
    crNumber: "1",
    make: "Honda",
    model: "Click",
    color: "Black",
    licenseNumber: "N01-23-456789",
    licenseExpiry: "2031-01-01",
  },
};

describe("nextRiderStep", () => {
  it("starts new riders at the vehicle tier", () => {
    expect(nextRiderStep(null)).toBe("tier");
  });

  it("walks a draft through each missing step in order", () => {
    expect(nextRiderStep({ ...complete, hasIdentity: false, documents: [] })).toBe("profile");
    expect(nextRiderStep({ ...complete, documents: [] })).toBe("documents");
    expect(nextRiderStep({ ...complete, vehicle: null })).toBe("vehicle");
    expect(nextRiderStep(complete)).toBe("review");
  });

  it("sends a draft with a rejected photo back to documents", () => {
    const documents = complete.documents.map((doc, index) =>
      index === 0 ? { ...doc, reviewStatus: KycDocumentReviewStatus.Rejected } : doc,
    );
    expect(nextRiderStep({ ...complete, documents })).toBe("documents");
  });

  it("does not ask a bicycle rider for a vehicle", () => {
    const tier = VehicleTier.MicroMobility;
    const documents = requiredKycKindsForTier(tier).map((kind) => ({
      kind,
      reviewStatus: KycDocumentReviewStatus.Pending,
    }));
    expect(nextRiderStep({ ...complete, vehicleTier: tier, documents, vehicle: null })).toBe(
      "review",
    );
  });

  it("only lets approved riders reach home", () => {
    const steps = Object.fromEntries(
      Object.values(KycStatus).map((kycStatus) => [
        kycStatus,
        nextRiderStep({ ...complete, kycStatus }),
      ]),
    );
    expect(steps).toEqual({
      draft: "review",
      pending: "review",
      approved: "home",
      rejected: "review",
      resubmit: "review",
      suspended: "review",
    });
  });
});
