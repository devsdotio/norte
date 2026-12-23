/** React Native sets __DEV__; under Node (Vitest) fall back to NODE_ENV. */
const IS_DEV =
  typeof __DEV__ !== "undefined" ? __DEV__ : process.env.NODE_ENV !== "production";

const GENERIC = "We couldn't save that. Check your connection and try again.";

/**
 * Server messages that are technical, mapped to what the rider should do.
 * Messages the RPCs already write as sentences for riders pass through as-is.
 */
const KNOWN: readonly [RegExp, string][] = [
  [/network request failed|failed to fetch|fetch failed|timed? ?out/i,
    "We couldn't reach Norte. Check your connection and try again."],
  [/not authenticated|jwt|refresh token/i, "You've been signed out. Please sign in again."],
  [/invalid vehicle tier/i, "Choose your vehicle tier again."],
  [/rider profile required/i, "Start your rider registration from the vehicle step."],
  [/kyc consent required|consent version required/i,
    "Tick the consent box on the Documents step first."],
  [/vehicle details (required|incomplete)/i,
    "Some unit details are missing. Complete the Unit step, then submit."],
  [/driver license is expired/i, "Your driver's license has expired. Renew it before applying."],
  [/missing or rejected kyc documents/i,
    "Some photos are missing or need retaking. Open the Documents step."],
  [/kyc cannot be submitted/i,
    "Your application can't be submitted right now. Pull down to refresh, then try again."],
  // F6.3 Xendit top-ups (20260104100000). "Pay with GCash is off…" and the amount limits pass through as written.
  [/top-up not found/i, "We couldn't find that top-up. Pull down to refresh."],
  [/rider_credit_topups_one_open_xendit/i,
    "You already have a GCash payment open. Pull down to refresh, then try again."],
  // xendit-topup's own {error} sentences and "GCash reference top-ups are off. Use Pay with GCash." pass through.
  [/^not configured\.?$/i, "Pay with GCash isn't ready yet. Please try again later or contact Norte."],
  [/^unauthorized\.?$/i, "You've been signed out. Please sign in again."],
  [/violates check constraint|value too long|invalid input syntax|out of range/i,
    "Some details aren't in the right format. Check the fields and try again."],
];

/** A rider-facing sentence from our own RPCs: capitalised and ends with a full stop. */
function isRiderSentence(message: string): boolean {
  return /^[A-Z][^]*[.!?]$/.test(message.trim()) && !/[_(){}]/.test(message);
}

/** Turns a rider registration RPC / network error into plain text (F1.8). */
export function friendlyRiderKycError(message: string | null | undefined): string {
  const raw = (message ?? "").trim();
  if (!raw) return GENERIC;
  for (const [pattern, text] of KNOWN) {
    if (pattern.test(raw)) return text;
  }
  if (isRiderSentence(raw)) return raw;
  return IS_DEV ? raw : GENERIC;
}

/** Server refusals the rider screens act on instead of only showing a message. */
export type RiderErrorKind = "over_limit" | "over_budget";

/**
 * F1.2 — recognise a refusal from its raw server token. Check the raw
 * `error.message` before `friendlyError` rewrites it (production builds turn
 * unknown tokens into a generic line).
 */
export function riderErrorKind(message: string | null | undefined): RiderErrorKind | null {
  const raw = (message ?? "").trim();
  if (raw === "over_new_customer_cap") return "over_limit";
  // F6.5: above 110% of the budget, the customer must approve the total first.
  if (raw === "over_budget_needs_approval") return "over_budget";
  return null;
}
