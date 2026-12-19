/**
 * F7.4 — how people reach Norte. Ops sets a phone and/or a Facebook link in admin Settings
 * (`admin_set_support_contact`, 20251226090000); the app reads them with `support_contact()`, before sign-in too.
 * The database checks the same rules.
 */

export type SupportContact = {
  phone: string | null;
  facebookUrl: string | null;
};

export type SupportAction = {
  kind: "call" | "facebook";
  label: string;
  url: string;
};

/** A Philippine mobile number as stored: 11 digits starting with 09. */
export const SUPPORT_PHONE_PATTERN = /^09\d{9}$/;
/** Facebook page or Messenger links only, over https; printable ASCII after the host (same as the database). */
export const SUPPORT_FACEBOOK_URL_PATTERN = /^https:\/\/(www\.facebook\.com|facebook\.com|m\.me)\/[!-~]+$/;
export const SUPPORT_FACEBOOK_URL_MAX_LENGTH = 200;

/** The phone as stored: spaces and dashes dropped; blank is null. */
export function normalizeSupportPhone(input: string | null | undefined): string | null {
  const value = (input ?? "").replace(/[\s-]/g, "");
  return value === "" ? null : value;
}

/** The link as stored: trimmed; blank is null. */
export function normalizeSupportFacebookUrl(input: string | null | undefined): string | null {
  const value = (input ?? "").trim();
  return value === "" ? null : value;
}

/** What is wrong with what ops typed, or null. Blank fields are fine (they clear the value). */
export function supportContactProblem(input: { phone: string; facebookUrl: string }): string | null {
  const phone = normalizeSupportPhone(input.phone);
  const url = normalizeSupportFacebookUrl(input.facebookUrl);
  if (phone !== null && !SUPPORT_PHONE_PATTERN.test(phone)) {
    return "Enter the support phone as 11 digits starting with 09.";
  }
  if (url !== null && (url.length > SUPPORT_FACEBOOK_URL_MAX_LENGTH || !SUPPORT_FACEBOOK_URL_PATTERN.test(url))) {
    return "Enter a Facebook link starting with https://www.facebook.com/, https://facebook.com/ or https://m.me/.";
  }
  return null;
}

/**
 * The buttons to show, phone first. A value that doesn't pass the rules is left out rather than shown, so a bad
 * value can never become a link. Nothing set: no buttons.
 */
export function supportActions(contact: SupportContact | null | undefined): SupportAction[] {
  if (!contact) return [];
  const actions: SupportAction[] = [];
  const phone = normalizeSupportPhone(contact.phone);
  if (phone !== null && SUPPORT_PHONE_PATTERN.test(phone)) {
    actions.push({ kind: "call", label: "Call Norte", url: `tel:+63${phone.slice(1)}` });
  }
  const url = normalizeSupportFacebookUrl(contact.facebookUrl);
  if (url !== null && url.length <= SUPPORT_FACEBOOK_URL_MAX_LENGTH && SUPPORT_FACEBOOK_URL_PATTERN.test(url)) {
    actions.push({ kind: "facebook", label: "Message Norte on Facebook", url });
  }
  return actions;
}
