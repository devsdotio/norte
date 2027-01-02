import {
  manilaWeekStart,
  manilaWeekday,
  summarizeEarnings,
  weekEarningsByDay,
  type EarningsSummary,
  type SettlementAmounts,
} from "@norte/shared";

import { friendlyError } from "./friendly-errors";
import { supabase } from "./supabase";
import * as proto from "@/prototype/backend";
import { PROTOTYPE_MODE } from "@/prototype/mode";

/*
 * What the rider earned (F6.4). One `errand_settlements` row per delivered errand, written only by
 * `rider_settle_errand`; riders may read their own (RLS), served by the (rider_id, created_at desc) index.
 */

export type SettlementRow = SettlementAmounts & { createdAt: string };

export type PastJob = SettlementRow & {
  errandId: string;
  kind: string;
  description: string | null;
  dropoffLandmark: string | null;
};

/** `days`: earned on each day of this week, Monday first. `weekday`: today's place in it (Monday 0). */
export type RiderEarnings = EarningsSummary & { days: number[]; weekday: number };

const summarize = (rows: SettlementRow[], now: Date): RiderEarnings => ({
  ...summarizeEarnings(rows, now),
  days: weekEarningsByDay(rows, now),
  weekday: manilaWeekday(now),
});

export const PAST_JOBS_PAGE = 20;

const AMOUNT_COLUMNS =
  "delivery_fee_centavos, service_fee_centavos, tip_centavos, commission_centavos, created_at";

type AmountsDbRow = {
  delivery_fee_centavos: number;
  service_fee_centavos: number | null;
  tip_centavos: number;
  commission_centavos: number;
  created_at: string;
};

type PastJobDbRow = AmountsDbRow & {
  errand_id: string;
  errands: { kind: string; description: string | null; dropoff_landmark: string | null } | null;
};

function mapAmounts(row: AmountsDbRow): SettlementRow {
  return {
    deliveryFeeCentavos: Number(row.delivery_fee_centavos),
    serviceFeeCentavos: Number(row.service_fee_centavos ?? 0),
    tipCentavos: Number(row.tip_centavos),
    commissionCentavos: Number(row.commission_centavos),
    createdAt: row.created_at,
  };
}

/** Today's and this week's earnings (Philippine time). Throws a readable message. */
export async function fetchEarnings(riderId: string): Promise<RiderEarnings> {
  const now = new Date();
  if (PROTOTYPE_MODE) return summarize(await proto.fetchSettlements(), now);
  const { data, error } = await supabase
    .from("errand_settlements")
    .select(AMOUNT_COLUMNS)
    // Customers can read their own errands' settlements too: only the ones this person rode.
    .eq("rider_id", riderId)
    .gte("created_at", manilaWeekStart(now).toISOString());
  if (error) throw new Error(friendlyError(error.message, "We couldn't load your earnings."));
  return summarize(((data ?? []) as AmountsDbRow[]).map(mapAmounts), now);
}

/** Delivered jobs, newest first, a page at a time; pass the last row's `createdAt` for the next page. */
export async function fetchPastJobs(
  riderId: string,
  before?: string,
): Promise<{ jobs?: PastJob[]; error?: string }> {
  if (PROTOTYPE_MODE) return { jobs: await proto.fetchPastJobs(before) };
  let query = supabase
    .from("errand_settlements")
    .select(`errand_id, ${AMOUNT_COLUMNS}, errands (kind, description, dropoff_landmark)`)
    .eq("rider_id", riderId);
  if (before) query = query.lt("created_at", before);
  const { data, error } = await query.order("created_at", { ascending: false }).limit(PAST_JOBS_PAGE);
  if (error) return { error: friendlyError(error.message, "We couldn't load your past jobs.") };
  return {
    jobs: ((data ?? []) as unknown as PastJobDbRow[]).map((row) => ({
      ...mapAmounts(row),
      errandId: row.errand_id,
      kind: row.errands?.kind ?? "pabili",
      description: row.errands?.description ?? null,
      dropoffLandmark: row.errands?.dropoff_landmark ?? null,
    })),
  };
}
