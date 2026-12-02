import { KycStatus, type VehicleTier } from "@norte/shared";

import { supabase } from "./supabase";
import * as proto from "@/prototype/backend";
import { PROTOTYPE_MODE } from "@/prototype/mode";

export type RiderProfileRow = {
  profileId: string;
  vehicleTier: VehicleTier;
  kycStatus: KycStatus;
  pabiliEnabled: boolean;
  padeliverEnabled: boolean;
  kycSubmittedAt: string | null;
  kycConsentAt: string | null;
  kycConsentVersion: string | null;
};

export type RiderProfileDbRow = {
  profile_id: string;
  vehicle_tier: number;
  kyc_status: string;
  pabili_enabled: boolean;
  padeliver_enabled: boolean;
  kyc_submitted_at: string | null;
  kyc_consent_at: string | null;
  kyc_consent_version: string | null;
};

const RIDER_PROFILE_COLUMNS =
  "profile_id, vehicle_tier, kyc_status, pabili_enabled, padeliver_enabled, kyc_submitted_at, kyc_consent_at, kyc_consent_version";

export function mapRiderProfileRow(row: RiderProfileDbRow): RiderProfileRow {
  return {
    profileId: row.profile_id,
    vehicleTier: row.vehicle_tier as VehicleTier,
    kycStatus: row.kyc_status as KycStatus,
    pabiliEnabled: row.pabili_enabled,
    padeliverEnabled: row.padeliver_enabled,
    kycSubmittedAt: row.kyc_submitted_at,
    kycConsentAt: row.kyc_consent_at,
    kycConsentVersion: row.kyc_consent_version,
  };
}

export async function fetchOwnRiderProfile(
  userId: string,
): Promise<RiderProfileRow | null> {
  if (PROTOTYPE_MODE) return proto.fetchOwnRiderProfile();
  const { data, error } = await supabase
    .from("rider_profiles")
    .select(RIDER_PROFILE_COLUMNS)
    .eq("profile_id", userId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  if (!data) return null;
  return mapRiderProfileRow(data as RiderProfileDbRow);
}

// F5.1 — clients cannot UPDATE rider_profiles, so toggles go through this RPC.
export async function setRiderServiceToggles(input: {
  pabiliEnabled: boolean;
  padeliverEnabled: boolean;
}): Promise<{ profile?: RiderProfileRow; error?: string }> {
  if (PROTOTYPE_MODE) return proto.setRiderServiceToggles(input);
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
  return { profile: mapRiderProfileRow(data as RiderProfileDbRow) };
}

export async function createRiderProfile(input: {
  userId: string;
  displayName: string;
  vehicleTier: VehicleTier;
}): Promise<{ error?: string }> {
  if (PROTOTYPE_MODE) return proto.createRiderProfile(input);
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

  // Draft: the rider stays out of the admin queue until rider_submit_kyc().
  const { error: riderError } = await supabase.from("rider_profiles").insert({
    profile_id: input.userId,
    vehicle_tier: input.vehicleTier,
    kyc_status: KycStatus.Draft,
  });

  if (riderError) {
    if (riderError.code === "23505") {
      return { error: "You already registered as a rider." };
    }
    return { error: riderError.message };
  }

  return {};
}
