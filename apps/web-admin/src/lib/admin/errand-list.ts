/*
 * What the Errands page lists, and in which order. Pure, so it is unit-tested (errand-list.test.ts).
 *
 * The page used to read only the newest 50 errands, so an open errand older than those — a job stuck for days —
 * disappeared from ops. Now every open errand is read, and the latest closed ones are added below them.
 */
import { ErrandStatus } from "@norte/shared";

/** Statuses ops may still have to act on. `disputed` is here too: it is open until ops settles it. */
export const OPEN_ERRAND_STATUSES = [
  ErrandStatus.AwaitingRider,
  ErrandStatus.AwaitingConfirm,
  ErrandStatus.Confirmed,
  ErrandStatus.Purchasing,
  ErrandStatus.PickingUp,
  ErrandStatus.InTransit,
  ErrandStatus.Disputed,
] as const;

/** Closed (delivered, cancelled) errands shown below the open ones. */
export const RECENT_ERRANDS_SHOWN = 50;

export function isOpenErrandStatus(status: string): boolean {
  return (OPEN_ERRAND_STATUSES as readonly string[]).includes(status);
}

export type OrderableErrand = {
  id: string;
  status: string;
  createdAt: string;
  stuck: boolean;
  statusChangedAt: string | null;
};

const time = (iso: string | null) => (iso ? new Date(iso).getTime() || 0 : 0);

/**
 * Stuck errands first (stuck longest at the top), then the other open ones, then the recent closed ones; newest
 * first within each, and every errand once. A row in both reads is taken from `open`.
 */
export function opsErrandOrder<T extends OrderableErrand>(open: readonly T[], recent: readonly T[]): T[] {
  const seen = new Set<string>();
  const once = (rows: readonly T[]) =>
    rows.filter((r) => {
      if (seen.has(r.id)) return false;
      seen.add(r.id);
      return true;
    });
  const newestFirst = (a: T, b: T) => time(b.createdAt) - time(a.createdAt);
  const openRows = once(open);
  const stuck = openRows.filter((r) => r.stuck).sort((a, b) => time(a.statusChangedAt) - time(b.statusChangedAt));
  const moving = openRows.filter((r) => !r.stuck).sort(newestFirst);
  const closed = once(recent).sort(newestFirst);
  return [...stuck, ...moving, ...closed];
}

/** `ids` in lists of at most `size`, for `.in(...)` filters that would otherwise make one very long URL. */
export function chunks<T>(ids: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size));
  return out;
}
