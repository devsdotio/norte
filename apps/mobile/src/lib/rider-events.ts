import { isKycEventType, type KycEventType } from "@norte/shared";

import * as proto from "@/prototype/backend";
import { PROTOTYPE_MODE } from "@/prototype/mode";

import { supabase } from "./supabase";
import { friendlyError } from "./friendly-errors";

/** One entry of the rider's remark history (`rider_kyc_events`, F1.8). */
export type RiderKycEvent = {
  id: string;
  event: KycEventType;
  documentKind: string | null;
  note: string | null;
  createdAt: string;
};

type RiderKycEventRow = {
  id: string;
  event: string;
  document_kind: string | null;
  note: string | null;
  created_at: string;
};

/**
 * Newest first. RLS returns only the rider's own rows, and the column grant
 * hides which staff member acted (riders see what they were told, not who).
 */
export async function fetchRiderKycEvents(riderId: string, limit = 30): Promise<RiderKycEvent[]> {
  if (PROTOTYPE_MODE) return proto.fetchRiderKycEvents();
  const { data, error } = await supabase
    .from("rider_kyc_events")
    .select("id, event, document_kind, note, created_at")
    .eq("rider_id", riderId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) throw new Error(friendlyError(error.message));
  return ((data ?? []) as RiderKycEventRow[])
    .filter((row) => isKycEventType(row.event))
    .map((row) => ({
      id: row.id,
      event: row.event as KycEventType,
      documentKind: row.document_kind,
      note: row.note,
      createdAt: row.created_at,
    }));
}
