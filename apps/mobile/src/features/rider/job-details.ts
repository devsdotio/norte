import { ErrandStatus, RequestKind, SettlementMode } from "@norte/shared";

import type { ErrandRow } from "@/lib/errands";

/** The parts of a job in hand that decide which of its details need reading. */
export type DetailJob = Pick<ErrandRow, "id" | "kind" | "status" | "settlementMode">;

/** F6.5 — a Pabili being bought with money the customer pays back has a budget the rider may ask to raise. */
export function hasBudget(job: DetailJob): boolean {
  return (
    job.kind === RequestKind.Pabili &&
    job.status === ErrandStatus.Purchasing &&
    job.settlementMode !== SettlementMode.CustomerPaidSeller
  );
}

/**
 * A job's details (receipt total, drop-off photo, discount, pin reports) change with its status or with
 * the rider's own actions, which the Jobs tab already applies locally. So they are read again only when
 * this key changes.
 */
export function jobDetailsKey(job: DetailJob): string {
  return `${job.id}:${job.status}`;
}

export type JobDetailReads = {
  /** New, moved on, or not fully read last time: read every detail. */
  full: string[];
  /** Read again on every refresh: the customer can answer a budget request at any time. */
  budgetOnly: string[];
  /** Read again on every refresh until one arrives: the customer can add a seller proof later. */
  sellerOnly: string[];
};

/**
 * What to read for the jobs in hand on a refresh. `loaded` maps a job id to the key its details were last
 * read in full for (failed reads are left out, so they are tried again); `sellerProofs` holds the jobs
 * that already have one.
 */
export function planJobDetailReads(
  active: readonly DetailJob[],
  loaded: Readonly<Record<string, string>>,
  sellerProofs: ReadonlySet<string>,
): JobDetailReads {
  const plan: JobDetailReads = { full: [], budgetOnly: [], sellerOnly: [] };
  for (const job of active) {
    if (loaded[job.id] !== jobDetailsKey(job)) {
      plan.full.push(job.id);
      continue;
    }
    if (hasBudget(job)) plan.budgetOnly.push(job.id);
    if (job.kind === RequestKind.Padeliver && !sellerProofs.has(job.id)) plan.sellerOnly.push(job.id);
  }
  return plan;
}
