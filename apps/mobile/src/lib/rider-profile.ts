import { KycStatus, type VehicleTier } from "@norte/shared";

import { friendlyRiderKycError } from "./rider-errors";
import { supabase } from "./supabase";
import { friendlyError } from "./friendly-errors";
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
  /** Why ops rejected or suspended this rider. */
  kycStatusNote: string | null;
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
  kyc_status_note: string | null;
};

const RIDER_PROFILE_COLUMNS =
  "profile_id, vehicle_tier, kyc_status, pabili_enabled, padeliver_enabled, kyc_submitted_at, kyc_consent_at, kyc_consent_version, kyc_status_note";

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
    kycStatusNote: row.kyc_status_note,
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
    throw new Error(friendlyError(error.message));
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
    return { error: friendlyError(error.message) };
  }
  if (!data) {
    return { error: "Service toggles not saved." };
  }
  return { profile: mapRiderProfileRow(data as RiderProfileDbRow) };
}

/** Creates the draft rider, or corrects the tier while it is still editable (F1.8). */
export async function registerRider(vehicleTier: VehicleTier): Promise<{ error?: string }> {
  if (PROTOTYPE_MODE) return proto.registerRider(vehicleTier);
  const { error } = await supabase.rpc("rider_register", { p_vehicle_tier: vehicleTier });
  return error ? { error: friendlyRiderKycError(error.message) } : {};
}
