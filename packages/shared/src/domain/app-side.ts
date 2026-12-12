import type { KycStatus } from "./enums";

/**
 * One Norte app (F1.13): the same app serves ordering (customer) and riding (rider). Which side opens
 * depends on whether the account has a rider row and on the side the person last used.
 */
export type AppSide = "customer" | "rider";

/** Null = the account has no `rider_profiles` row. Any row, even a draft, makes the account a rider. */
export type RiderStanding = null | { kycStatus: KycStatus };

/** A remembered side only counts for an account that has a rider row; riders default to the rider side. */
export function resolveSide(
  standing: RiderStanding,
  remembered: AppSide | null,
): AppSide {
  if (standing === null) return "customer";
  return remembered ?? "rider";
}

export function defaultSide(standing: RiderStanding): AppSide {
  return resolveSide(standing, null);
}

/** Only an account with a rider row can switch sides. */
export function canSwitchSide(standing: RiderStanding): boolean {
  return standing !== null;
}

/** Riders must set an app lock on either side, from the draft step; with no rider row it is optional. */
export function appLockRequiredFor(standing: RiderStanding): boolean {
  return standing !== null;
}
