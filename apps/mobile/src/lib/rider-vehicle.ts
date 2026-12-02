import { KYC_CONSENT_VERSION } from "@norte/shared";

import { supabase } from "./supabase";
import * as proto from "@/prototype/backend";
import { PROTOTYPE_MODE } from "@/prototype/mode";

export type RiderVehicleDetails = {
  riderId: string;
  plateNumber: string | null;
  orNumber: string | null;
  crNumber: string | null;
  make: string | null;
  model: string | null;
  color: string | null;
  franchiseNumber: string | null;
  engineNumber: string | null;
  chassisNumber: string | null;
  licenseNumber: string | null;
  licenseExpiry: string | null;
};

type RiderVehicleDetailsRow = {
  rider_id: string;
  plate_number: string | null;
  or_number: string | null;
  cr_number: string | null;
  make: string | null;
  model: string | null;
  color: string | null;
  franchise_number: string | null;
  engine_number: string | null;
  chassis_number: string | null;
  license_number: string | null;
  license_expiry: string | null;
};

function mapRow(row: RiderVehicleDetailsRow): RiderVehicleDetails {
  return {
    riderId: row.rider_id,
    plateNumber: row.plate_number,
    orNumber: row.or_number,
    crNumber: row.cr_number,
    make: row.make,
    model: row.model,
    color: row.color,
    franchiseNumber: row.franchise_number,
    engineNumber: row.engine_number,
    chassisNumber: row.chassis_number,
    licenseNumber: row.license_number,
    licenseExpiry: row.license_expiry,
  };
}

function clean(value: string | null | undefined): string | null {
  const trimmed = (value ?? "").trim();
  return trimmed.length > 0 ? trimmed : null;
}

export async function fetchRiderVehicleDetails(
  riderId: string,
): Promise<RiderVehicleDetails | null> {
  if (PROTOTYPE_MODE) return proto.fetchRiderVehicleDetails();
  const { data, error } = await supabase
    .from("rider_vehicle_details")
    .select("*")
    .eq("rider_id", riderId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  if (!data) return null;
  return mapRow(data as RiderVehicleDetailsRow);
}

export async function saveRiderVehicleDetails(
  input: RiderVehicleDetails,
): Promise<{ error?: string }> {
  if (PROTOTYPE_MODE) return proto.saveRiderVehicleDetails(input);
  const { error } = await supabase.from("rider_vehicle_details").upsert(
    {
      rider_id: input.riderId,
      plate_number: clean(input.plateNumber)?.toUpperCase() ?? null,
      or_number: clean(input.orNumber),
      cr_number: clean(input.crNumber),
      make: clean(input.make),
      model: clean(input.model),
      color: clean(input.color),
      franchise_number: clean(input.franchiseNumber),
      engine_number: clean(input.engineNumber),
      chassis_number: clean(input.chassisNumber),
      license_number: clean(input.licenseNumber)?.toUpperCase() ?? null,
      license_expiry: clean(input.licenseExpiry),
    },
    { onConflict: "rider_id" },
  );

  if (error) {
    return { error: error.message };
  }
  return {};
}

export async function acceptKycConsent(): Promise<{ error?: string }> {
  if (PROTOTYPE_MODE) return proto.acceptKycConsent();
  const { error } = await supabase.rpc("rider_accept_kyc_consent", {
    p_version: KYC_CONSENT_VERSION,
  });

  if (error) {
    return { error: error.message };
  }
  return {};
}

/** Server-enforced gate: required docs by tier, unit details, consent. */
export async function submitRiderKyc(): Promise<{ error?: string }> {
  if (PROTOTYPE_MODE) return proto.submitRiderKyc();
  const { error } = await supabase.rpc("rider_submit_kyc");

  if (error) {
    return { error: error.message };
  }
  return {};
}
