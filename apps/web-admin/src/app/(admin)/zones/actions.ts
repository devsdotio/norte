"use server";

import { revalidatePath } from "next/cache";
import type { FareConfig } from "@norte/shared";

import { setZoneFare } from "@/lib/admin/fares";

/** Returned, not thrown: production server actions hide thrown messages. */
export type FareActionResult = { error?: string };

// `setZoneFare` authenticates through `assertAdmin` and validates the config.
export async function saveZoneFareAction(
  zoneId: string,
  config: FareConfig,
  note: string,
): Promise<FareActionResult> {
  try {
    await setZoneFare(zoneId, config, note);
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Could not save the fare." };
  } finally {
    revalidatePath("/zones");
  }
}
