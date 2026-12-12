import { KycStatus } from "@norte/shared";
import { describe, expect, it } from "vitest";

import {
  canRide,
  currentSide,
  isRiderRow,
  mayBeRider,
  riderNeedsLock,
  shouldRereadStanding,
  shutOutOfRiderScreens,
} from "./side-state";

const row = { kycStatus: KycStatus.Draft };

const base = {
  signedIn: true,
  chosen: null,
  standing: null,
  rememberedSide: null,
  riderStart: false,
} as const;

describe("side-state: currentSide", () => {
  it("is null while signed out or loading", () => {
    expect(currentSide({ ...base, signedIn: false })).toBeNull();
    expect(currentSide({ ...base, standing: "loading" })).toBeNull();
    expect(currentSide({ ...base, standing: row, rememberedSide: "loading" })).toBeNull();
  });

  it("follows resolveSide once standing and remembered side are known", () => {
    expect(currentSide({ ...base, standing: null, rememberedSide: "rider" })).toBe("customer");
    expect(currentSide({ ...base, standing: row })).toBe("rider");
    expect(currentSide({ ...base, standing: row, rememberedSide: "customer" })).toBe("customer");
  });

  it("uses the remembered side when the standing can't be read", () => {
    expect(currentSide({ ...base, standing: "unknown", rememberedSide: "rider" })).toBe("rider");
    expect(currentSide({ ...base, standing: "unknown", rememberedSide: null })).toBeNull();
  });

  it("a switch made this sign-in wins", () => {
    expect(currentSide({ ...base, standing: row, chosen: "customer" })).toBe("customer");
    expect(currentSide({ ...base, standing: null, chosen: "rider", riderStart: true })).toBe("rider");
  });

  it("never gives the rider side to an account with no rider row that didn't start one", () => {
    expect(currentSide({ ...base, standing: null, chosen: "rider" })).toBe("customer");
  });

  it("ignores a switch to rider while the standing isn't read, unless a rider sign-up started", () => {
    expect(currentSide({ ...base, standing: "loading", chosen: "rider" })).toBeNull();
    expect(currentSide({ ...base, standing: "unknown", chosen: "rider" })).toBeNull();
    // A remembered side only exists for a rider row, so it still counts on an unreadable standing.
    expect(currentSide({ ...base, standing: "unknown", chosen: "rider", rememberedSide: "rider" })).toBe("rider");
    expect(currentSide({ ...base, standing: "loading", chosen: "rider", riderStart: true })).toBe("rider");
  });
});

describe("side-state: riderNeedsLock", () => {
  const lock = {
    lockStatus: "unlocked",
    hasLock: false,
    standing: null,
    riderStart: false,
    rememberedSide: null,
  } as const;

  it("is false with no rider row, no rider start and no remembered side", () => {
    expect(riderNeedsLock(lock)).toBe(false);
    expect(riderNeedsLock({ ...lock, lockStatus: "unknown" })).toBe(false);
  });

  it("asks a rider row, a rider start, or an unreadable standing with a remembered side for a lock", () => {
    expect(riderNeedsLock({ ...lock, standing: row })).toBe(true);
    expect(riderNeedsLock({ ...lock, riderStart: true })).toBe(true);
    expect(riderNeedsLock({ ...lock, standing: "unknown", rememberedSide: "customer" })).toBe(true);
    expect(riderNeedsLock({ ...lock, standing: "unknown", rememberedSide: null })).toBe(false);
  });

  it("is false with a lock or with the lock off, null while the lock is read", () => {
    expect(riderNeedsLock({ ...lock, standing: row, hasLock: true })).toBe(false);
    expect(riderNeedsLock({ ...lock, standing: row, lockStatus: "off" })).toBe(false);
    expect(riderNeedsLock({ ...lock, standing: row, lockStatus: "unknown" })).toBeNull();
  });
});

describe("side-state: isRiderRow", () => {
  it("is true only for a read row", () => {
    expect(isRiderRow(row)).toBe(true);
    expect(isRiderRow(null)).toBe(false);
    expect(isRiderRow("loading")).toBe(false);
    expect(isRiderRow("unknown")).toBe(false);
  });
});

describe("side-state: canRide", () => {
  it("is true only for an account with a read rider row", () => {
    expect(canRide(row)).toBe(true);
    expect(canRide({ kycStatus: KycStatus.Approved })).toBe(true);
    expect(canRide(null)).toBe(false);
    expect(canRide("loading")).toBe(false);
    expect(canRide("unknown")).toBe(false);
  });
});

describe("side-state: mayBeRider", () => {
  it("is false only for an account read as having no rider row", () => {
    expect(mayBeRider(null)).toBe(false);
    expect(mayBeRider(row)).toBe(true);
    expect(mayBeRider("loading")).toBe(true);
    expect(mayBeRider("unknown")).toBe(true);
  });
});

describe("side-state: shouldRereadStanding", () => {
  it("the gate feeds a successful read back only when the shared standing is unknown", () => {
    expect(shouldRereadStanding("unknown")).toBe(true);
    expect(shouldRereadStanding("loading")).toBe(false);
    expect(shouldRereadStanding(null)).toBe(false);
    expect(shouldRereadStanding(row)).toBe(false);
  });
});

describe("side-state: shutOutOfRiderScreens", () => {
  it("sends an account with no rider row away from rider screens, except onboarding and Become a rider", () => {
    expect(shutOutOfRiderScreens({ standing: null, riderStart: false, onboarding: false })).toBe(true);
    expect(shutOutOfRiderScreens({ standing: null, riderStart: true, onboarding: false })).toBe(false);
    expect(shutOutOfRiderScreens({ standing: null, riderStart: false, onboarding: true })).toBe(false);
    expect(shutOutOfRiderScreens({ standing: row, riderStart: false, onboarding: false })).toBe(false);
    expect(shutOutOfRiderScreens({ standing: "loading", riderStart: false, onboarding: false })).toBe(false);
    expect(shutOutOfRiderScreens({ standing: "unknown", riderStart: false, onboarding: false })).toBe(false);
  });
});
