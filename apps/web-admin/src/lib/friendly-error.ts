/**
 * Plain-language messages for admins. The technical message still goes to the
 * server log so a developer can trace it; the person at the desk sees what
 * happened and what to do.
 */
const KNOWN: readonly [RegExp, string][] = [
  [/fetch failed|network|timed? ?out|ENOTFOUND|ECONNRESET|UND_ERR/i,
    "We couldn't connect. Check your internet, then refresh the page."],
  [/admin required|not an admin|42501|permission denied|forbidden/i,
    "Your account doesn't have admin access for this."],
  [/not authenticated|jwt|session/i, "You've been signed out. Please sign in again."],
  [/SERVICE_ROLE|Missing Supabase URL|Invalid API key/i,
    "The admin isn't fully set up on this computer yet. Ask the Norte developers to finish the setup."],
  [/does not exist|could not find the (table|function)|PGRST20[25]/i,
    "This part of the admin isn't switched on yet. Ask the Norte developers to finish the update."],
  [/invalid login credentials/i, "That email and password don't match. Please try again."],
  [/email not confirmed/i, "This email hasn't been confirmed yet. Check your inbox for the confirmation link."],
  [/fare zone not found/i, "That fare zone no longer exists. Refresh the page to see the latest."],
  [/case not found/i, "We couldn't find that case. Refresh the page to see the latest."],
  [/errand not found/i, "We couldn't find that errand. Refresh the page to see the latest."],
  [/top-up not found/i, "We couldn't find that top-up. Refresh the page to see the latest."],
  // F6.3 (20260104090000): the manual approve's verified amount, and Xendit rows.
  [/doesn't match the rider's amount/i,
    "That doesn't match the rider's amount. Reject it with a reason, or ask the rider."],
  [/xendit top-ups are added automatically/i,
    "Xendit top-ups are added automatically when Xendit confirms the payment. Nothing to approve here."],
  [/payment expiry between/i, "Set the payment expiry between 10 and 1,440 minutes."],
  [/report not found/i, "We couldn't find that report. Refresh the page to see the latest."],
  [/rider not found/i, "We couldn't find that rider. Refresh the page to see the latest."],
  [/violates|value too long|invalid input syntax|duplicate key/i,
    "Some details don't look right. Check them and try again."],
];

/** Sentences our server already writes for admins: capitalised, end with a full stop, no code. */
function isPlainSentence(message: string): boolean {
  return /^[A-Z][^]*[.!?]$/.test(message.trim()) && !/[_(){}=]/.test(message);
}

export function friendlyAdminError(error: unknown, fallback: string): string {
  const raw = (error instanceof Error ? error.message : typeof error === "string" ? error : "").trim();
  if (raw) console.error("[admin]", raw);
  if (!raw) return fallback;
  for (const [pattern, text] of KNOWN) {
    if (pattern.test(raw)) return text;
  }
  return isPlainSentence(raw) ? raw : fallback;
}
