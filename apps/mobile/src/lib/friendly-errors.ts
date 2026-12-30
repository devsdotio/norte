import { PHASE1_BOGO } from "@norte/shared";

import { classifyNetworkError, NO_CONNECTION_MESSAGE } from "./network-errors";

/** React Native sets __DEV__; under Node (Vitest) fall back to NODE_ENV. */
const IS_DEV =
  typeof __DEV__ !== "undefined" ? __DEV__ : process.env.NODE_ENV !== "production";

const GENERIC = "Something didn't go through. Please try again.";

/**
 * Server and network messages for errands, places, receipts and going online,
 * rewritten as what the customer or rider can do next. Rider registration has
 * its own list in `rider-errors.ts`.
 */
const KNOWN: readonly [RegExp, string][] = [
  // Connection and sign-in
  [/not authenticated|jwt|refresh token|auth user not found/i,
    "You've been signed out. Please sign in again."],
  // F1.15 (20260106090000): a token still valid for a while after the account was deleted.
  [/this account was deleted/i, "This account was deleted. Sign up again to use Norte."],
  // A Storage file that is gone (removed after its retention period, or never finished uploading).
  [/object not found/i, "This photo is no longer available."],

  // Customer: places and requests
  [/choose a barangay from the list/i, "Please pick your barangay from the list."],
  [/pin your drop-off/i, "Pin your drop-off on the map first, so we can work out the delivery fee."],
  [/lng and lat/i, "We couldn't read your location. Try pinning it again."],
  [/invalid or disabled zone|zone not found|outside this errand zone/i,
    "Norte doesn't deliver to that spot yet. We're in Bogo City for now."],
  [/estimated goods required/i, "Add a rough total for your items so your rider knows how much to bring."],
  [/cannot select self/i, "You can't pick yourself as the rider."],
  [/rider (not online|is outside)/i, "That rider just went offline. Please pick another one."],
  [/over_budget_needs_approval/i, "This is more than the customer's budget. Ask them to approve the new total first."],
  [/rider location is out of date/i, "That rider hasn't been active for a while. Please pick another one."],
  [/rider already has an active errand/i, "That rider is busy with another errand. Please pick another one."],
  [/rider does not accept (pabili|padeliver)/i, "That rider doesn't take this kind of errand. Please pick another one."],
  [/rider insufficient float|insufficient float to accept/i,
    "That rider can't cover the cost of your items right now. Please pick another one."],
  [/rider_credit_topups_reference_idx/i, "That GCash reference number was already sent."],
  // F6.3 Pay online (paymongo-topup, 20260111090000). The function's and RPCs' own sentences pass through.
  [/top-up not found/i, "We couldn't find that top-up. Pull down to refresh."],
  [/rider_credit_topups_one_open_online/i,
    "You already have a GCash payment open. Pull down to refresh, then try again."],
  [/^not configured\.?$/i, "Paying online isn't ready yet. Please try again later or contact Norte."],
  [/^unauthorized\.?$/i, "You've been signed out. Please sign in again."],
  [/rider insufficient credit/i, "That rider can't take this errand right now. Please pick another one."],
  [/errand not awaiting (rider|confirm)/i, "This errand has already moved on. Pull down to see the latest."],
  [/confirm window expired/i, "The time to confirm has passed. Please send the request again."],
  [/confirm window still active/i, "The customer still has time to confirm. Please wait a moment."],
  [/cannot cancel/i, "This errand can't be cancelled anymore. Pull down to see the latest."],
  [/errand not found/i, "We couldn't find that errand. It may have been cancelled."],

  // Ratings (F7.3)
  [/already rated/i, "You've already rated this errand. Thanks!"],
  [/rating window closed/i, "Ratings close 7 days after delivery."],
  [/only delivered errands can be rated/i, "You can rate once the errand is delivered."],
  [/stars must be 1 to 5/i, "Tap a star to rate."],
  [/unknown tag|at most 4 tags/i, "Some of those tags can't be used. Pick them again."],
  [/comment too long/i, "Keep the note under 280 characters."],

  // Problem reports (F7.4, 20260114090000): the RPC's own sentences pass through.
  [/photo path must live under your own folder/i, "A photo didn't upload. Please add it again."],
  // Suki riders (F9.5)
  [/suki needs 3 errands together/i, "You can save a rider as suki after 3 errands together."],
  [/suki list is full/i, "You already have 10 suki riders. Remove one to add another."],
  [/cannot save yourself as suki/i, "You can't save yourself as suki."],

  // Vouchers (F9.1): the voucher on the quote was used or ran out before the order went in
  [/your promo changed/i, "Your promo changed, please check the fee again."],

  // Chat
  [/message not found/i, "That message is no longer there."],

  // Rider: running an errand
  [/rider not approved|must be approved first/i, "Your rider account needs to be approved first."],
  [/go online before/i, "Go online first, then try again."],
  [/zone_id required/i, "We couldn't find your area. Please try going online again."],
  [/declared cash exceeds tier cap|reserved float exceeds/i,
    "That's more cash than your rider tier allows. Enter a smaller amount."],
  [/receipt required before settlement/i, "Add a photo of the receipt before you collect payment."],
  // ADR-050 (20251228090000)
  [/handoff_code_required/i, "Enter the customer's handoff code first."],
  [/fallback_not_yet/i, "Wait a few more minutes at the drop-off, then try again."],
  [/unsupported receipt image type/i, "That photo type isn't supported. Please use a JPG or PNG."],
  [/cash collected is below/i, "The cash collected is less than the amount due. Check the amount."],
  [/cash collected required|goods total required/i, "Enter the amount first."],
  [/tip cannot be negative/i, "The tip can't be less than zero."],
  [/invalid status transition|errand not in (transit|purchasing)/i,
    "This errand has already moved on. Pull down to see the latest."],

  // Anything that reads like a database rule
  [/violates|value too long|invalid input syntax|out of range|duplicate key|permission denied|42501/i,
    "Some details don't look right. Check them and try again."],
];

