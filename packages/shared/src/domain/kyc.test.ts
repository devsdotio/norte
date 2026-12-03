import { describe, expect, it } from "vitest";
import { PHASE1_BOGO } from "../config/pilot-bogo";
import { VehicleTier } from "./enums";
import {
  KYC_REJECTION_NOTE_MIN_CHARS,
  KycDocumentKind,
  KycDocumentReviewStatus,
  PHASE1_KYC_DOCUMENTS,
  KYC_PHOTO_MAX_EDGE_PX,
  KYC_UPLOAD_MAX_SOURCE_EDGE_PX,
  formatDriversLicenseNumber,
  isLicenseExpired,
  kycPhotoResize,
  missingKycKinds,
  missingVehicleFields,
  normalizeKycMatchKey,
  requiredKycKindsForTier,
  requiredVehicleFieldsForTier,
  KYC_VEHICLE_TEXT_MAX_CHARS,
  UNIT_PHOTO_KIND,
  missingSubmitKycKinds,
  submitKycKindsForTier,
  validateRiderVehicle,
} from "./kyc";
import { riderKycDocumentSchema } from "./schemas";

describe("requiredKycKindsForTier", () => {
  it("asks motorised tiers for license sides, OR/CR and a selfie", () => {
    const kinds = requiredKycKindsForTier(VehicleTier.MotoFleet);
    expect(kinds).toContain(KycDocumentKind.DriversLicenseFront);
    expect(kinds).toContain(KycDocumentKind.DriversLicenseBack);
    expect(kinds).toContain(KycDocumentKind.VehicleOr);
    expect(kinds).toContain(KycDocumentKind.VehicleCr);
    expect(kinds).toContain(KycDocumentKind.Selfie);
    expect(kinds.length).toBe(PHASE1_KYC_DOCUMENTS.length);
    expect(kinds).toEqual(requiredKycKindsForTier(VehicleTier.LocalUtility));
    expect(kinds).toEqual(requiredKycKindsForTier(VehicleTier.FourWheel));
  });

  it("only asks bicycles for identity checks", () => {
    expect(requiredKycKindsForTier(VehicleTier.MicroMobility)).toEqual([
      KycDocumentKind.GovernmentId,
      KycDocumentKind.Selfie,
    ]);
  });
});

describe("missingKycKinds", () => {
  it("lists what is still missing for the tier", () => {
    expect(
      missingKycKinds(VehicleTier.MotoFleet, [
        KycDocumentKind.GovernmentId,
        KycDocumentKind.Selfie,
      ]),
    ).toEqual([
      KycDocumentKind.DriversLicenseFront,
      KycDocumentKind.DriversLicenseBack,
      KycDocumentKind.VehicleOr,
      KycDocumentKind.VehicleCr,
    ]);
  });

  it("is empty once every required document exists", () => {
    expect(missingKycKinds(VehicleTier.MicroMobility, PHASE1_KYC_DOCUMENTS)).toEqual([]);
  });
});

describe("requiredVehicleFieldsForTier", () => {
  it("requires plate, OR/CR, unit description and license for motorised tiers", () => {
    const fields = requiredVehicleFieldsForTier(VehicleTier.MotoFleet);
    expect(fields).toContain("plateNumber");
    expect(fields).toContain("orNumber");
    expect(fields).toContain("crNumber");
    expect(fields).toContain("licenseNumber");
    expect(fields).toContain("licenseExpiry");
    expect(fields).not.toContain("engineNumber");
    expect(fields).not.toContain("franchiseNumber");
  });

  it("requires nothing for a bicycle", () => {
    expect(requiredVehicleFieldsForTier(VehicleTier.MicroMobility)).toEqual([]);
  });
});

describe("missingVehicleFields", () => {
  it("reports every field when no details were saved", () => {
    expect(missingVehicleFields(VehicleTier.MotoFleet, null).length).toBe(
      requiredVehicleFieldsForTier(VehicleTier.MotoFleet).length,
    );
  });

  it("ignores whitespace and optional extras", () => {
    const missing = missingVehicleFields(VehicleTier.MotoFleet, {
      plateNumber: "GAB 1234",
      orNumber: "  ",
      crNumber: "CR-1",
      make: "Honda",
      model: "Click 125",
      color: "Black",
      licenseNumber: "N01-23-456789",
      licenseExpiry: "2030-04-01",
      franchiseNumber: null,
    });
    expect(missing).toEqual(["orNumber"]);
  });
});

