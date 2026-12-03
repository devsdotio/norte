import { describe, expect, it } from "vitest";
import { KycStatus, VehicleTier } from "./enums";
import {
  KycDocumentReviewStatus,
  PHASE1_KYC_DOCUMENTS,
  UNIT_PHOTO_KIND,
  requiredKycKindsForTier,
} from "./kyc";
import { nextRiderStep, riderAreaAccess, type RiderOnboardingState } from "./rider-onboarding";

const complete: RiderOnboardingState = {
  kycStatus: KycStatus.Draft,
  vehicleTier: VehicleTier.MotoFleet,
  hasIdentity: true,
  documents: [...PHASE1_KYC_DOCUMENTS, UNIT_PHOTO_KIND].map((kind) => ({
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

  it("asks a bicycle rider only for a unit photo", () => {
    const tier = VehicleTier.MicroMobility;
    const documents = requiredKycKindsForTier(tier).map((kind) => ({
      kind,
      reviewStatus: KycDocumentReviewStatus.Pending,
    }));
    expect(nextRiderStep({ ...complete, vehicleTier: tier, documents, vehicle: null })).toBe(
      "vehicle",
    );
    const withPhoto = [...documents, { kind: UNIT_PHOTO_KIND, reviewStatus: KycDocumentReviewStatus.Pending }];
    expect(
      nextRiderStep({ ...complete, vehicleTier: tier, documents: withPhoto, vehicle: null }),
    ).toBe("review");
  });

  it("sends a rider without a unit photo to the Unit step", () => {
    const documents = complete.documents.filter((doc) => doc.kind !== UNIT_PHOTO_KIND);
    expect(nextRiderStep({ ...complete, documents })).toBe("vehicle");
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

describe("riderAreaAccess", () => {
  it("only gives approved riders the home screen", () => {
    const areas = Object.fromEntries(
      Object.values(KycStatus).map((status) => [status, riderAreaAccess(status, false)]),
    );
    expect(areas).toEqual({
      draft: "review",
      pending: "review",
      approved: "home",
      rejected: "review",
      resubmit: "review",
      suspended: "review",
    });
  });

  it("lets a rider who is no longer approved finish an errand already under way", () => {
    expect(riderAreaAccess(KycStatus.Suspended, true)).toBe("jobs");
    expect(riderAreaAccess(KycStatus.Approved, true)).toBe("home");
  });

  it("sends an account with no rider profile to registration", () => {
    expect(riderAreaAccess(null, false)).toBe("register");
    expect(riderAreaAccess(undefined, true)).toBe("register");
  });
});
