"use server";

import { revalidatePath } from "next/cache";

import { saveCustomerTrustSettings, type AdminCustomerTrustSettings } from "@/lib/admin/credit";
import { setCustomerStatus } from "@/lib/admin/customers";
import { friendlyAdminError } from "@/lib/friendly-error";

/** Returned, not thrown: production server actions hide thrown messages. */
export type CustomerActionResult = { error?: string };

async function run(action: () => Promise<void>, paths: string[]): Promise<CustomerActionResult> {
  try {
    await action();
    return {};
  } catch (e) {
    return { error: friendlyAdminError(e, "That didn't go through. Please try again.") };
  } finally {
    for (const path of paths) revalidatePath(path);
  }
}

// Each call below authenticates in the library (`assertAdmin`).

/** Put a customer's account on hold. The reason (≥ 10 characters) is logged. */
export async function suspendCustomerAction(customerId: string, reason: string): Promise<CustomerActionResult> {
  return run(() => setCustomerStatus(customerId, "suspended", reason), ["/customers"]);
}

/** Let a suspended customer order again. */
export async function reinstateCustomerAction(customerId: string): Promise<CustomerActionResult> {
  return run(() => setCustomerStatus(customerId, "active", null), ["/customers"]);
}

/** New-customer limit and the wrong-pin flag (`admin_set_customer_trust_settings`). */
export async function saveCustomerTrustSettingsAction(input: AdminCustomerTrustSettings): Promise<CustomerActionResult> {
  return run(() => saveCustomerTrustSettings(input), ["/settings", "/customers", "/errands"]);
}
