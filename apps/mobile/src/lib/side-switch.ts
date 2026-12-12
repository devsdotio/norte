import type { AppSide } from "@norte/shared";

import { ENTRY_PATH } from "./entry-route";
import type { RiderPresenceRow } from "./rider-presence";

/**
 * Switching between ordering and riding (F1.13), from Account or from a tapped push: one path for both, so a push
 * can never do what the Account row refuses. Pure apart from the injected deps, so it is tested without React Native.
 */

export type SwitchDecision = "go" | "confirm_offline" | "blocked_active_job" | "not_a_rider";

export function switchDecision(input: {
  to: AppSide;
  canRide: boolean;
  online: boolean;
  activeJobs: number;
}): SwitchDecision {
  if (input.to === "rider") return input.canRide ? "go" : "not_a_rider";
  if (input.activeJobs > 0) return "blocked_active_job";
  return input.online ? "confirm_offline" : "go";
}

export type SwitchResult = "switched" | "cancelled" | "blocked";

/** What the person is told when a switch can't happen, and the offline question. */
export const SWITCH_MESSAGES = {
  activeJob: "Finish or hand back your current job before switching to ordering.",
  checkFailed: "We couldn't check your rider status. Check your connection and try again.",
  offlineFailed: (error: string) => `Could not go offline: ${error}`,
  confirmOffline: {
    title: "Go offline to order?",
    message: "You'll stop getting new jobs until you switch back.",
    confirmLabel: "Go offline",
  },
} as const;

export type SwitchDeps = {
  /** Where the switch started; the rules are the same either way. */
  source: "account" | "push";
  /** The account has a rider row (`canSwitchSide(standing)`). */
  canRide: boolean;
  /**
   * The standing isn't read yet ("loading" / "unknown"), so the account may be a rider: leaving the rider side still
   * checks presence and jobs (`mayBeRider`).
   */
  mayBeRider?: boolean;
  fetchOwnRiderPresence: () => Promise<RiderPresenceRow | null>;
  fetchActiveErrands: () => Promise<{ errands?: readonly unknown[]; error?: string }>;
  setRiderOnline: (input: { online: boolean; zoneId: string }) => Promise<{ error?: string }>;
  /** Asks to go offline; true only when the person agrees. */
  confirm: () => Promise<boolean>;
  /** Shows a message (why the switch didn't happen). */
  tell: (message: string) => void;
  setSide: (side: AppSide) => Promise<void>;
  /** "Become a rider" for an account with no rider row. */
  startRider: () => Promise<void>;
  /** Back to the entry screen, where `entryRoute` decides (Name / set-PIN still apply). */
  replace: (href: typeof ENTRY_PATH) => void;
};

/**
 * Switches to `to`. Leaving riding with an active job is refused; while online it asks to go offline and goes
 * offline first. If the rider's state can't be read or going offline fails, nothing changes ("blocked"). Jobs are
 * read again once offline (one may have been picked while the question was open): a job then, or a failed read,
 * keeps the rider side ("blocked"; the rider stays offline).
 * A rider-less account asking for the rider side starts "Become a rider" (set a PIN, then the tier step).
 */
export async function switchSide(to: AppSide, deps: SwitchDeps): Promise<SwitchResult> {
  let online = false;
  let activeJobs = 0;
  let zoneId = "";
  // Only a rider (or an account whose standing isn't read yet) leaving the rider side has anything to check.
  if (to === "customer" && (deps.canRide || deps.mayBeRider)) {
    try {
      const [presence, jobs] = await Promise.all([deps.fetchOwnRiderPresence(), deps.fetchActiveErrands()]);
      if (jobs.error || !jobs.errands) throw new Error(jobs.error);
      online = presence?.online ?? false;
      zoneId = presence?.zoneId ?? "";
      activeJobs = jobs.errands.length;
    } catch {
      deps.tell(SWITCH_MESSAGES.checkFailed);
      return "blocked";
    }
  }

  switch (switchDecision({ to, canRide: deps.canRide, online, activeJobs })) {
    case "blocked_active_job":
      deps.tell(SWITCH_MESSAGES.activeJob);
      return "blocked";
    case "not_a_rider":
      await deps.startRider();
      deps.replace(ENTRY_PATH);
      return "switched";
    case "confirm_offline": {
      if (!(await deps.confirm())) return "cancelled";
      // Offline ignores the zone (the RPC clears it); pass the presence row's own.
      const result = await deps.setRiderOnline({ online: false, zoneId });
      if (result.error) {
        deps.tell(SWITCH_MESSAGES.offlineFailed(result.error));
        return "blocked";
      }
      const again = await activeJobCount(deps);
      if (again === null) {
        deps.tell(SWITCH_MESSAGES.checkFailed);
        return "blocked";
      }
      if (again > 0) {
        deps.tell(SWITCH_MESSAGES.activeJob);
        return "blocked";
      }
      break;
    }
    case "go":
      break;
  }

  await deps.setSide(to);
  deps.replace(ENTRY_PATH);
  return "switched";
}

/** The rider's active job count, or null when it can't be read. */
async function activeJobCount(deps: SwitchDeps): Promise<number | null> {
  try {
    const jobs = await deps.fetchActiveErrands();
    return jobs.error || !jobs.errands ? null : jobs.errands.length;
  } catch {
    return null;
  }
}
