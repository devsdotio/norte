import { describe, expect, it } from "vitest";
import { KycDocumentKind, PHASE1_REQUIRED_KYC_DOCUMENTS } from "./kyc";
import { riderKycDocumentSchema } from "./schemas";

describe("PHASE1_REQUIRED_KYC_DOCUMENTS", () => {
  it("lists government ID and license for pilot", () => {
    expect(PHASE1_REQUIRED_KYC_DOCUMENTS).toContain(KycDocumentKind.GovernmentId);
    expect(PHASE1_REQUIRED_KYC_DOCUMENTS).toContain(KycDocumentKind.DriversLicense);
    expect(PHASE1_REQUIRED_KYC_DOCUMENTS.length).toBe(2);
  });
});

describe("riderKycDocumentSchema", () => {
  it("accepts a metadata row", () => {
    const result = riderKycDocumentSchema.safeParse({
      id: "550e8400-e29b-41d4-a716-446655440002",
      riderId: "550e8400-e29b-41d4-a716-446655440001",
      kind: KycDocumentKind.GovernmentId,
      storagePath: "550e8400-e29b-41d4-a716-446655440001/government_id.jpg",
      mimeType: "image/jpeg",
      uploadedAt: "2026-11-28T00:00:00.000Z",
    });
    expect(result.success).toBe(true);
  });
});