describe("normalizeKycMatchKey", () => {
  it("ignores case, spacing and punctuation", () => {
    expect(normalizeKycMatchKey("gab 1234")).toBe("GAB1234");
    expect(normalizeKycMatchKey("GAB-1234")).toBe("GAB1234");
    expect(normalizeKycMatchKey(" N01-23-456789 ")).toBe("N0123456789");
  });

  it("treats O/0 and I/1 as the same character", () => {
    expect(normalizeKycMatchKey("NOI-23")).toBe(normalizeKycMatchKey("N01-23"));
  });

  it("gives no key for look-alike letters", () => {
    expect(normalizeKycMatchKey("\u042277-23-456789")).toBeNull();
    expect(normalizeKycMatchKey("\uFF11234567")).toBeNull();
  });

  it("ignores empty and junk values", () => {
    expect(normalizeKycMatchKey(null)).toBeNull();
    expect(normalizeKycMatchKey("  ")).toBeNull();
    expect(normalizeKycMatchKey("12")).toBeNull();
  });
});

describe("isLicenseExpired", () => {
  it("compares the expiry date to today", () => {
    const today = new Date("2026-12-01T00:00:00.000Z");
    expect(isLicenseExpired("2026-11-30", today)).toBe(true);
    expect(isLicenseExpired("2026-12-01", today)).toBe(false);
    expect(isLicenseExpired("2030-01-01", today)).toBe(false);
  });

  it("treats an unparseable date as not expired (server still validates)", () => {
    expect(isLicenseExpired("not-a-date")).toBe(false);
  });
});

describe("kycPhotoResize", () => {
  it("shrinks a 12 MP photo along its long edge", () => {
    expect(kycPhotoResize(4000, 3000)).toEqual({ width: KYC_PHOTO_MAX_EDGE_PX });
    expect(kycPhotoResize(3000, 4000)).toEqual({ height: KYC_PHOTO_MAX_EDGE_PX });
  });

  it("leaves small photos alone", () => {
    expect(kycPhotoResize(1280, 960)).toBeNull();
    expect(kycPhotoResize(800, 600)).toBeNull();
  });

  it("ignores unknown sizes (the server still checks)", () => {
    expect(kycPhotoResize(0, 0)).toBeNull();
    expect(kycPhotoResize(Number.NaN, 100)).toBeNull();
  });

  it("always produces something the server accepts", () => {
    expect(KYC_PHOTO_MAX_EDGE_PX).toBeLessThanOrEqual(KYC_UPLOAD_MAX_SOURCE_EDGE_PX);
  });
});

describe("pilot KYC constants", () => {
  it("keeps images for 12 months after deactivation", () => {
    expect(PHASE1_BOGO.kycRetentionMonthsAfterDeactivation).toBe(12);
  });

  it("requires a usable rejection reason", () => {
    expect(KYC_REJECTION_NOTE_MIN_CHARS).toBeGreaterThanOrEqual(10);
  });
});

describe("riderKycDocumentSchema", () => {
  it("accepts a reviewed selfie row", () => {
    const result = riderKycDocumentSchema.safeParse({
      id: "550e8400-e29b-41d4-a716-446655440002",
      riderId: "550e8400-e29b-41d4-a716-446655440001",
      kind: KycDocumentKind.Selfie,
      storagePath: "550e8400-e29b-41d4-a716-446655440001/selfie.jpg",
      mimeType: "image/jpeg",
      reviewStatus: KycDocumentReviewStatus.Pending,
      reviewNote: null,
      uploadedAt: "2026-11-28T00:00:00.000Z",
    });
    expect(result.success).toBe(true);
  });
});

