"use server";

import { revalidatePath } from "next/cache";
import type { FareConfig } from "@norte/shared";

import { setZoneFare } from "@/lib/admin/fares";
import {
  setZoneRideFare,
  setZoneRideSettings,
  type ZoneRideFareInput,
  type ZoneRideSettingsInput,
} from "@/lib/admin/rides";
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

/**
 * F4.1 — a zone's ride switch, platform authorisation and commission. `setZoneRideSettings` authenticates through
 * `assertAdmin`; `admin_set_zone_ride_settings` refuses a switch-on without a fare or (motorcycle) authorisation.
 */
export async function saveZoneRideSettingsAction(input: ZoneRideSettingsInput): Promise<FareActionResult> {
  try {
    await setZoneRideSettings(input);
    return {};
  } catch (e) {
    return { error: friendlyAdminError(e, "Could not save the ride settings. Please try again.") };
  } finally {
    revalidatePath("/zones");
  }
}

/** F4.5 — a new official ride fare version; refused for a stale version, a wrong zone name or no change. */
export async function saveZoneRideFareAction(input: ZoneRideFareInput): Promise<FareActionResult> {
  try {
    await setZoneRideFare(input);
    return {};
  } catch (e) {
    return { error: friendlyAdminError(e, "Could not save the ride fare. Please try again.") };
  } finally {
    revalidatePath("/zones");
  }
}
