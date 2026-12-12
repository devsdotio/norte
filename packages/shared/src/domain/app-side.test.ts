import { describe, expect, it } from "vitest";

import { appLockRequiredFor, canSwitchSide, resolveSide } from "./app-side";
import { KycStatus } from "./enums";

describe("resolveSide", () => {
  it("ignores a remembered rider side when the account has no rider row", () => {
    expect(resolveSide(null, "rider")).toBe("customer");
  });
  it("opens a rider on the rider side by default", () => {
    expect(resolveSide({ kycStatus: KycStatus.Approved }, null)).toBe("rider");
  });
  it("keeps a rider on the ordering side they left", () => {
    expect(resolveSide({ kycStatus: KycStatus.Approved }, "customer")).toBe("customer");
  });
  it("treats a draft rider row as a rider", () => {
    expect(resolveSide({ kycStatus: KycStatus.Draft }, null)).toBe("rider");
  });
});

describe("canSwitchSide", () => {
  it("true for every kyc status once a rider row exists", () => {
    for (const s of Object.values(KycStatus)) expect(canSwitchSide({ kycStatus: s })).toBe(true);
    expect(canSwitchSide(null)).toBe(false);
  });
});

describe("appLockRequiredFor", () => {
  it("requires a lock for a rider on either side", () => {
    expect(appLockRequiredFor({ kycStatus: KycStatus.Approved })).toBe(true);
  });
  it("requires a lock from the draft step", () => {
    expect(appLockRequiredFor({ kycStatus: KycStatus.Draft })).toBe(true);
  });
  it("keeps the lock optional with no rider row", () => {
    expect(appLockRequiredFor(null)).toBe(false);
  });
});
