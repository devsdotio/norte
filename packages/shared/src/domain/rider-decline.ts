/**
 * F2.3 — why a rider declines a pick. Typed, or one of the suggestions; required, trimmed, at most 200 characters,
 * the same rules as `rider_decline_errand(p_errand_id, p_reason)` (20251227090000), which keeps it on the status
 * event for ops. The customer is not shown it: they simply pick another rider.
 */
export const RIDER_DECLINE_REASON_MAX = 200;

/** One-tap reasons shown as pills above the text field. */
export const RIDER_DECLINE_SUGGESTIONS = [
  "Too far from me",
  "Store is closed",
  "Budget too low",
  "Vehicle problem",
  "Ending my shift",
] as const;

export function riderDeclineReason(
  input: string,
): { ok: true; reason: string } | { ok: false; error: string } {
  const reason = input.trim();
  if (reason.length === 0) return { ok: false, error: "Say why you are declining." };
  if (reason.length > RIDER_DECLINE_REASON_MAX) {
    return { ok: false, error: `Keep the reason under ${RIDER_DECLINE_REASON_MAX} characters.` };
  }
  return { ok: true, reason };
}
