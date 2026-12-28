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

describe("friendlyRiderKycError — PayMongo top-ups (F6.3)", () => {
  it("passes the Pay with GCash switch message through", () => {
    const off = "Paying online is off. Ask Norte, or send a GCash reference instead.";
    expect(friendlyRiderKycError(off)).toBe(off);
  });

  it("passes the start amount limits through", () => {
    expect(friendlyRiderKycError("Top up at least ₱100.")).toBe("Top up at least ₱100.");
    expect(friendlyRiderKycError("Top up at most ₱5,000 at a time.")).toBe("Top up at most ₱5,000 at a time.");
  });

  it("maps a cancel for a top-up that isn't the rider's", () => {
    expect(friendlyRiderKycError("top-up not found")).toMatch(/couldn't find that top-up/i);
  });

  it("maps a second open payment caught by the unique index", () => {
    expect(
      friendlyRiderKycError(
        'duplicate key value violates unique constraint "rider_credit_topups_one_open_online"',
      ),
    ).toMatch(/payment open/i);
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

describe("friendlyRiderKycError — Pay with GCash messages (F6.3)", () => {
  const passThrough = [
    "Enter an amount.",
    "Your payment is still being set up. Try again in a few seconds.",
    "That payment has ended. Tap Pay online to start again.",
    "Online payment isn't answering. Try again in a minute.",
    "Something went wrong starting your payment. Try again.",
    "GCash reference top-ups are off. Pay online instead.",
  ];
  for (const message of passThrough) {
    it(`passes "${message}" through`, () => {
      expect(friendlyRiderKycError(message)).toBe(message);
    });
  }

  it("maps the function's setup and sign-in errors", () => {
    expect(friendlyRiderKycError("not configured")).toMatch(/isn't ready yet/);
    expect(friendlyRiderKycError("Unauthorized.")).toMatch(/signed out/i);
  });
});
