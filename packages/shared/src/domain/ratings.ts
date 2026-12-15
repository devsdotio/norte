/**
 * Ratings after a delivered errand (F7.3, ADR-040). The server enforces these in
 * `20251214090000_errand_ratings.sql` (`rate_errand`, `rider_rating_summaries`); the app uses them
 * to say so first and to draw the stars.
 *
 * Blind: nobody sees a single errand's rating of them, only an average once there are enough.
 * Notes are read by ops only.
 */
import { ErrandStatus } from "./enums";

export const RATINGS = {
  /** Stars run 1..maxStars. */
  maxStars: 5,
  /** Days after delivery that either side can still rate. */
  windowDays: 7,
  /** An average is shown only from this many ratings (ADR-040). */
  minCountToShow: 5,
  /** Ratings at or below this go to the ops list. */
  lowAtOrBelow: 2,
  commentMaxChars: 280,
  maxTags: 4,
} as const;

export type RaterRole = "customer" | "rider";

export type RatingTag = { code: string; label: string };

/** What a customer can say about the rider, by mood. Codes are checked by the server. */
export const RIDER_TAGS_GOOD: readonly RatingTag[] = [
  { code: "on_time", label: "On time" },
  { code: "friendly", label: "Friendly" },
  { code: "careful", label: "Careful with items" },
  { code: "good_updates", label: "Good updates" },
];

export const RIDER_TAGS_BAD: readonly RatingTag[] = [
  { code: "late", label: "Late" },
  { code: "wrong_items", label: "Wrong items" },
  { code: "hard_to_reach", label: "Hard to reach" },
  { code: "rude", label: "Rude" },
];

/** What a rider can say about the customer. */
export const CUSTOMER_TAGS_GOOD: readonly RatingTag[] = [
  { code: "ready_on_time", label: "Ready on time" },
  { code: "clear_pin", label: "Clear pin" },
  { code: "friendly", label: "Friendly" },
  { code: "exact_cash", label: "Exact cash" },
];

export const CUSTOMER_TAGS_BAD: readonly RatingTag[] = [
  { code: "kept_waiting", label: "Kept me waiting" },
  { code: "wrong_pin", label: "Wrong pin" },
  { code: "hard_to_reach", label: "Hard to reach" },
  { code: "rude", label: "Rude" },
];

/** Every tag code the server accepts from that side. */
export function ratingTagCodes(role: RaterRole): string[] {
  const tags = role === "customer"
    ? [...RIDER_TAGS_GOOD, ...RIDER_TAGS_BAD]
    : [...CUSTOMER_TAGS_GOOD, ...CUSTOMER_TAGS_BAD];
  return [...new Set(tags.map((t) => t.code))];
}

export function isStars(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= RATINGS.maxStars;
}

/** The tags offered for a score: praise for 4–5, problems for 1–3, nothing before a score. */
export function tagsForStars(role: RaterRole, stars: number): readonly RatingTag[] {
  if (!isStars(stars)) return [];
  const good = stars >= 4;
  if (role === "customer") return good ? RIDER_TAGS_GOOD : RIDER_TAGS_BAD;
  return good ? CUSTOMER_TAGS_GOOD : CUSTOMER_TAGS_BAD;
}

const WORDS = ["Poor", "Fair", "Okay", "Good", "Great"] as const;

/** One word under the stars, so the score reads without counting them. */
export function ratingWord(stars: number): string | null {
  return isStars(stars) ? (WORDS[stars - 1] ?? null) : null;
}

/** The headline the rating card asks, per score. */
export function ratingPrompt(stars: number): string {
  if (!isStars(stars)) return "Tap a star to rate";
  return stars >= 4 ? "What went well?" : "What went wrong?";
}

export function isLowRating(stars: number): boolean {
  return stars <= RATINGS.lowAtOrBelow;
}

/** Errands that can still be rated: delivered, within the window since delivery. */
export function canRateErrand(input: {
  status: string;
  deliveredAt: Date | string | null;
  now?: Date;
}): boolean {
  if (input.status !== ErrandStatus.Delivered || input.deliveredAt == null) return false;
  const delivered = new Date(input.deliveredAt).getTime();
  if (!Number.isFinite(delivered)) return false;
  const now = (input.now ?? new Date()).getTime();
  return now - delivered <= RATINGS.windowDays * 24 * 60 * 60 * 1000;
}

export type RatingInput = { stars: number; tags: string[]; comment: string | null };

/**
 * What will be sent, or why it can't be. Unknown tags and tags of the other mood are dropped
 * (the score may have changed after picking them), duplicates removed, the note trimmed.
 */
export function checkRating(
  role: RaterRole,
  input: { stars: number; tags: readonly string[]; comment: string },
): { rating: RatingInput; error?: undefined } | { error: string } {
  if (!isStars(input.stars)) return { error: "Tap a star to rate." };
  const allowed = new Set(tagsForStars(role, input.stars).map((t) => t.code));
  const tags = [...new Set(input.tags)].filter((t) => allowed.has(t)).slice(0, RATINGS.maxTags);
  const comment = input.comment.trim();
  if ([...comment].length > RATINGS.commentMaxChars) {
    return { error: `Keep the note under ${RATINGS.commentMaxChars} characters.` };
  }
  return { rating: { stars: input.stars, tags, comment: comment || null } };
}

/** An average is shown only from `minCountToShow` ratings, so one bad day doesn't define a rider. */
export function ratingSummaryVisible(count: number): boolean {
  return count >= RATINGS.minCountToShow;
}

/** "4.8" — one decimal, never above the max. */
export function formatRatingAverage(average: number): string {
  const clamped = Math.min(RATINGS.maxStars, Math.max(1, average));
  return (Math.round(clamped * 10) / 10).toFixed(1);
}
