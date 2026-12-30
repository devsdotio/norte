"use server";

import { revalidatePath } from "next/cache";

import { saveSupportContact } from "@/lib/admin/credit";
import { setHandoffCodeMin } from "@/lib/admin/handoff-reviews";
import { setRideDiscount } from "@/lib/admin/rides";
import { friendlyAdminError } from "@/lib/friendly-error";

/** Returned, not thrown: production server actions hide thrown messages. */
export type SettingsActionResult = { error?: string };

/** ADR-050 — the receipt amount from which orders need the handoff code, null = never (`admin_set_handoff_code_min`). */
export async function setHandoffCodeMinAction(centavos: number | null): Promise<SettingsActionResult> {
  try {
    await setHandoffCodeMin(centavos);
    return {};
  } catch (e) {
    return { error: friendlyAdminError(e, "That didn't go through. Please try again.") };
  } finally {
    revalidatePath("/settings");
  }
}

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

/** F4.5 — the senior / PWD / student ride discount in permille (`admin_set_ride_discount`; `assertAdmin` in the library). */
export async function setRideDiscountAction(permille: number): Promise<SettingsActionResult> {
  try {
    await setRideDiscount(permille);
    return {};
  } catch (e) {
    return { error: friendlyAdminError(e, "That didn't go through. Please try again.") };
  } finally {
    revalidatePath("/settings");
  }
}
