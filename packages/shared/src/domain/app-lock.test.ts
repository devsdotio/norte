import { describe, expect, it } from "vitest";

import { PHASE1_BOGO } from "../config/pilot-bogo";
import { appLockRequiredFor } from "./app-side";
import { KycStatus } from "./enums";
import { afterWrongPin, pinProblem, shouldAskForUnlock } from "./app-lock";

const now = 1_800_000_000_000;
const min = 60_000;

describe("app lock (F1.12, ADR-042)", () => {
  it("pins the pilot numbers", () => {
    expect(PHASE1_BOGO.appLock).toEqual({ relockAfterMinutes: 5, maxPinAttempts: 5, pinLength: 4 });
  });

  it("is required for anyone with a rider row, on either side", () => {
    expect(appLockRequiredFor({ kycStatus: KycStatus.Approved })).toBe(true);
    expect(appLockRequiredFor({ kycStatus: KycStatus.Draft })).toBe(true);
    expect(appLockRequiredFor(null)).toBe(false);
  });

  it("never asks without a lock", () => {
    expect(shouldAskForUnlock({ hasLock: false, coldStart: true, backgroundedAtMs: now - 60 * min, nowMs: now })).toBe(false);
  });

  it("asks on a cold start", () => {
    expect(shouldAskForUnlock({ hasLock: true, coldStart: true, backgroundedAtMs: null, nowMs: now })).toBe(true);
  });

  it("asks after exactly 5 minutes away", () => {
    expect(shouldAskForUnlock({ hasLock: true, coldStart: false, backgroundedAtMs: now - 5 * min, nowMs: now })).toBe(true);
  });

  it("doesn't ask after less than 5 minutes away", () => {
    expect(shouldAskForUnlock({ hasLock: true, coldStart: false, backgroundedAtMs: now - (5 * min - 1000), nowMs: now })).toBe(false);
  });

  it("doesn't ask when the app never went to the background", () => {
    expect(shouldAskForUnlock({ hasLock: true, coldStart: false, backgroundedAtMs: null, nowMs: now })).toBe(false);
  });

  it("wants exactly 4 digits", () => {
    expect(pinProblem("123")).toBe("length");
    expect(pinProblem("12345")).toBe("length");
    expect(pinProblem("12a4")).toBe("digits");
  });

  it("refuses repeated digits and straight runs", () => {
    for (const pin of ["1111", "1234", "4321", "7890", "0987"]) expect(pinProblem(pin)).toBe("weak");
  });

  it("accepts other PINs", () => {
    for (const pin of ["2580", "1357", "9024"]) expect(pinProblem(pin)).toBeNull();
  });

  it("counts wrong PINs and signs out on the 5th", () => {
    expect(afterWrongPin(0)).toEqual({ failed: 1, attemptsLeft: 4, signOut: false });
    expect(afterWrongPin(3)).toEqual({ failed: 4, attemptsLeft: 1, signOut: false });
    expect(afterWrongPin(4)).toEqual({ failed: 5, attemptsLeft: 0, signOut: true });
  });
});
