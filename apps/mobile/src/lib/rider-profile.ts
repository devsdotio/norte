import { KycStatus, type VehicleTier } from "@norte/shared";

import { supabase } from "./supabase";

export type RiderProfileRow = {
  profileId: string;
  vehicleTier: VehicleTier;
  kycStatus: KycStatus;
  pabiliEnabled: boolean;
  padeliverEnabled: boolean;
};

type RiderProfileDbRow = {
  profile_id: string;
  vehicle_tier: number;
  kyc_status: string;
  pabili_enabled: boolean;
  padeliver_enabled: boolean;
};

function mapRow(row: RiderProfileDbRow): RiderProfileRow {
  return {
    profileId: row.profile_id,
    vehicleTier: row.vehicle_tier as VehicleTier,
    kycStatus: row.kyc_status as KycStatus,
    pabiliEnabled: row.pabili_enabled,
    padeliverEnabled: row.padeliver_enabled,
  };
}

export async function fetchOwnRiderProfile(
  userId: string,
): Promise<RiderProfileRow | null> {
  const { data, error } = await supabase
    .from("rider_profiles")
    .select("profile_id, vehicle_tier, kyc_status, pabili_enabled, padeliver_enabled")
    .eq("profile_id", userId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  if (!data) return null;
  return mapRow(data as RiderProfileDbRow);
}

// F5.1 — clients cannot UPDATE rider_profiles, so toggles go through this RPC.
export async function setRiderServiceToggles(input: {
  pabiliEnabled: boolean;
  padeliverEnabled: boolean;
}): Promise<{ profile?: RiderProfileRow; error?: string }> {
  const { data, error } = await supabase.rpc("rider_set_service_toggles", {
    p_pabili_enabled: input.pabiliEnabled,
    p_padeliver_enabled: input.padeliverEnabled,
  });

  if (error) {
    return { error: error.message };
  }
  if (!data) {
    return { error: "Service toggles not saved." };
  }
  return { profile: mapRow(data as RiderProfileDbRow) };
}

export async function createRiderProfile(input: {
  userId: string;
  displayName: string;
  vehicleTier: VehicleTier;
}): Promise<{ error?: string }> {
  const { error: ensureError } = await supabase.rpc("ensure_user_profile");
  if (ensureError) {
    return { error: ensureError.message };
  }

  const { error: profileError } = await supabase
    .from("profiles")
    .update({ display_name: input.displayName.trim() })
    .eq("id", input.userId);

  if (profileError) {
    return { error: profileError.message };
  }

  const { error: riderError } = await supabase.from("rider_profiles").insert({
    profile_id: input.userId,
    vehicle_tier: input.vehicleTier,
    kyc_status: KycStatus.Pending,
  });

  if (riderError) {
    if (riderError.code === "23505") {
      return { error: "You already registered as a rider." };
    }
    return { error: riderError.message };
  }

  return {};
}