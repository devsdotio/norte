/**
 * At the door (ADR-050 handoff code, ADR-051 "I'm here"; migration 20251228090000).
 *
 * Rider: arrive within 200 m, check the code the customer says, or use a fallback after 5 minutes.
 * Customer: read their own code (no one else can).
 */
import {
  cleanReceivedBy,
  isValidHandoffCodeInput,
  parseHandoffError,
  tooFarMessage,
  type HandoffProblemKind,
} from "@norte/shared";

import * as proto from "@/prototype/backend";
import { PROTOTYPE_MODE } from "@/prototype/mode";

import { mapErrand, type ErrandDbRow, type ErrandRow } from "./errands";
import { friendlyError } from "./friendly-errors";
import { supabase } from "./supabase";

export type ArriveResult =
  | { arrivedAt: string }
  | { error: string; tooFarMeters?: number };

/** "I'm here": the server checks the rider is within 200 m of the drop-off pin. */
export async function arriveAtDropoff(errandId: string, point: { lat: number; lng: number }): Promise<ArriveResult> {
  if (PROTOTYPE_MODE) return proto.arriveAtDropoff(errandId);
  const { data, error } = await supabase.rpc("rider_arrive_dropoff", {
    p_errand_id: errandId,
    p_lng: point.lng,
    p_lat: point.lat,
  });
  if (error) {
    const coded = parseHandoffError(error.message);
    if (coded?.kind === "too_far") return { error: tooFarMessage(coded.meters), tooFarMeters: coded.meters };
    return { error: friendlyError(error.message) };
  }
  const arrivedAt = (data as { arrived_dropoff_at?: string | null } | null)?.arrived_dropoff_at;
  return arrivedAt ? { arrivedAt } : { error: "We couldn't record that you're here. Please try again." };
}

/** When the rider tapped "I'm here", or null. Null too on a project without the migration. */
export async function fetchArrival(errandId: string): Promise<string | null> {
  if (PROTOTYPE_MODE) return proto.fetchArrival(errandId);
  const { data, error } = await supabase.from("errands").select("arrived_dropoff_at").eq("id", errandId).maybeSingle();
  if (error || !data) return null;
  return (data as { arrived_dropoff_at: string | null }).arrived_dropoff_at ?? null;
}

/**
 * Whether this order needs the handoff code: a rider-fronted Pabili whose receipt reaches the ops amount. False on any
 * error, so a missing migration never blocks a rider (the server still enforces it).
 */
export async function fetchHandoffCodeNeeded(errandId: string): Promise<boolean> {
  if (PROTOTYPE_MODE) return proto.handoffCodeNeeded(errandId);
  const { data, error } = await supabase.rpc("handoff_code_needed", { p_errand_id: errandId });
  return !error && data === true;
}

export type CodeCheck = { ok: boolean; triesLeft: number; locked: boolean } | { error: string };

export async function checkHandoffCode(errandId: string, code: string): Promise<CodeCheck> {
  if (!isValidHandoffCodeInput(code)) return { error: "Enter the 4-digit code." };
  if (PROTOTYPE_MODE) return proto.checkHandoffCode(errandId, code);
  const { data, error } = await supabase.rpc("rider_check_handoff_code", { p_errand_id: errandId, p_code: code });
  if (error) return { error: friendlyError(error.message) };
  const row = (data ?? {}) as { ok?: boolean; tries_left?: number; locked?: boolean };
  return { ok: row.ok === true, triesLeft: Number(row.tries_left ?? 0), locked: row.locked === true };
}

function fallbackError(message: string): string {
  const coded = parseHandoffError(message);
  if (coded?.kind === "fallback_not_yet") return "Wait a few more minutes at the drop-off, then try again.";
  return friendlyError(message);
}

/** "Left with someone else": settles as usual and opens a review for ops. */
export async function settleWithoutCode(input: {
  errandId: string;
  cashCollectedCentavos: number;
  receivedBy: string;
  note?: string;
}): Promise<{ errand?: ErrandRow; error?: string }> {
  const receivedBy = cleanReceivedBy(input.receivedBy);
  if (!receivedBy) return { error: "Say who received the items." };
  if (PROTOTYPE_MODE) return proto.settleWithoutCode({ ...input, receivedBy });
  const { data, error } = await supabase.rpc("rider_settle_without_code", {
    p_errand_id: input.errandId,
    p_cash_collected_centavos: input.cashCollectedCentavos,
    p_received_by: receivedBy,
    p_note: input.note?.trim() || null,
  });
  if (error) return { error: fallbackError(error.message) };
  if (!data) return { error: "We couldn't record the payment. Please try again." };
  return { errand: mapErrand(data as ErrandDbRow) };
}

/** "Customer not here" / "Customer refused": the errand stays open and Norte follows up. */
export async function flagHandoffProblem(input: {
  errandId: string;
  kind: Exclude<HandoffProblemKind, "left_with_someone">;
  note?: string;
}): Promise<{ error?: string }> {
  if (PROTOTYPE_MODE) return proto.flagHandoffProblem(input);
  const { error } = await supabase.rpc("rider_flag_handoff_problem", {
    p_errand_id: input.errandId,
    p_kind: input.kind,
    p_note: input.note?.trim() || null,
  });
  return error ? { error: fallbackError(error.message) } : {};
}

/** The customer's own handoff code, or null (not theirs, not made yet, or no migration). */
export async function fetchHandoffCode(errandId: string): Promise<string | null> {
  if (PROTOTYPE_MODE) return proto.fetchHandoffCode(errandId);
  const { data, error } = await supabase
    .from("errand_handoff_codes")
    .select("code")
    .eq("errand_id", errandId)
    .maybeSingle();
  if (error || !data) return null;
  return (data as { code: string }).code;
}
