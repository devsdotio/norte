import { KycStatus, type VehicleTier } from "@sugo/shared";

import { supabase } from "./supabase";

export type RiderProfileRow = {
  profileId: string;
  vehicleTier: VehicleTier;
  kycStatus: KycStatus;
};

function mapRow(row: {
  profile_id: string;
  vehicle_tier: number;
  kyc_status: string;
}): RiderProfileRow {
  return {
    profileId: row.profile_id,
    vehicleTier: row.vehicle_tier as VehicleTier,
    kycStatus: row.kyc_status as KycStatus,
  };
}

export async function fetchOwnRiderProfile(
  userId: string,
): Promise<RiderProfileRow | null> {
  const { data, error } = await supabase
    .from("rider_profiles")
    .select("profile_id, vehicle_tier, kyc_status")
    .eq("profile_id", userId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  if (!data) return null;
  return mapRow(data);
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