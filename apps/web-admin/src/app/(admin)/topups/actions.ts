"use server";

import { revalidatePath } from "next/cache";

import {
  adjustRiderCredit,
  resolveReconciliationItem,
  resolveTopupReview,
  reviewTopup,
  savePaymentSettings,
  type PaymentSettingsInput,
} from "@/lib/admin/credit";
import { friendlyAdminError } from "@/lib/friendly-error";

/** Returned, not thrown: production server actions hide thrown messages. */
export type CreditActionResult = { error?: string };

async function run(action: () => Promise<void>, paths: string[]): Promise<CreditActionResult> {
  try {
    await action();
    return {};
  } catch (e) {
    return { error: friendlyAdminError(e, "That didn't go through. Please try again.") };
  } finally {
    for (const path of paths) revalidatePath(path);
    // The sidebar badge counts waiting top-ups on every page.
    revalidatePath("/", "layout");
  }
}

// Each call below authenticates in the credit library (`assertAdmin`), and the RPC checks again.

/**
 * Approve a manual top-up (adds the credit) with the amount ops sees in Norte's GCash history, or reject it with a
 * reason the rider sees (F7.6, F6.3).
 */
export async function reviewTopupAction(
  topupId: string,
  approve: boolean,
  note: string,
  verifiedAmountCentavos?: number,
): Promise<CreditActionResult> {
  return run(() => reviewTopup(topupId, approve, note, verifiedAmountCentavos), ["/topups", "/riders"]);
}

/** Add (+) or take off (−) a rider's credit, with a reason kept in the ledger. */
export async function adjustRiderCreditAction(
  riderId: string,
  amountCentavos: number,
  reason: string,
): Promise<CreditActionResult> {
  return run(() => adjustRiderCredit(riderId, amountCentavos, reason), ["/riders"]);
}

/** Norte's GCash details, the credit limits, and the top-up switches and PayMongo expiry (F6.3). */
export async function savePaymentSettingsAction(input: PaymentSettingsInput): Promise<CreditActionResult> {
  return run(() => savePaymentSettings(input), ["/settings", "/topups"]);
}

/** F6.3 — credit a PayMongo top-up in review (the paid amount), or close it without credit; a note either way. */
export async function resolveTopupReviewAction(
  topupId: string,
  credit: boolean,
  note: string,
): Promise<CreditActionResult> {
  return run(() => resolveTopupReview(topupId, credit, note), ["/topups", "/riders", "/"]);
}

/** F6.3 — mark a reconciliation finding as handled, with a note of what was done. */
export async function resolveReconciliationItemAction(itemId: string, note: string): Promise<CreditActionResult> {
  return run(() => resolveReconciliationItem(itemId, note), ["/topups", "/"]);
}