describe("validateRiderVehicle", () => {
  const today = new Date("2026-12-01T00:00:00.000Z");
  const complete = {
    plateNumber: "GAB 1234",
    orNumber: "OR-55512",
    crNumber: "CR-88123",
    make: "Honda",
    model: "Click 125",
    color: "Black",
    licenseNumber: "N01-23-456789",
    licenseExpiry: "2030-04-01",
  };

  it("accepts a complete Tier 2 unit", () => {
    expect(validateRiderVehicle(VehicleTier.MotoFleet, complete, today)).toEqual({});
  });

  it("flags every empty required field", () => {
    const errors = validateRiderVehicle(VehicleTier.MotoFleet, {}, today);
    expect(Object.keys(errors).sort()).toEqual(
      [...requiredVehicleFieldsForTier(VehicleTier.MotoFleet)].sort(),
    );
  });

  it("asks nothing of Tier 1 but still checks what was typed", () => {
    expect(validateRiderVehicle(VehicleTier.MicroMobility, {}, today)).toEqual({});
    expect(
      validateRiderVehicle(
        VehicleTier.MicroMobility,
        { engineNumber: "X".repeat(KYC_VEHICLE_TEXT_MAX_CHARS + 1) },
        today,
      ).engineNumber,
    ).toBeDefined();
  });

  it("rejects plate and license numbers that give no match key", () => {
    const errors = validateRiderVehicle(
      VehicleTier.MotoFleet,
      { ...complete, plateNumber: "AB", licenseNumber: "Т77-23-456789" },
      today,
    );
    expect(errors.plateNumber).toMatch(/plate/i);
    expect(errors.licenseNumber).toMatch(/license/i);
  });

  it("rejects an expired, implausible or malformed expiry", () => {
    const check = (licenseExpiry: string) =>
      validateRiderVehicle(VehicleTier.MotoFleet, { ...complete, licenseExpiry }, today)
        .licenseExpiry;
    expect(check("2026-11-30")).toMatch(/expired/i);
    expect(check("2026-12-01")).toBeUndefined();
    expect(check("2050-01-01")).toMatch(/check/i);
    expect(check("2030-02-31")).toBeDefined();
  });

  it("caps text fields at KYC_VEHICLE_TEXT_MAX_CHARS", () => {
    const errors = validateRiderVehicle(
      VehicleTier.MotoFleet,
      { ...complete, orNumber: "9".repeat(KYC_VEHICLE_TEXT_MAX_CHARS + 1) },
      today,
    );
    expect(errors.orNumber).toContain(String(KYC_VEHICLE_TEXT_MAX_CHARS));
  });
});

describe("unit photo (ADR-021)", () => {
  it("is required at submit for every tier, after the Documents-step set", () => {
    for (const tier of [
      VehicleTier.MicroMobility,
      VehicleTier.MotoFleet,
      VehicleTier.LocalUtility,
      VehicleTier.FourWheel,
    ]) {
      expect(submitKycKindsForTier(tier)).toEqual([...requiredKycKindsForTier(tier), UNIT_PHOTO_KIND]);
    }
  });

  it("is not part of the Documents step", () => {
    expect(PHASE1_KYC_DOCUMENTS).not.toContain(UNIT_PHOTO_KIND);
    expect(missingKycKinds(VehicleTier.MotoFleet, PHASE1_KYC_DOCUMENTS)).toEqual([]);
  });

  it("is reported missing at submit until taken", () => {
    expect(missingSubmitKycKinds(VehicleTier.MotoFleet, PHASE1_KYC_DOCUMENTS)).toEqual([
      UNIT_PHOTO_KIND,
    ]);
    expect(
      missingSubmitKycKinds(VehicleTier.MicroMobility, [
        KycDocumentKind.GovernmentId,
        KycDocumentKind.Selfie,
        UNIT_PHOTO_KIND,
      ]),
    ).toEqual([]);
  });

  it("replaces make, model and color on the form", () => {
    const fields = requiredVehicleFieldsForTier(VehicleTier.MotoFleet);
    expect(fields).not.toContain("make");
    expect(fields).not.toContain("model");
    expect(fields).not.toContain("color");
  });
});

describe("driver's license number", () => {
  it("formats as printed", () => {
    expect(formatDriversLicenseNumber("n0123456789")).toBe("N01-23-456789");
    expect(formatDriversLicenseNumber("N01")).toBe("N01");
    expect(formatDriversLicenseNumber("N012")).toBe("N01-2");
    expect(formatDriversLicenseNumber("N01-23-456789-0")).toBe("N01-23-456789");
  });

  it("is refused when it is not 11 characters", () => {
    const errors = validateRiderVehicle(VehicleTier.MotoFleet, {
      plateNumber: "ABC 1234",
      orNumber: "123",
      crNumber: "456",
      licenseNumber: "N01-23",
      licenseExpiry: "2027-01-01",
    }, new Date("2026-12-01T00:00:00.000Z"));
    expect(errors.licenseNumber).toMatch(/11 characters/);
  });
});
