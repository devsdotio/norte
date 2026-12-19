import { PHASE1_BOGO } from "../config/pilot-bogo";
import { ErrandStatus } from "./enums";

/**
 * Jobs that stop moving (20251221090000, `public.expire_stale_jobs`; 20251223090000). The server gives back a job
 * accepted and not started, and cancels a request nobody picked. Once the rider starts (shopping, heading to a
 * Padeliver pickup, delivering) it changes nothing: ops is shown the job as stuck and calls both sides.
 */
export const STUCK_JOB_STATUSES: readonly ErrandStatus[] = [
  ErrandStatus.Purchasing,
  ErrandStatus.PickingUp,
  ErrandStatus.InTransit,
  ErrandStatus.Disputed,
];

/** True when a started job (shopping, picking up, delivering) has had no status change for `stuckJobAfterMinutes`. */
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
