import { PHASE1_BOGO } from "../config/pilot-bogo";

/**
 * App lock (F1.12, ADR-042): a phone with a session opens with a PIN or fingerprint/face instead of a
 * new SMS code. Riders must set one; customers may. Rules here, numbers in PHASE1_BOGO.appLock.
 */
export type AppLockConfig = {
  relockAfterMinutes: number;
  maxPinAttempts: number;
  pinLength: number;
};

const DEFAULT: AppLockConfig = PHASE1_BOGO.appLock;

export function appLockRequired(flavor: "customer" | "rider"): boolean {
  return flavor === "rider";
}

/** Ask on a cold start, or when back after at least `relockAfterMinutes` in the background. */
export function shouldAskForUnlock(
  input: {
    hasLock: boolean;
    coldStart: boolean;
    backgroundedAtMs: number | null;
    nowMs: number;
  },
  cfg: AppLockConfig = DEFAULT,
): boolean {
  if (!input.hasLock) return false;
  if (input.coldStart) return true;
  if (input.backgroundedAtMs == null) return false;
  return (
    input.nowMs - input.backgroundedAtMs >= cfg.relockAfterMinutes * 60_000
  );
}

export type PinProblem = "length" | "digits" | "weak";

/** Null when the PIN can be used. Refuses all-same digits and straight runs up or down (wrapping 9→0). */
export function pinProblem(
  pin: string,
  cfg: AppLockConfig = DEFAULT,
): PinProblem | null {
  if (pin.length !== cfg.pinLength) return "length";
  if (!/^\d+$/.test(pin)) return "digits";
  const d = [...pin].map(Number);
  const steps = d.slice(1).map((v, i) => (v - d[i]! + 10) % 10);
  if (
    steps.every((s) => s === 0) ||
    steps.every((s) => s === 1) ||
    steps.every((s) => s === 9)
  ) {
    return "weak";
  }
  return null;
}

/** After one more wrong PIN: the new count, tries left, and whether to sign out on this phone. */
export function afterWrongPin(
  failedSoFar: number,
  cfg: AppLockConfig = DEFAULT,
): { failed: number; attemptsLeft: number; signOut: boolean } {
  const failed = failedSoFar + 1;
  const attemptsLeft = Math.max(0, cfg.maxPinAttempts - failed);
  return { failed, attemptsLeft, signOut: attemptsLeft === 0 };
}
