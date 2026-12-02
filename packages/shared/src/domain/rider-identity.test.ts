import { describe, expect, it } from "vitest";
import { PHASE1_BOGO } from "../config/pilot-bogo";
import { KycStatus } from "./enums";
import {
  GovernmentIdType,
  ageInYears,
  canEditKyc,
  canWorkAsRider,
  governmentIdNumberHints,
  governmentIdTypeLabels,
  isGovernmentIdType,
  validateRiderIdentity,
  type RiderIdentityInput,
} from "./rider-identity";

const today = new Date("2026-12-01T00:00:00.000Z");

const valid: RiderIdentityInput = {
  firstName: "Juan",
  middleName: null,
  lastName: "Dela Cruz",
  birthdate: "1998-05-20",
  governmentIdType: GovernmentIdType.PhilSys,
  governmentIdNumber: "1234-5678-9012-3456",
};

describe("ageInYears", () => {
  it("counts completed years", () => {
    expect(ageInYears("2008-12-01", today)).toBe(18);
    expect(ageInYears("2008-12-02", today)).toBe(17);
    expect(ageInYears("2008-11-30", today)).toBe(18);
  });

  it("rejects malformed and impossible dates", () => {
    expect(ageInYears("05/20/1998", today)).toBeNull();
    expect(ageInYears("2000-02-31", today)).toBeNull();
  });
});

describe("validateRiderIdentity", () => {
  it("accepts a complete identity", () => {
    expect(validateRiderIdentity(valid, today)).toEqual({});
  });

  it("reports every missing field", () => {
    const errors = validateRiderIdentity(
      {
        firstName: " ",
        lastName: "",
        birthdate: "",
        governmentIdType: null,
        governmentIdNumber: "--",
      },
      today,
    );
    expect(Object.keys(errors).sort()).toEqual([
      "birthdate",
      "firstName",
      "governmentIdNumber",
      "governmentIdType",
      "lastName",
    ]);
  });

  it("blocks riders below the minimum age", () => {
    const errors = validateRiderIdentity({ ...valid, birthdate: "2010-01-01" }, today);
    expect(errors.birthdate).toContain(String(PHASE1_BOGO.riderMinAgeYears));
  });

  it("catches an implausible birth year", () => {
    expect(
      validateRiderIdentity({ ...valid, birthdate: "1898-05-20" }, today).birthdate,
    ).toBeDefined();
  });
});

describe("government ID types", () => {
  it("labels every type", () => {
    for (const type of Object.values(GovernmentIdType)) {
      expect(governmentIdTypeLabels[type].length).toBeGreaterThan(0);
      expect(isGovernmentIdType(type)).toBe(true);
    }
    expect(isGovernmentIdType("library_card")).toBe(false);
  });

  it("explains which number to type for every type, with an example that passes", () => {
    for (const type of Object.values(GovernmentIdType)) {
      const hint = governmentIdNumberHints[type];
      expect(hint.label.length).toBeGreaterThan(0);
      expect(hint.where.length).toBeGreaterThan(0);
      expect(
        validateRiderIdentity({ ...valid, governmentIdType: type, governmentIdNumber: hint.example }, today)
          .governmentIdNumber,
      ).toBeUndefined();
    }
  });
});

describe("KYC status gates", () => {
  it("only lets a rider edit before review or after being sent back", () => {
    const editable = Object.values(KycStatus).filter(canEditKyc).sort();
    expect(editable).toEqual([KycStatus.Draft, KycStatus.Rejected, KycStatus.Resubmit].sort());
  });

  it("only lets approved riders work", () => {
    expect(Object.values(KycStatus).filter(canWorkAsRider)).toEqual([KycStatus.Approved]);
  });
});
