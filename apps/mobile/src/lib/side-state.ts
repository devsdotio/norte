import { appLockRequiredFor, canSwitchSide, resolveSide, type AppSide, type RiderStanding } from "@norte/shared";

import type { AppLockStatus } from "./app-lock-context";

/**
 * Pure rules behind `SideProvider` and the launch (F1.13, one app), kept apart from React so they are tested.
 */

/** The rider standing as the app holds it: null = no rider row, or "loading" / "unknown" while it isn't known. */
export type Standing = RiderStanding | "loading" | "unknown";

/** True when the standing is a read rider row (any status, draft included). */
export function isRiderRow(standing: Standing): standing is Exclude<RiderStanding, null> {
  return standing !== null && typeof standing === "object";
}

/** The account can ride (switch sides, get rider pushes): a read rider row, by the shared `canSwitchSide` rule. */
export function canRide(standing: Standing): boolean {
  return isRiderRow(standing) && canSwitchSide(standing);
}

/**
 * The account has or may have a rider row: anything but a read "no rider row". Leaving the rider side then still
 * checks presence and jobs, so an unread standing never skips going offline or the active-job refusal.
 */
export function mayBeRider(standing: Standing): boolean {
  return standing !== null;
}

/**
 * The rider gate read the rider row itself while the shared standing is "unknown" (its read failed): read the
 * shared standing again so it becomes a row. Never while it is "loading" (already reading), so gate and entry can't
 * loop.
 */
export function shouldRereadStanding(standing: Standing): boolean {
  return standing === "unknown";
}

/**
 * A rider screen opened by an account read as having no rider row, outside "Become a rider" and the onboarding
 * screens: send it back to the entry. Never while the standing is loading or unknown (the entry and gate decide).
 */
export function shutOutOfRiderScreens(s: { standing: Standing; riderStart: boolean; onboarding: boolean }): boolean {
  return s.standing === null && !s.riderStart && !s.onboarding;
}

/**
 * The side to show. A switch or "Become a rider" made during this sign-in (`chosen`) wins; else
 * `resolveSide(standing, remembered)`; on an unreadable standing, the remembered side (may be null). Null while
 * loading or signed out. A switch to "rider" only counts once the rider row is read or "Become a rider" started;
 * otherwise it is ignored and the side is worked out as if there were no switch (a remembered side only exists for
 * an account with a rider row, so an unreadable standing still uses it).
 */
export function currentSide(s: {
  signedIn: boolean;
  chosen: AppSide | null;
  standing: Standing;
  rememberedSide: AppSide | null | "loading";
  riderStart: boolean;
}): AppSide | null {
  if (!s.signedIn) return null;
  const chosenCounts = s.chosen === "customer" || isRiderRow(s.standing) || s.riderStart;
  if (s.chosen && chosenCounts) return s.chosen;
  if (s.standing === "loading" || s.rememberedSide === "loading") return null;
  if (s.standing === "unknown") return s.rememberedSide;
  return resolveSide(s.standing, s.rememberedSide);
}

/**
 * Whether the account must set an app lock before going on (F1.12, ADR-042): it has a rider row (either side), it
 * started "Become a rider", or its standing can't be read but it has a remembered side (only riders get one).
 * False when the lock is off (web, prototype, signed out) or not needed; null while the lock is still being read.
 */
export function riderNeedsLock(s: {
  lockStatus: AppLockStatus;
  hasLock: boolean;
  standing: Standing;
  riderStart: boolean;
  rememberedSide: AppSide | null | "loading";
}): boolean | null {
  const matters =
    (isRiderRow(s.standing) && appLockRequiredFor(s.standing)) ||
    s.riderStart ||
    (s.standing === "unknown" && (s.rememberedSide === "customer" || s.rememberedSide === "rider"));
  if (s.lockStatus === "off" || !matters) return false;
  if (s.lockStatus === "unknown") return null;
  return !s.hasLock;
}