/** A sentence our own server already writes for people: capitalised, ends with a full stop, no code. */
function isPlainSentence(message: string): boolean {
  return /^[A-Z][^]*[.!?]$/.test(message.trim()) && !/[_(){}]/.test(message);
}

/**
 * Turns a server or network error into plain words for customers and riders.
 * `fallback` replaces the generic line when the message isn't recognised.
 */
export function friendlyError(message: string | null | undefined, fallback: string = GENERIC): string {
  const raw = (message ?? "").trim();
  if (!raw) return fallback;
  const net = classifyNetworkError(raw);
  if (net === "offline" || net === "timeout") return NO_CONNECTION_MESSAGE;
  for (const [pattern, text] of KNOWN) {
    if (pattern.test(raw)) return text;
  }
  if (isPlainSentence(raw)) return raw;
  return IS_DEV ? raw : fallback;
}

/** Refusals of the rider's own Accept (F2.3, F2.8). The customer gets the same tokens when picking a rider, worded for them above. */
const ACCEPT_REFUSALS: readonly [RegExp, string][] = [
  [/insufficient float/i,
    "You don't have enough cash on hand for this job. If you're carrying more, update it in Account."],
  [/insufficient credit/i, "You don't have enough commission credit for this job. Top up, then accept."],
  [/rider not online/i, "Go online first, then accept."],
  [/rider location is out of date/i, "We can't see where you are. Turn on location, then try again."],
  [/rider is outside/i, "You're outside this job's area, so you can't take it."],
  [/rider does not accept/i, "You turned this service off. Turn it on in Account, then accept."],
  [/already has an active errand/i, "Finish your current job first."],
  [/confirm window expired/i, "Time ran out, so this request went back to the customer."],
  [/errand not awaiting (rider|confirm)/i, "This request is no longer open."],
  [/this rider gave this errand back/i, "You gave this job back, so you can't take it again."],
];

/** Why the rider couldn't accept a job, said to the rider. */
export function riderAcceptError(message: string): string {
  return ACCEPT_REFUSALS.find(([pattern]) => pattern.test(message))?.[1] ?? friendlyError(message);
}

/**
 * Why an order photo (receipt, proof, item or chat photo) can't be shown. A missing file is one removed after the
 * retention period (F7.7, 20260107090000), so the copy says how long photos are kept; anything else as usual.
 */
export function orderPhotoError(message: string | undefined): string {
  if (message && /object not found/i.test(message)) {
    return `This photo is no longer available. Order photos are kept for ${PHASE1_BOGO.orderPhotoRetentionDays} days after the order ends.`;
  }
  return friendlyError(message);
}
