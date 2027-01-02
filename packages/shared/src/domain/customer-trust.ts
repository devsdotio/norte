/**
 * Customer registration and trust (F1.2): new-customer goods cap, track-record
 * label shown to riders, display-name rules, and the privacy notice.
 */

import { SettlementMode } from "./enums";

export const CUSTOMER_NAME_MIN_CHARS = 2;
export const CUSTOMER_NAME_MAX_CHARS = 60;

/** Bump when `CUSTOMER_PRIVACY_NOTICE` changes; consent is recorded against this version. */
export const CUSTOMER_PRIVACY_VERSION = "2026-12-05";

/**
 * DRAFT: placeholder wording for the customer privacy notice. The final,
 * reviewed text is a launch blocker tracked in `docs/COMPLIANCE.md`.
 */
export const CUSTOMER_PRIVACY_NOTICE = [
  "What Norte collects: your phone number, your name, the places you save, and the errands you request.",
  "Why: to match you with a rider, get your errand to the right place, and keep Norte safe for customers and riders.",
  "Who can see it: the rider picked for your errand (your name, errand details and drop-off place) and Norte operations staff.",
  "Deletion: to ask us to delete your account and data, contact Norte support and we will process your request.",
].join("\n\n");

export type CustomerTrustSettings = {
  goodsCapCentavos: number;
  untilDelivered: number;
};

/** Goods cap in centavos while the customer is still new; `null` once they have enough deliveries. */
export function newCustomerGoodsLimit(
  deliveredCount: number,
  s: CustomerTrustSettings,
): number | null {
  return deliveredCount < s.untilDelivered ? s.goodsCapCentavos : null;
}

/** A receipt is over the cap only when the errand recorded one and the goods total is above it. */
export function isOverGoodsCap(goodsTotalCentavos: number, capCentavos: number | null): boolean {
  return capCentavos != null && goodsTotalCentavos > capCentavos;
}

/** Pay the store yourself only when the budget is over a new customer's cash-on-delivery limit. */
export function defaultPaymentChoice(
  budgetCentavos: number,
  limit: number | null,
): typeof SettlementMode.RiderFrontsCod | typeof SettlementMode.CustomerPaidSeller {
  return limit !== null && budgetCentavos > limit
    ? SettlementMode.CustomerPaidSeller
    : SettlementMode.RiderFrontsCod;
}

type PabiliChoice = typeof SettlementMode.RiderFrontsCod | typeof SettlementMode.CustomerPaidSeller;

/**
 * F2.4 — who pays the store, as the budget or the customer's limit changes. `over` is whether the budget is over
 * the new-customer limit, or null while the customer's record isn't loaded (or failed to load).
 * - Unknown, or no change: keep the current choice. A late or failed read never resets it.
 * - The limit has just loaded and the customer already picked: keep their pick.
 * - Otherwise (the budget crossed the limit): suggest paying the store over it, cash on delivery under it.
 */
export function nextPaymentChoice(input: {
  current: PabiliChoice;
  touched: boolean;
  prevOver: boolean | null;
  over: boolean | null;
}): PabiliChoice {
  const { current, touched, prevOver, over } = input;
  if (over === null || over === prevOver) return current;
  if (prevOver === null && touched) return current;
  return over ? SettlementMode.CustomerPaidSeller : SettlementMode.RiderFrontsCod;
}

export type CustomerTrackRecord = {
  deliveredCount: number;
  atFaultCancelCount: number;
  wrongPinReports: number;
};

/** What a rider sees about a customer: a headline and an optional no-show warning. */
export function trackRecordLabel(r: CustomerTrackRecord): { text: string; warning: string | null } {
  const text = r.deliveredCount > 0 ? `${r.deliveredCount} delivered` : "New customer";
  const warning =
    r.atFaultCancelCount > 0
      ? `· ${r.atFaultCancelCount} no-show${r.atFaultCancelCount === 1 ? "" : "s"}`
      : null;
  return { text, warning };
}

export function validateCustomerName(
  raw: string,
): { ok: true; name: string } | { ok: false; error: string } {
  const name = raw.trim();
  if (name.length < CUSTOMER_NAME_MIN_CHARS) {
    return { ok: false, error: `Enter your name (at least ${CUSTOMER_NAME_MIN_CHARS} characters).` };
  }
  if (name.length > CUSTOMER_NAME_MAX_CHARS) {
    return { ok: false, error: `Name is too long (max ${CUSTOMER_NAME_MAX_CHARS} characters).` };
  }
  if (!/\p{L}/u.test(name)) {
    return { ok: false, error: "Use letters in your name, not only numbers." };
  }
  return { ok: true, name };
}
