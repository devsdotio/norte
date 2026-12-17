import { ErrandStatus } from "./enums";

/**
 * F5.2: a rider gives a job back (`public.rider_release_errand`, 20251217090000). Only while nothing is in hand:
 * accepted and not yet shopping, or on the way to a Padeliver pickup. While shopping or delivering, ops cancels and
 * settles instead (the rider may hold goods or have spent their own cash).
 */
export const RIDER_RELEASABLE_STATUSES: readonly ErrandStatus[] = [ErrandStatus.Confirmed, ErrandStatus.PickingUp];

export function riderReleasable(status: ErrandStatus): boolean {
  return RIDER_RELEASABLE_STATUSES.includes(status);
}

/**
 * Reason codes, in the order the rider sees them. Mirrored by the check on `errand_rider_releases.reason`, which also
 * allows `RIDER_RELEASE_SERVER_REASON`.
 */
export const RIDER_RELEASE_REASONS = ["vehicle", "emergency", "too_far", "other"] as const;
export type RiderReleaseReason = (typeof RIDER_RELEASE_REASONS)[number];

/** Written by the server when it takes back a job not started in time (`expire_stale_jobs`, 20251221090000). Never offered to the rider. */
export const RIDER_RELEASE_SERVER_REASON = "timeout" as const;

export const RIDER_RELEASE_REASON_LABELS: Record<RiderReleaseReason, string> = {
  vehicle: "Problem with my vehicle",
  emergency: "Personal emergency",
  too_far: "It's too far for me",
  other: "Something else",
};
