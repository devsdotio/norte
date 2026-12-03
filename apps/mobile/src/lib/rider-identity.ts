import {
  isGovernmentIdType,
  type GovernmentIdType,
  type RiderIdentityInput,
} from "@norte/shared";

import * as proto from "@/prototype/backend";
import { PROTOTYPE_MODE } from "@/prototype/mode";

import { friendlyRiderKycError } from "./rider-errors";
import { supabase } from "./supabase";

type RiderIdentityRow = {
  first_name: string;
  middle_name: string | null;
  last_name: string;
  birthdate: string;
  government_id_type: string;
  government_id_number: string;
};

export async function fetchRiderIdentity(riderId: string): Promise<RiderIdentityInput | null> {
  if (PROTOTYPE_MODE) return proto.fetchRiderIdentity();
  const { data, error } = await supabase
    .from("rider_identities")
    .select(
      "first_name, middle_name, last_name, birthdate, government_id_type, government_id_number",
    )
    .eq("rider_id", riderId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  if (!data) return null;

  const row = data as RiderIdentityRow;
  return {
    firstName: row.first_name,
    middleName: row.middle_name,
    lastName: row.last_name,
    birthdate: row.birthdate,
    governmentIdType: isGovernmentIdType(row.government_id_type)
      ? (row.government_id_type as GovernmentIdType)
      : null,
    governmentIdNumber: row.government_id_number,
  };
}

/** Server re-validates and locks this once the rider submits (F1.8). */
export async function saveRiderIdentity(input: RiderIdentityInput): Promise<{ error?: string }> {
  if (PROTOTYPE_MODE) return proto.saveRiderIdentity(input);
  const { error } = await supabase.rpc("rider_save_identity", {
    p_first_name: input.firstName.trim(),
    p_middle_name: input.middleName?.trim() || null,
    p_last_name: input.lastName.trim(),
    p_birthdate: input.birthdate.trim(),
    p_government_id_type: input.governmentIdType,
    p_government_id_number: input.governmentIdNumber.trim(),
  });
  return error ? { error: friendlyRiderKycError(error.message) } : {};
}
