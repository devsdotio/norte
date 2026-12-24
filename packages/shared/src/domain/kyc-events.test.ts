import { describe, expect, it } from "vitest";
import { KycDocumentKind } from "./kyc";
import { KycEventType, isAdverseKycEvent, isKycEventType, kycEventTitle } from "./kyc-events";

describe("KycEventType", () => {
  it("matches the rider_kyc_events check constraint", () => {
    expect(Object.values(KycEventType).sort()).toEqual(
      [
        "approved",
        "claims_released",
        "document_approved",
        "document_rejected",
        "kyc_purged",
        "rejected",
        "reinstated",
        "reopened",
        "sent_back",
        "submitted",
        "suspended",
      ].sort(),
    );
  });

  it("recognises known values only", () => {
    expect(isKycEventType("suspended")).toBe(true);
    expect(isKycEventType("deleted")).toBe(false);
  });
});

describe("kycEventTitle", () => {
  it("names the document a decision was about", () => {
    expect(kycEventTitle(KycEventType.DocumentRejected, KycDocumentKind.Selfie)).toBe(
      "Verification selfie needs a fix",
    );
  });

  it("falls back when the document is unknown", () => {
    expect(kycEventTitle(KycEventType.DocumentApproved, null)).toBe("A document approved");
  });

  it("titles account-level events", () => {
    expect(kycEventTitle(KycEventType.Suspended)).toBe("Account suspended");
    expect(kycEventTitle(KycEventType.Reinstated)).toBe("Account reinstated");
  });

  it("titles a send back (F1.10)", () => {
    expect(kycEventTitle(KycEventType.SentBack)).toBe("Sent back for changes");
  });
});

describe("isAdverseKycEvent", () => {
  it("flags rejections and suspensions", () => {
    expect(isAdverseKycEvent(KycEventType.Suspended)).toBe(true);
    expect(isAdverseKycEvent(KycEventType.DocumentRejected)).toBe(true);
    expect(isAdverseKycEvent(KycEventType.Approved)).toBe(false);
  });

  it("flags a send back so the rider sees what to fix", () => {
    expect(isAdverseKycEvent(KycEventType.SentBack)).toBe(true);
  });
});
