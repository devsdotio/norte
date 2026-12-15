import { isSukiAvailability, type SukiAvailability } from "@norte/shared";

import { friendlyError } from "./friendly-errors";
import { supabase } from "./supabase";
import * as proto from "@/prototype/backend";
import { PROTOTYPE_MODE } from "@/prototype/mode";

/*
 * Suki riders (F9.5, ADR-045). Server: 20251215090000 — `set_suki` is the only write; whether a rider can be saved yet comes from `suki_states`, never from the app's own count.
 * Booking a suki is the normal create + customer_select_rider, so every rider check still runs.
 */

export type Suki = {
  riderId: string;
  /** "Juan D." — verified first name + last initial. */
  shortName: string;
  vehicleTier: number;
  errandsTogether: number;
  availability: SukiAvailability;
  createdAt: string;
};

export type SukiState = {
  riderId: string;
  shortName: string;
  errandsTogether: number;
  isSuki: boolean;
  canAdd: boolean;
};

type SukiDbRow = {
  rider_id: string;
  short_name: string;
  vehicle_tier: number;
  errands_together: number;
  availability: string;
  created_at: string;
};
type StateDbRow = {
  rider_id: string;
  short_name: string;
  errands_together: number;
  is_suki: boolean;
  can_add: boolean;
};

export async function fetchMySukis(): Promise<{ sukis?: Suki[]; error?: string }> {
  if (PROTOTYPE_MODE) return proto.fetchMySukis();
  const { data, error } = await supabase.rpc("my_sukis");
  if (error) return { error: friendlyError(error.message, "We couldn't load your suki riders. Try again.") };
  return {
    sukis: ((data ?? []) as SukiDbRow[]).map((r) => ({
      riderId: r.rider_id,
      shortName: r.short_name,
      vehicleTier: r.vehicle_tier,
      errandsTogether: r.errands_together,
      availability: isSukiAvailability(r.availability) ? r.availability : "offline",
      createdAt: r.created_at,
    })),
  };
}

/** States for riders this customer has had; riders they never had are left out by the server. */
export async function fetchSukiStates(riderIds: string[]): Promise<Map<string, SukiState>> {
  const map = new Map<string, SukiState>();
  const ids = [...new Set(riderIds)].slice(0, 50);
  if (ids.length === 0) return map;
  if (PROTOTYPE_MODE) {
    for (const s of (await proto.fetchSukiStates(ids)).states ?? []) map.set(s.riderId, s);
    return map;
  }
  const { data, error } = await supabase.rpc("suki_states", { p_rider_ids: ids });
  if (error) return map;
  for (const r of (data ?? []) as StateDbRow[]) {
    map.set(r.rider_id, {
      riderId: r.rider_id,
      shortName: r.short_name,
      errandsTogether: r.errands_together,
      isSuki: r.is_suki,
      canAdd: r.can_add,
    });
  }
  return map;
}

/** Save or remove a suki. Resolves with the new state, or an error sentence. */
export async function setSuki(riderId: string, on: boolean): Promise<{ isSuki?: boolean; error?: string }> {
  if (PROTOTYPE_MODE) {
    const result = await proto.setSuki(riderId, on);
    return result.error ? { error: friendlyError(result.error) } : result;
  }
  const { data, error } = await supabase.rpc("set_suki", { p_rider_id: riderId, p_on: on });
  if (error) return { error: friendlyError(error.message, "We couldn't update your suki. Try again.") };
  return { isSuki: data === true };
}
