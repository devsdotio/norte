"use server";

import { revalidatePath } from "next/cache";
import type { FareConfig } from "@norte/shared";

import { setZoneFare } from "@/lib/admin/fares";
import { friendlyAdminError } from "@/lib/friendly-error";

/** Returned, not thrown: production server actions hide thrown messages. */
export type FareActionResult = { error?: string };

/**
 * F7.5 — save a reviewed fare change. `setZoneFare` authenticates through `assertAdmin`, checks the
 * reason and the config; `admin_set_zone_fare` refuses a wrong zone name or a stale version.
 */
export async function saveZoneFareAction(
  zoneId: string,
  config: FareConfig,
  note: string,
  expectedVersionId: string,
  confirmZoneName: string,
): Promise<FareActionResult> {
  try {
    await setZoneFare(zoneId, config, note, expectedVersionId, confirmZoneName);
    return {};
  } catch (e) {
    return { error: friendlyAdminError(e, "Could not save the fare. Please try again.") };
  } finally {
    revalidatePath("/zones");
  }
}
