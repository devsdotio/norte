import { PHASE1_BOGO } from "../config/pilot-bogo";
import { ErrandStatus } from "./enums";

/**
 * Jobs that stop moving (20251221090000, `public.expire_stale_jobs`). The server gives back a job accepted and not
 * started, and cancels a request nobody picked. Once goods or a parcel are in hand it changes nothing: ops is shown
 * the job as stuck and calls both sides.
 */
export const STUCK_JOB_STATUSES: readonly ErrandStatus[] = [
  ErrandStatus.Purchasing,
  ErrandStatus.InTransit,
  ErrandStatus.Disputed,
];

/** True when a shopping or delivering job has had no status change for `stuckJobAfterMinutes`. */
export function isErrandStuck(
  status: ErrandStatus,
  statusChangedAt: string | Date | null,
  now: Date = new Date(),
  afterMinutes: number = PHASE1_BOGO.stuckJobAfterMinutes,
): boolean {
  if (!STUCK_JOB_STATUSES.includes(status) || statusChangedAt == null) return false;
  const changed = new Date(statusChangedAt).getTime();
  if (Number.isNaN(changed)) return false;
  return now.getTime() - changed >= afterMinutes * 60_000;
}
