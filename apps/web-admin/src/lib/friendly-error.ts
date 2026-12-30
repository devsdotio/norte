/** The database update for a feature isn't applied yet. */
const NOT_SWITCHED_ON = /does not exist|could not find the (table|function)|PGRST20[25]/i;

/**
 * Plain-language messages for admins. The technical message still goes to the
 * server log so a developer can trace it; the person at the desk sees what
 * happened and what to do.
 */
const KNOWN: readonly [RegExp, string][] = [
  [/fetch failed|network|timed? ?out|ENOTFOUND|ECONNRESET|UND_ERR/i,
    "We couldn't connect. Check your internet, then refresh the page."],
  // F1.15 (20260106090000): a person who deleted their account can't be reinstated or restored.
  [/deleted (by its owner|their account) and cannot be reinstated|deleted account cannot be restored/i,
    "This person deleted their account, so it can't be reinstated. They can sign up again as a new account."],
  [/admin required|not an admin|42501|permission denied|forbidden/i,
    "Your account doesn't have admin access for this."],
  [/not authenticated|jwt|session/i, "You've been signed out. Please sign in again."],
  [/SERVICE_ROLE|Missing Supabase URL|Invalid API key/i,
    "The admin isn't fully set up on this computer yet. Ask the Norte developers to finish the setup."],
  [NOT_SWITCHED_ON,
    "This part of the admin isn't switched on yet. Ask the Norte developers to finish the update."],
  [/invalid login credentials/i, "That email and password don't match. Please try again."],
  [/email not confirmed/i, "This email hasn't been confirmed yet. Check your inbox for the confirmation link."],
  [/fare zone not found/i, "That fare zone no longer exists. Refresh the page to see the latest."],
  // F7.5 (20260105090000): a fare change needs a reason, the zone's name and the version it was based on.
  [/write why you're changing the fare/i, "Write why you're changing the fare, in at least 10 characters."],
  [/keep the reason under 500 characters/i, "Keep the reason under 500 characters."],
  [/type the zone's name exactly/i, "Type the zone's name exactly as shown, with the same capital letters."],
  [/fare changed since you opened it/i,
    "The fare changed since you opened it. Start again from the latest fare, then review the change."],
  [/same as the current fare/i, "This is the same as the current fare. Change at least one value, or cancel."],
  // F4.5 (20260120090000): a ride fare number the form should have caught names its column.
  [/must be a whole number from 0 to 1,000,000/i,
    "Some fare values are out of range. Check them and try again."],
  // F4.1 (20260121090000): the permit was purged or deleted while the queue was open.
  [/permit not found/i, "We couldn't find that permit. Refresh the page to see the latest."],
  [/^zone not found/i, "That zone no longer exists. Refresh the page to see the latest."],
  [/case not found/i, "We couldn't find that case. Refresh the page to see the latest."],
  [/errand not found/i, "We couldn't find that errand. Refresh the page to see the latest."],
  [/top-up not found/i, "We couldn't find that top-up. Refresh the page to see the latest."],
  // F6.3 (20260104090000): the manual approve's verified amount, and PayMongo rows.
  [/doesn't match the rider's amount/i,
    "That doesn't match the rider's amount. Reject it with a reason, or ask the rider."],
  [/online top-ups are added automatically/i,
    "Online top-ups are added automatically when PayMongo confirms the payment. Nothing to approve here."],
  [/payment expiry between/i, "Set the payment expiry between 10 and 1,440 minutes."],
  // F6.3 (20260104100000): resolving a PayMongo top-up in review, and reconciliation findings.
  [/add the credit or close it without credit/i, "Choose to add the credit or close it without credit."],
  [/write a note of at least 10 characters/i, "Write a note of at least 10 characters."],
  [/keep the note under 500 characters/i, "Keep the note under 500 characters."],
  [/cannot review your own top-up/i, "You can't review your own top-up. Ask another admin."],
  [/isn't waiting for review/i, "This top-up isn't waiting for review. Refresh the page to see the latest."],
  [/no paid amount to add/i, "There is no paid amount to add. Close it without credit instead."],
  [/can't be credited as it is/i,
    "This payment can't be credited as it is. Close it with a note, then adjust the rider's credit on the Riders page."],
  [/item was already resolved/i, "This finding was already resolved. Refresh the page to see the latest."],
  [/couldn't find that item/i, "We couldn't find that finding. Refresh the page to see the latest."],
  [/expense not found/i, "We couldn't find that expense. Refresh the page to see the latest."],
  [/report not found/i, "We couldn't find that report. Refresh the page to see the latest."],
  [/store not found/i, "We couldn't find that store. Refresh the page to see the latest."],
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
  // A migration that isn't applied yet is expected, so it doesn't open the Next.js error box in development.
  if (raw) console[NOT_SWITCHED_ON.test(raw) ? "warn" : "error"]("[admin]", raw);
  if (!raw) return fallback;
  for (const [pattern, text] of KNOWN) {
    if (pattern.test(raw)) return text;
  }
  return isPlainSentence(raw) ? raw : fallback;
}
