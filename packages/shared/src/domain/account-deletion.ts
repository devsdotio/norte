/**
 * Account deletion (F1.15, ADR-054). The delete-account Edge Function answers with one of these codes; the
 * database function `account_delete` (20260106090000, last redefined in 20260119090000) decides them. Deletion is immediate and anonymises the
 * account in place: orders, chat, earnings and payments stay as history without the name or phone.
 */

/** Why a deletion was refused. Nothing changed; the person clears it and tries again. */
export const ACCOUNT_DELETION_BLOCKS = [
  "open_order",
  "open_job",
  "open_case",
  "credit_left",
  "credit_owed",
  "topup_pending",
  "customer_on_hold",
] as const;

export type AccountDeletionBlock = (typeof ACCOUNT_DELETION_BLOCKS)[number];

export function isAccountDeletionBlock(value: unknown): value is AccountDeletionBlock {
  return typeof value === "string" && (ACCOUNT_DELETION_BLOCKS as readonly string[]).includes(value);
}

/** What the person must do before the account can be deleted. */
export const accountDeletionBlockMessage: Record<AccountDeletionBlock, string> = {
  open_order: "You have an order in progress. Wait until it's delivered or cancelled, then try again.",
  open_job: "You have a job in progress. Finish it first, then try again.",
  open_case: "Norte is still sorting out a past order or job with you. Contact Norte to finish it, then try again.",
  credit_left:
    "You still have commission credit. Contact Norte to get it refunded, then try again. It isn't lost when you wait.",
  credit_owed: "Your commission credit is below zero. Contact Norte to settle it, then try again.",
  topup_pending:
    "A top-up is still being checked, or a GCash payment ended less than a day ago. Wait a day, then try again.",
  // 20260119090000: a customer ops put on hold (audit 2026-12-28 §2 #3).
  customer_on_hold:
    "Your account is on hold, so it can't be deleted yet. Contact Norte support to sort it out, then try again.",
};

/** The word typed to confirm, so the button can't be pressed by accident. */
export const ACCOUNT_DELETION_CONFIRM_WORD = "DELETE";

export function isAccountDeletionConfirmed(typed: string): boolean {
  return typed.trim().toUpperCase() === ACCOUNT_DELETION_CONFIRM_WORD;
}

/** What happens, shown before the person confirms. */
export const ACCOUNT_DELETION_SUMMARY = [
  "Your name, phone number, saved places and notifications are removed, and you're signed out on every phone.",
  "Past orders, chats and payments stay in Norte's records without your name, as the law and our accounts need.",
  "Unused vouchers are cancelled.",
  "You can sign up again with the same number later, as a new account.",
] as const;

/** Extra lines for someone who also rides. */
export const ACCOUNT_DELETION_RIDER_SUMMARY = [
  "Your rider account ends. Your ID, licence and plate stay on file for 12 months and can't be used for another rider account without Norte.",
] as const;
