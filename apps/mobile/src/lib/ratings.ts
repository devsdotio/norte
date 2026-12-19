import { friendlyError } from "./friendly-errors";
import { supabase } from "./supabase";
import * as proto from "@/prototype/backend";
import { PROTOTYPE_MODE } from "@/prototype/mode";

/*
 * Ratings after a delivered errand (F7.3, ADR-040). Server: 20251214090000 — every write goes through
 * `rate_errand`; the window and "already rated" come from `errand_rating_states`, so the app never
 * decides them on its own clock.
 */

export type ErrandRatingState = {
  errandId: string;
  /** Delivered, inside the 7-day window, not yet rated by me. */
  canRate: boolean;
  rateBy: string | null;
  /** Stars I gave, once rated. */
  myStars: number | null;
};

export type RiderRatingSummary = { riderId: string; average: number; count: number };

type StateDbRow = { errand_id: string; can_rate: boolean; rate_by: string | null; my_stars: number | null };
type SummaryDbRow = { rider_id: string; average: number | string; rating_count: number };

export async function fetchErrandRatingStates(
  errandIds: string[],
): Promise<{ states?: ErrandRatingState[]; error?: string }> {
  if (errandIds.length === 0) return { states: [] };
  if (PROTOTYPE_MODE) return proto.fetchErrandRatingStates(errandIds);
  const { data, error } = await supabase.rpc("errand_rating_states", { p_errand_ids: errandIds });
  if (error) return { error: friendlyError(error.message) };
  return {
    states: ((data ?? []) as StateDbRow[]).map((r) => ({
      errandId: r.errand_id,
      canRate: r.can_rate,
      rateBy: r.rate_by,
      myStars: r.my_stars,
    })),
  };
}

/** One errand's state, or null when it can't be read (the card just stays hidden). */
export async function fetchErrandRatingState(errandId: string): Promise<ErrandRatingState | null> {
  const result = await fetchErrandRatingStates([errandId]);
  return result.states?.[0] ?? null;
}

export async function rateErrand(input: {
  errandId: string;
  stars: number;
  tags: string[];
  comment: string | null;
}): Promise<{ stars?: number; error?: string }> {
  if (PROTOTYPE_MODE) {
    const result = await proto.rateErrand(input);
    return result.error ? { error: friendlyError(result.error) } : result;
  }
  const { data, error } = await supabase.rpc("rate_errand", {
    p_errand_id: input.errandId,
    p_stars: input.stars,
    p_tags: input.tags,
    p_comment: input.comment,
  });
  if (error) return { error: friendlyError(error.message, "We couldn't send your rating. Try again.") };
  return { stars: (data as { stars: number } | null)?.stars ?? input.stars };
}

/** Riders' averages for the picker: only riders with enough ratings come back (blind until then). */
export async function fetchRiderRatingSummaries(
  riderIds: string[],
): Promise<Map<string, RiderRatingSummary>> {
  const map = new Map<string, RiderRatingSummary>();
  if (riderIds.length === 0) return map;
  const result = PROTOTYPE_MODE
    ? await proto.fetchRiderRatingSummaries(riderIds)
    : await supabase.rpc("rider_rating_summaries", { p_rider_ids: riderIds }).then(({ data, error }) =>
        error
          ? { summaries: [] }
          : {
              summaries: ((data ?? []) as SummaryDbRow[]).map((r) => ({
                riderId: r.rider_id,
                average: Number(r.average),
                count: r.rating_count,
              })),
            },
      );
  for (const s of result.summaries ?? []) map.set(s.riderId, s);
  return map;
}
