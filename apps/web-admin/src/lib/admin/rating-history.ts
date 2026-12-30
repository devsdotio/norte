import {
  CUSTOMER_TAGS_BAD,
  CUSTOMER_TAGS_GOOD,
  RIDER_TAGS_BAD,
  RIDER_TAGS_GOOD,
  isLowRating,
  type RaterRole,
} from "@norte/shared";

/*
 * Pure helpers for aggregating and labelling errand ratings and feedback in web-admin
 * (F7.3 / ADR-040). Tag codes and low-rating threshold come from @norte/shared.
 */

export type RatingHistoryEntry = {
  id: string;
  errandId: string;
  errandKind: string | null;
  errandDescription: string | null;
  raterRole: RaterRole;
  raterId: string;
  raterName: string;
  raterPhone: string | null;
  rateeId: string;
  rateeName: string;
  rateePhone: string | null;
  stars: number;
  tags: string[];
  /** Ops-only written feedback (errand_ratings.comment). */
  comment: string | null;
  createdAt: string;
};

export type TagCount = {
  code: string;
  label: string;
  count: number;
  negative: boolean;
};

export type RatingSummary = {
  count: number;
  average: number | null;
  lowCount: number;
  withNotesCount: number;
  /** Counts ordered 5★ → 1★: [five, four, three, two, one]. */
  breakdown: [number, number, number, number, number];
  topTags: TagCount[];
  /** Newest-first entries capped for display inside detail sheets. */
  entries: RatingHistoryEntry[];
};

export const EMPTY_RATING_SUMMARY: RatingSummary = {
  count: 0,
  average: null,
  lowCount: 0,
  withNotesCount: 0,
  breakdown: [0, 0, 0, 0, 0],
  topTags: [],
  entries: [],
};

/** Resolves a server tag code into its label and sentiment for the side that wrote it. */
export function ratingTagInfo(role: RaterRole, code: string): { label: string; negative: boolean } {
  const good = role === "customer" ? RIDER_TAGS_GOOD : CUSTOMER_TAGS_GOOD;
  const bad = role === "customer" ? RIDER_TAGS_BAD : CUSTOMER_TAGS_BAD;

  const goodMatch = good.find((tag) => tag.code === code);
  if (goodMatch) return { label: goodMatch.label, negative: false };

  const badMatch = bad.find((tag) => tag.code === code);
  if (badMatch) return { label: badMatch.label, negative: true };

  return { label: code.replace(/_/g, " "), negative: false };
}

/** Summarizes a list of ratings (average across every row; displayed entries capped newest-first). */
export function summarizeRatings(
  entries: readonly RatingHistoryEntry[],
  maxEntries = 25,
): RatingSummary {
  if (entries.length === 0) return EMPTY_RATING_SUMMARY;

  const sorted = [...entries].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  let sum = 0;
  let lowCount = 0;
  let withNotesCount = 0;
  const breakdown: [number, number, number, number, number] = [0, 0, 0, 0, 0];
  const tagCounts = new Map<string, TagCount>();

  for (const entry of sorted) {
    sum += entry.stars;
    if (isLowRating(entry.stars)) lowCount += 1;
    if (entry.comment && entry.comment.trim() !== "") withNotesCount += 1;

    if (entry.stars >= 1 && entry.stars <= 5) {
      breakdown[5 - entry.stars] = (breakdown[5 - entry.stars] ?? 0) + 1;
    }

    for (const code of entry.tags) {
      const info = ratingTagInfo(entry.raterRole, code);
      const existing = tagCounts.get(code);
      if (existing) {
        existing.count += 1;
      } else {
        tagCounts.set(code, { code, label: info.label, count: 1, negative: info.negative });
      }
    }
  }

  const topTags = [...tagCounts.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  return {
    count: sorted.length,
    average: sum / sorted.length,
    lowCount,
    withNotesCount,
    breakdown,
    topTags,
    entries: sorted.slice(0, maxEntries),
  };
}

function groupByKey(
  entries: readonly RatingHistoryEntry[],
  getKey: (entry: RatingHistoryEntry) => string,
  maxEntries = 25,
): Map<string, RatingSummary> {
  const buckets = new Map<string, RatingHistoryEntry[]>();
  for (const entry of entries) {
    const key = getKey(entry);
    const list = buckets.get(key);
    if (list) list.push(entry);
    else buckets.set(key, [entry]);
  }
  const summaries = new Map<string, RatingSummary>();
  for (const [key, list] of buckets) {
    summaries.set(key, summarizeRatings(list, maxEntries));
  }
  return summaries;
}

export function groupRatingsByRatee(
  entries: readonly RatingHistoryEntry[],
  maxEntries = 25,
): Map<string, RatingSummary> {
  return groupByKey(entries, (entry) => entry.rateeId, maxEntries);
}

export function groupRatingsByRater(
  entries: readonly RatingHistoryEntry[],
  maxEntries = 25,
): Map<string, RatingSummary> {
  return groupByKey(entries, (entry) => entry.raterId, maxEntries);
}

export function ratingSummaryTone(
  summary: Pick<RatingSummary, "average" | "lowCount">,
): "default" | "success" | "warning" | "danger" {
  if ((summary.average != null && summary.average < 3.5) || summary.lowCount >= 2) return "danger";
  if ((summary.average != null && summary.average < 4.2) || summary.lowCount === 1) return "warning";
  if (summary.average != null && summary.average >= 4.5) return "success";
  return "default";
}

export function ratingStarsTone(stars: number): "success" | "warning" | "danger" {
  if (stars >= 4) return "success";
  if (stars === 3) return "warning";
  return "danger";
}
