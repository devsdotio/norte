"use server";

import { revalidatePath } from "next/cache";

import { createPromoCode, disablePromoCode, saveCampaign, setRewardBudget, voidVoucher } from "@/lib/admin/promos";
import { friendlyAdminError } from "@/lib/friendly-error";

/** Returned, not thrown: production server actions hide thrown messages. */
export type PromoActionResult = { error?: string; code?: string };

async function run(action: () => Promise<PromoActionResult | void>): Promise<PromoActionResult> {
  try {
    return (await action()) ?? {};
  } catch (e) {
    return { error: friendlyAdminError(e, "That didn't go through. Please try again.") };
  } finally {
    revalidatePath("/promos");
  }
}

// Each call below authenticates in the library (`assertAdmin`).

export async function setBudgetAction(month: string, limitCentavos: number): Promise<PromoActionResult> {
  return run(() => setRewardBudget(month, limitCentavos));
}

export async function createPromoCodeAction(input: Parameters<typeof createPromoCode>[0]): Promise<PromoActionResult> {
  return run(async () => ({ code: await createPromoCode(input) }));
}

export async function disablePromoCodeAction(id: string): Promise<PromoActionResult> {
  return run(() => disablePromoCode(id));
}

export async function voidVoucherAction(id: string, reason: string): Promise<PromoActionResult> {
  return run(() => voidVoucher(id, reason));
}

export async function saveCampaignAction(input: Parameters<typeof saveCampaign>[0]): Promise<PromoActionResult> {
  return run(() => saveCampaign(input));
}
