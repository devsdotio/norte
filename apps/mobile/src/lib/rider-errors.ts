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
  [/not authenticated|jwt|refresh token/i, "Your session has ended. Sign in again to continue."],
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
