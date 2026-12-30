import { RATINGS, type RaterRole } from "@norte/shared";

import { allRows, type PageResult } from "@/lib/admin/paged";
import {
  groupRatingsByRatee,
  groupRatingsByRater,
  type RatingHistoryEntry,
  type RatingSummary,
} from "@/lib/admin/rating-history";
import { assertAdmin } from "@/lib/admin/session";
import { createServiceClient } from "@/lib/supabase/server";

/*
 * Admin ratings & feedback history (F7.3 / ADR-040).
 * Reads `public.errand_ratings` (service role SELECT granted in 20251214090000),
 * including ops-only written comments. Never bypasses assertAdmin().
 */

type RatingDbRow = {
  id: number | string;
  errand_id: string;
  rater_id: string;
  ratee_id: string;
  rater_role: string;
  stars: number;
  tags: string[] | null;
  comment: string | null;
  created_at: string;
};

type ProfileDbRow = {
  id: string;
  display_name: string | null;
  phone: string | null;
};

type ErrandDbRow = {
  id: string;
  kind: string | null;
  description: string | null;
};

const RATING_SELECT = "id, errand_id, rater_id, ratee_id, rater_role, stars, tags, comment, created_at";

function chunk<T>(items: readonly T[], size = 200): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

function profileName(profile: ProfileDbRow | undefined, fallback: string): string {
  return profile?.display_name?.trim() || profile?.phone?.trim() || fallback;
}

async function hydrateRatings(rows: RatingDbRow[]): Promise<RatingHistoryEntry[]> {
  if (rows.length === 0) return [];
  const supabase = createServiceClient();

  const profileIds = [...new Set(rows.flatMap((r) => [r.rater_id, r.ratee_id]))];
  const errandIds = [...new Set(rows.map((r) => r.errand_id))];

  const [profileChunks, errandChunks] = await Promise.all([
    Promise.all(
      chunk(profileIds).map((ids) =>
        supabase.from("profiles").select("id, display_name, phone").in("id", ids),
      ),
    ),
    Promise.all(
      chunk(errandIds).map((ids) =>
        supabase.from("errands").select("id, kind, description").in("id", ids),
      ),
    ),
  ]);

  const profiles = new Map<string, ProfileDbRow>();
  for (const res of profileChunks) {
    if (res.error) throw new Error(res.error.message);
    for (const p of (res.data ?? []) as ProfileDbRow[]) profiles.set(p.id, p);
  }

  const errands = new Map<string, ErrandDbRow>();
  for (const res of errandChunks) {
    if (res.error) throw new Error(res.error.message);
    for (const e of (res.data ?? []) as ErrandDbRow[]) errands.set(e.id, e);
  }

  return rows.map((row) => {
    const raterRole: RaterRole = row.rater_role === "rider" ? "rider" : "customer";
    const rater = profiles.get(row.rater_id);
    const ratee = profiles.get(row.ratee_id);
    const errand = errands.get(row.errand_id);
    const raterFallback = raterRole === "customer" ? "Customer" : "Rider";
    const rateeFallback = raterRole === "customer" ? "Rider" : "Customer";

    return {
      id: String(row.id),
      errandId: row.errand_id,
      errandKind: errand?.kind ?? null,
      errandDescription: errand?.description ?? null,
      raterRole,
      raterId: row.rater_id,
      raterName: profileName(rater, raterFallback),
      raterPhone: rater?.phone ?? null,
      rateeId: row.ratee_id,
      rateeName: profileName(ratee, rateeFallback),
      rateePhone: ratee?.phone ?? null,
      stars: Number(row.stars),
      tags: Array.isArray(row.tags) ? row.tags : [],
      comment: row.comment ?? null,
      createdAt: row.created_at,
    };
  });
}

/** Ratings received by each ratee ID, written by `raterRole`. */
export async function fetchRatingsForRatees(
  rateeIds: string[],
  raterRole: RaterRole,
): Promise<Map<string, RatingSummary>> {
  await assertAdmin();
  const uniqueIds = [...new Set(rateeIds)];
  if (uniqueIds.length === 0) return new Map();

  const supabase = createServiceClient();
  const batches = await Promise.all(
    chunk(uniqueIds).map((ids) =>
      allRows<RatingDbRow>(
        (from, to) =>
          supabase
            .from("errand_ratings")
            .select(RATING_SELECT)
            .eq("rater_role", raterRole)
            .in("ratee_id", ids)
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .range(from, to) as unknown as PromiseLike<PageResult<RatingDbRow>>,
      ),
    ),
  );

  const hydrated = await hydrateRatings(batches.flat());
  return groupRatingsByRatee(hydrated);
}

/** Ratings left by each rater ID, written by `raterRole`. */
export async function fetchRatingsGivenBy(
  raterIds: string[],
  raterRole: RaterRole,
): Promise<Map<string, RatingSummary>> {
  await assertAdmin();
  const uniqueIds = [...new Set(raterIds)];
  if (uniqueIds.length === 0) return new Map();

  const supabase = createServiceClient();
  const batches = await Promise.all(
    chunk(uniqueIds).map((ids) =>
      allRows<RatingDbRow>(
        (from, to) =>
          supabase
            .from("errand_ratings")
            .select(RATING_SELECT)
            .eq("rater_role", raterRole)
            .in("rater_id", ids)
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .range(from, to) as unknown as PromiseLike<PageResult<RatingDbRow>>,
      ),
    ),
  );

  const hydrated = await hydrateRatings(batches.flat());
  return groupRatingsByRater(hydrated);
}

/** Recent ratings feed for one side, plus the total low-rating count (≤ 2★) for tab badges. */
export async function fetchRecentRatingsFeed(
  raterRole: RaterRole,
  limit = 150,
): Promise<{ entries: RatingHistoryEntry[]; lowCount: number }> {
  await assertAdmin();
  const supabase = createServiceClient();

  const [listResult, lowResult] = await Promise.all([
    supabase
      .from("errand_ratings")
      .select(RATING_SELECT)
      .eq("rater_role", raterRole)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(limit),
    supabase
      .from("errand_ratings")
      .select("*", { count: "exact", head: true })
      .eq("rater_role", raterRole)
      .lte("stars", RATINGS.lowAtOrBelow),
  ]);

  if (listResult.error) throw new Error(listResult.error.message);
  if (lowResult.error) throw new Error(lowResult.error.message);

  const entries = await hydrateRatings((listResult.data ?? []) as RatingDbRow[]);
  return { entries, lowCount: lowResult.count ?? 0 };
}
