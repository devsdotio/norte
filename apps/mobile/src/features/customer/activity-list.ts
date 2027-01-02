import { ErrandStatus, isErrandOpen, manilaDayStart } from "@norte/shared";

import type { ActivityErrand } from "@/lib/errands";

/** Activity's quick filters, in the order they show. */
const FILTERS = [
  { key: "open", label: "In progress" },
  { key: "rate", label: "To rate" },
  { key: "delivered", label: "Delivered" },
  { key: "cancelled", label: "Cancelled" },
] as const;

export type ActivityFilter = "all" | (typeof FILTERS)[number]["key"];

export function matchesFilter(e: ActivityErrand, filter: ActivityFilter, toRate: ReadonlySet<string>): boolean {
  switch (filter) {
    case "open":
      return isErrandOpen(e.status);
    case "rate":
      return toRate.has(e.id);
    case "delivered":
      return e.status === ErrandStatus.Delivered;
    case "cancelled":
      return e.status === ErrandStatus.Cancelled;
    default:
      return true;
  }
}

/** The filters that would show something, with how many. Empty when they'd all show the same list. */
export function activityFilters(
  errands: readonly ActivityErrand[],
  toRate: ReadonlySet<string>,
): { key: ActivityFilter; label: string }[] {
  const useful = FILTERS.map((f) => ({ ...f, count: errands.filter((e) => matchesFilter(e, f.key, toRate)).length }))
    .filter((f) => f.count > 0);
  if (!useful.some((f) => f.count < errands.length)) return [];
  return [{ key: "all", label: "All" }, ...useful.map((f) => ({ key: f.key, label: `${f.label} · ${f.count}` }))];
}

/** Finished errands under "Today", "Last 7 days" and "Earlier" (Bogo time); empty groups are left out. */
export function groupPast(past: readonly ActivityErrand[], now: Date): { title: string; errands: ActivityErrand[] }[] {
  const today = manilaDayStart(now).getTime();
  const week = today - 6 * 24 * 60 * 60 * 1000;
  const at = (e: ActivityErrand) => new Date(e.createdAt).getTime();
  return [
    { title: "Today", errands: past.filter((e) => at(e) >= today) },
    { title: "Last 7 days", errands: past.filter((e) => at(e) < today && at(e) >= week) },
    { title: "Earlier", errands: past.filter((e) => at(e) < week) },
  ].filter((g) => g.errands.length > 0);
}
