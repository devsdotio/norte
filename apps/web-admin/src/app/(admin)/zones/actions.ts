"use server";

import { revalidatePath } from "next/cache";
import type { FareRates } from "@norte/shared";

import { assignBarangays, deleteFareZone, saveFareZone } from "@/lib/admin/fares";

/** Returned, not thrown: production server actions hide thrown messages. */
export type FareActionResult = { error?: string };

async function run(action: () => Promise<void>): Promise<FareActionResult> {
  try {
    await action();
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Action failed" };
  } finally {
    revalidatePath("/zones");
  }
}

// Every call authenticates through lib/admin/fares (`assertAdmin`).
export async function saveFareZoneAction(input: {
  serviceZoneSlug: string;
  fareZoneId: string | null;
  name: string;
  rates: FareRates;
}): Promise<FareActionResult> {
  return run(() => saveFareZone(input));
}

export async function assignBarangaysAction(fareZoneId: string, barangays: string[]): Promise<FareActionResult> {
  return run(() => assignBarangays(fareZoneId, barangays));
}

export async function deleteFareZoneAction(fareZoneId: string): Promise<FareActionResult> {
  return run(() => deleteFareZone(fareZoneId));
}
