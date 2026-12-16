/**
 * F1.2 — a customer ops put on hold (`profiles.customer_status = 'suspended'`). The server refuses new errands
 * (`customer_order_gate`: "Your account is on hold. Contact Norte support."); errands already under way carry on.
 */
export const ON_HOLD_TEXT =
  "Your account is on hold, so you can't place new errands right now. Errands already under way carry on. " +
  "Contact Norte support to sort it out.";

/** True for the server's refusal of a new errand from a customer on hold. */
export function isOnHoldError(message: string | null | undefined): boolean {
  return /account is on hold/i.test(message ?? "");
}

/** `profiles.customer_status` as the app reads it: anything but 'suspended' can order. */
export function isOnHoldStatus(status: string | null | undefined): boolean {
  return status === "suspended";
}
