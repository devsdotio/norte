/*
 * Pure helpers behind the dashboard charts. No Supabase here, so they are
 * unit-tested (dashboard-series.test.ts).
 *
 * Days are Bogo calendar days (Asia/Manila, UTC+8, no daylight saving).
 */

export const PILOT_TIME_ZONE = "Asia/Manila";
const MANILA_OFFSET = "+08:00";

/** "2026-12-05" for the Manila calendar day that `date` falls on. */
export function manilaDay(date: Date): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: PILOT_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/** Midnight in Manila, `daysBack` calendar days before `now`'s Manila day. */
export function manilaDayStart(now: Date, daysBack: number): Date {
  const today = new Date(`${manilaDay(now)}T00:00:00${MANILA_OFFSET}`);
  return new Date(today.getTime() - daysBack * 24 * 60 * 60 * 1000);
}

/** The `days` Manila calendar days ending today, oldest first. */
export function lastManilaDays(now: Date, days: number): string[] {
  return Array.from({ length: days }, (_, i) => manilaDay(manilaDayStart(now, days - 1 - i)));
}

export type ErrandsPerDay = {
  /** Manila day, YYYY-MM-DD. */
  day: string;
  pabili: number;
  padeliver: number;
};

/**
 * Errands created per Manila day and kind, one entry per day (zeros
 * included) so the chart's x-axis never skips a quiet day. Rows outside the
 * window or of an unknown kind are left out.
 */
export function errandsPerDay(
  rows: ReadonlyArray<{ created_at: string; kind: string }>,
  now: Date,
  days: number,
): ErrandsPerDay[] {
  const series = lastManilaDays(now, days).map((day) => ({ day, pabili: 0, padeliver: 0 }));
  const byDay = new Map(series.map((entry) => [entry.day, entry]));
  for (const row of rows) {
    const entry = byDay.get(manilaDay(new Date(row.created_at)));
    if (!entry) continue;
    if (row.kind === "pabili") entry.pabili += 1;
    else if (row.kind === "padeliver") entry.padeliver += 1;
  }
  return series;
}

/** Status buckets for the "status mix" chart, in display order. */
export const STATUS_BUCKETS = [
  { key: "delivered", label: "Delivered", statuses: ["delivered"] },
  { key: "progress", label: "In progress", statuses: ["confirmed", "purchasing", "picking_up", "in_transit"] },
  { key: "awaiting", label: "Awaiting", statuses: ["awaiting_rider", "awaiting_confirm"] },
  { key: "cancelled", label: "Cancelled", statuses: ["cancelled"] },
  { key: "disputed", label: "Disputed", statuses: ["disputed"] },
] as const;

export type StatusBucketKey = (typeof STATUS_BUCKETS)[number]["key"];

export type StatusSlice = {
  key: StatusBucketKey;
  label: string;
  count: number;
  /** Whole-number share of `total`; 0 when there are no errands. */
  pct: number;
};

/** Every bucket, zeros included, so a bucket keeps its place and colour. */
export function statusMix(byStatus: Record<string, number>, total: number): StatusSlice[] {
  return STATUS_BUCKETS.map((bucket) => {
    const count = bucket.statuses.reduce((sum, status) => sum + (byStatus[status] ?? 0), 0);
    return {
      key: bucket.key,
      label: bucket.label,
      count,
      pct: total > 0 ? Math.round((count / total) * 100) : 0,
    };
  });
}

/** "Dec 5" / "Fri" style labels for a YYYY-MM-DD Manila day. */
export function formatDay(day: string, style: "short" | "weekday" = "short"): string {
  const date = new Date(`${day}T12:00:00${MANILA_OFFSET}`);
  return date.toLocaleDateString("en-PH", {
    timeZone: PILOT_TIME_ZONE,
    ...(style === "weekday" ? { weekday: "short" } : { month: "short", day: "numeric" }),
  });
}
