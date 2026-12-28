/*
 * The Top-ups page's online-payments list filter, read from the URL. Pure, so it is
 * unit-tested (online-filter.test.ts). Anything unexpected is dropped, never
 * passed to a query.
 */
import { isTopupStatus, type TopupStatus } from "@norte/shared";

import { manilaDay } from "./dashboard-series";

const MANILA_OFFSET = "+08:00";
const DAY_MS = 24 * 60 * 60 * 1000;
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export type OnlineFilter = {
  status: TopupStatus | null;
  /** A Manila calendar day, "2026-12-20". */
  day: string | null;
  /** The day's window in UTC, half-open: created_at >= startIso and < endIso. */
  startIso: string | null;
  endIso: string | null;
};

type Params = { status?: string | string[]; day?: string | string[] };

function validDay(value: string, now: Date): boolean {
  if (!DAY_PATTERN.test(value)) return false;
  const start = new Date(`${value}T00:00:00${MANILA_OFFSET}`);
  if (Number.isNaN(start.getTime())) return false;
  // Rejects 2026-02-30, which Date rolls over to March.
  if (manilaDay(start) !== value) return false;
  return value <= manilaDay(now);
}

export function parseOnlineFilter(params: Params, now: Date): OnlineFilter {
  const status = typeof params.status === "string" && isTopupStatus(params.status) ? params.status : null;
  const day = typeof params.day === "string" && validDay(params.day, now) ? params.day : null;
  if (day === null) {
    return { status, day: null, startIso: null, endIso: null };
  }
  const start = new Date(`${day}T00:00:00${MANILA_OFFSET}`);
  return {
    status,
    day,
    startIso: start.toISOString(),
    endIso: new Date(start.getTime() + DAY_MS).toISOString(),
  };
}
