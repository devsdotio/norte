import { describe, expect, it } from "vitest";

import { friendlyRiderKycError, riderErrorKind } from "./rider-errors";

describe("friendlyRiderKycError", () => {
  it("maps technical RPC messages to what the rider should do", () => {
    expect(friendlyRiderKycError("vehicle details incomplete")).toMatch(/Unit step/);
    expect(friendlyRiderKycError("driver license is expired")).toMatch(/renew/i);
    expect(friendlyRiderKycError("KYC consent required")).toMatch(/consent box/i);
    expect(
      friendlyRiderKycError("missing or rejected KYC documents: selfie, vehicle_or"),
    ).toMatch(/Documents step/);
    expect(friendlyRiderKycError("invalid vehicle tier")).toMatch(/tier/i);
  });

  it("maps network and session failures", () => {
    expect(friendlyRiderKycError("TypeError: Network request failed")).toMatch(/connection/i);
    expect(friendlyRiderKycError("not authenticated")).toMatch(/sign in/i);
  });

  it("hides raw constraint errors", () => {
    expect(
      friendlyRiderKycError(
        'new row for relation "rider_identities" violates check constraint "rider_identities_first_name_check"',
      ),
    ).toMatch(/right format/);
  });

  it("passes through messages the RPCs already write for riders", () => {
    const sentence =
      "This plate number is already registered to another rider account. Contact Norte support if this is a mistake.";
    expect(friendlyRiderKycError(sentence)).toBe(sentence);
    expect(friendlyRiderKycError("Riders must be at least 18 years old.")).toBe(
      "Riders must be at least 18 years old.",
    );
  });

  it("falls back to a generic line for empty input", () => {
    expect(friendlyRiderKycError("")).toMatch(/try again/i);
    expect(friendlyRiderKycError(undefined)).toMatch(/try again/i);
  });
});

describe("riderErrorKind", () => {
  it("recognises the over-the-new-customer-limit refusal from rider_submit_receipt", () => {
    expect(riderErrorKind("over_new_customer_cap")).toBe("over_limit");
    expect(riderErrorKind("  over_new_customer_cap ")).toBe("over_limit");
  });

  it("returns null for any other message", () => {
    expect(riderErrorKind("errand not in purchasing")).toBeNull();
    expect(riderErrorKind("")).toBeNull();
    expect(riderErrorKind(undefined)).toBeNull();
  });
});

describe("riderErrorKind over budget (F6.5)", () => {
  it("recognises a receipt above the budget limit", () => {
    expect(riderErrorKind("over_budget_needs_approval")).toBe("over_budget");
    expect(riderErrorKind(" over_budget_needs_approval ")).toBe("over_budget");
  });
});
