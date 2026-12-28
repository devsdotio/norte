import { friendlyError } from "./friendly-errors";
import { supabase } from "./supabase";
import { PROTOTYPE_MODE } from "@/prototype/mode";

/*
 * Why an errand was cancelled, for the customer (F7.4). Ops must give a reason when they cancel
 * (`admin_cancel_errand`, 20251204140000) and it is kept on the 'cancelled' status event, which the errand's
 * customer can read (errand_events_select_participant). The sweep that cancels a request nobody picked writes
 * 'timeout' (20251221090000). A cancel by the customer themself has no note, so nothing is shown.
 */

export type CancelEvent = { note: string | null; actorId: string | null };

/** The sentence to show, or null when there is nothing to say. */
export function cancelReasonText(event: CancelEvent | null, customerId: string | null): string | null {
  if (!event) return null;
  const note = event.note?.trim() ?? "";
  if (note === "timeout" && event.actorId == null) {
    return "No rider took this errand in time, so it was cancelled.";
  }
  if (!note || event.actorId == null || event.actorId === customerId) return null;
  return `Cancelled by Norte: ${note}`;
}

/** The latest 'cancelled' event's reason; null when none or it can't be read (the card just shows no reason). */
export async function fetchCancelReason(errandId: string, customerId: string | null): Promise<string | null> {
  if (PROTOTYPE_MODE) return null;
  const { data, error } = await supabase
    .from("errand_status_events")
    .select("note, actor_id")
    .eq("errand_id", errandId)
    .eq("to_status", "cancelled")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    // Not shown: the status card already says it was cancelled. Kept readable for logs.
    void friendlyError(error.message);
    return null;
  }
  const row = data as { note: string | null; actor_id: string | null } | null;
  return cancelReasonText(row ? { note: row.note, actorId: row.actor_id } : null, customerId);
}
