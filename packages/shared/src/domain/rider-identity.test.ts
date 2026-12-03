import { describe, expect, it } from "vitest";
import { PHASE1_BOGO } from "../config/pilot-bogo";
import { KycStatus } from "./enums";
import {
  GOVERNMENT_ID_NUMBER_MAX_CHARS,
  GovernmentIdType,
  RIDER_NAME_MAX_CHARS,
  ageInYears,
  canEditKyc,
  canWorkAsRider,
  formatGovernmentIdNumber,
  governmentIdNumberMaxChars,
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

describe("validateRiderIdentity — name and ID number limits", () => {
  it("accepts names with accents, ñ, hyphens, apostrophes and periods", () => {
    expect(
      validateRiderIdentity(
        { ...valid, firstName: "Ma. Niña", middleName: "D'Souza", lastName: "Peña-Santos" },
        today,
      ),
    ).toEqual({});
  });

  it("rejects digits and symbols in any name", () => {
    const errors = validateRiderIdentity(
      { ...valid, firstName: "Juan2", middleName: "Cruz@", lastName: "Dela_Cruz" },
      today,
    );
    expect(errors.firstName).toMatch(/letters only/i);
    expect(errors.middleName).toMatch(/letters only/i);
    expect(errors.lastName).toMatch(/letters only/i);
  });

  it("caps names at RIDER_NAME_MAX_CHARS", () => {
    const long = "A".repeat(RIDER_NAME_MAX_CHARS + 1);
    const errors = validateRiderIdentity({ ...valid, firstName: long, middleName: long }, today);
    expect(errors.firstName).toContain(String(RIDER_NAME_MAX_CHARS));
    expect(errors.middleName).toContain(String(RIDER_NAME_MAX_CHARS));
  });

  it("leaves an empty middle name alone", () => {
    expect(validateRiderIdentity({ ...valid, middleName: "  " }, today)).toEqual({});
  });

  it("caps the ID number at GOVERNMENT_ID_NUMBER_MAX_CHARS", () => {
    const errors = validateRiderIdentity(
      { ...valid, governmentIdNumber: "1".repeat(GOVERNMENT_ID_NUMBER_MAX_CHARS + 1) },
      today,
    );
    expect(errors.governmentIdNumber).toContain(String(GOVERNMENT_ID_NUMBER_MAX_CHARS));
  });
});

describe("formatGovernmentIdNumber", () => {
  it("puts the dashes where each card prints them", () => {
    expect(formatGovernmentIdNumber(GovernmentIdType.PhilSys, "1234567890123456")).toBe(
      "1234-5678-9012-3456",
    );
    expect(formatGovernmentIdNumber(GovernmentIdType.DriversLicense, "n0123456789")).toBe(
      "N01-23-456789",
    );
    expect(formatGovernmentIdNumber(GovernmentIdType.Umid, "011112345678")).toBe("0111-1234567-8");
    expect(formatGovernmentIdNumber(GovernmentIdType.Passport, "p1234567a")).toBe("P1234567A");
  });

  it("formats while typing, without a trailing dash", () => {
    expect(formatGovernmentIdNumber(GovernmentIdType.PhilSys, "1234")).toBe("1234");
    expect(formatGovernmentIdNumber(GovernmentIdType.PhilSys, "12345")).toBe("1234-5");
    expect(formatGovernmentIdNumber(GovernmentIdType.PhilSys, "")).toBe("");
  });

  it("drops letters from numeric cards, symbols from all, and anything past the length", () => {
    expect(formatGovernmentIdNumber(GovernmentIdType.Prc, "No. 0123456789")).toBe("0123456");
    expect(formatGovernmentIdNumber(GovernmentIdType.PhilSys, "1234 5678 9012 3456 99")).toBe(
      "1234-5678-9012-3456",
    );
  });

  it("leaves every hint example as printed", () => {
    for (const type of Object.values(GovernmentIdType)) {
      const example = governmentIdNumberHints[type].example;
      expect(formatGovernmentIdNumber(type, example)).toBe(example);
      expect(example.length).toBeLessThanOrEqual(governmentIdNumberMaxChars(type));
    }
  });
});

describe("validateRiderIdentity — number length per ID type", () => {
  it("flags a PhilSys number that is short", () => {
    const errors = validateRiderIdentity({ ...valid, governmentIdNumber: "1234-5678" }, today);
    expect(errors.governmentIdNumber).toMatch(/16 digits/);
  });

  it("does not count voter's and postal IDs, whose length varies", () => {
    for (const type of [GovernmentIdType.Voters, GovernmentIdType.Postal]) {
      const errors = validateRiderIdentity(
        { ...valid, governmentIdType: type, governmentIdNumber: "AB12" },
        today,
      );
      expect(errors.governmentIdNumber).toBeUndefined();
    }
  });
});
