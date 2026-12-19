"use server";

import { revalidatePath } from "next/cache";

import { saveSupportContact } from "@/lib/admin/credit";
import { friendlyAdminError } from "@/lib/friendly-error";

/** Returned, not thrown: production server actions hide thrown messages. */
export type SettingsActionResult = { error?: string };

/** F7.4 — the support phone and Facebook link (`admin_set_support_contact`; `assertAdmin` in the library). */
export async function saveSupportContactAction(input: { phone: string; facebookUrl: string }): Promise<SettingsActionResult> {
  try {
    await saveSupportContact(input);
    return {};
  } catch (e) {
    return { error: friendlyAdminError(e, "That didn't go through. Please try again.") };
  } finally {
    revalidatePath("/settings");
  }
}
