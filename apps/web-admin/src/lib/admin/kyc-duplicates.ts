import { assertAdmin } from "@/lib/admin/session";
import { createServiceClient } from "@/lib/supabase/server";
import { normalizeKycMatchKey } from "@norte/shared";

import { allRows } from "./paged";

export type KycReuseField =
  | "license_number"
  | "plate_number"
  | "or_number"
  | "cr_number"
  | "government_id"
  | "person"
  | "photo";

export type KycReuseFlag = {
  field: KycReuseField;
  /** What matched, e.g. "License number". */
  label: string;
  otherRiderId: string;
  otherRiderName: string;
  /** The other account's KYC status — a `rejected` match is the one to look at. */
  otherRiderStatus: string;
};

type VehicleRow = {
  rider_id: string;
  plate_number: string | null;
  or_number: string | null;
  cr_number: string | null;
  license_number: string | null;
};

type DocumentRow = {
  rider_id: string;
  sha256: string | null;
};

type IdentityRow = {
  rider_id: string;
  first_name: string;
  last_name: string;
  birthdate: string;
  government_id_number: string;
};

type VehicleField = "license_number" | "plate_number" | "or_number" | "cr_number";

const VEHICLE_FIELDS: readonly { field: VehicleField; label: string }[] = [
  { field: "license_number", label: "License number" },
  { field: "plate_number", label: "Plate number" },
  { field: "or_number", label: "OR number" },
  { field: "cr_number", label: "CR number" },
] as const;

type Match = {
  riderId: string;
  field: KycReuseField;
  label: string;
  otherRiderId: string;
};

/**
 * Cross-account KYC reuse for the riders in the queue.
 *
 * Compares license number, plate, OR and CR against *every* rider account
 * (including rejected and approved ones — a rejected rider re-registering with
 * a new phone is the case this exists for), plus photo fingerprints and the same
 * legal name + birthdate. Advisory: exact ID, license and plate reuse is already
 * blocked at submit (F1.8); these flags catch what a hard rule cannot.
 *
 * Values are compared after `normalizeKycMatchKey`, which the database can't do in a filter, so every row is read
 * — in pages: one request stops at 1,000 rows without an error, and matches past that were silently missed.
 */
export async function fetchKycReuseFlags(
  riderIds: string[],
): Promise<Map<string, KycReuseFlag[]>> {
  await assertAdmin();
  const result = new Map<string, KycReuseFlag[]>();
  if (riderIds.length === 0) return result;

  const supabase = createServiceClient();

  // Each read is ordered by its unique key, so pages neither skip nor repeat a row.
  const [vehicleRows, documentRows, identityRows] = await Promise.all([
    allRows<VehicleRow>((from, to) =>
      supabase
        .from("rider_vehicle_details")
        .select("rider_id, plate_number, or_number, cr_number, license_number")
        .order("rider_id")
        .range(from, to),
    ),
    allRows<DocumentRow>((from, to) =>
      supabase
        .from("rider_kyc_documents")
        .select("rider_id, sha256")
        .not("sha256", "is", null)
        .order("id")
        .range(from, to),
    ),
    allRows<IdentityRow>((from, to) =>
      supabase
        .from("rider_identities")
        .select("rider_id, first_name, last_name, birthdate, government_id_number")
        .order("rider_id")
        .range(from, to),
    ),
  ]);

  const ridersByValue = new Map<string, string[]>();
  for (const row of vehicleRows) {
    for (const { field } of VEHICLE_FIELDS) {
      const key = normalizeKycMatchKey(row[field]);
      if (!key) continue;
      const indexKey = `${field}:${key}`;
      const riders = ridersByValue.get(indexKey) ?? [];
      if (!riders.includes(row.rider_id)) riders.push(row.rider_id);
      ridersByValue.set(indexKey, riders);
    }
  }

  const ridersByHash = new Map<string, string[]>();
  for (const row of documentRows) {
    if (!row.sha256) continue;
    const riders = ridersByHash.get(row.sha256) ?? [];
    if (!riders.includes(row.rider_id)) riders.push(row.rider_id);
    ridersByHash.set(row.sha256, riders);
  }

  // Government ID and license numbers share one namespace, like the DB claim.
  const identityByRider = new Map(identityRows.map((row) => [row.rider_id, row]));
  const ridersByPerson = new Map<string, string[]>();
  const addRider = (map: Map<string, string[]>, key: string, riderId: string) => {
    const riders = map.get(key) ?? [];
    if (!riders.includes(riderId)) riders.push(riderId);
    map.set(key, riders);
  };
  const personKey = (row: IdentityRow) =>
    [row.first_name, row.last_name, row.birthdate].map((v) => v.trim().toLowerCase()).join("|");
  for (const row of identityRows) {
    addRider(ridersByPerson, personKey(row), row.rider_id);
    const key = normalizeKycMatchKey(row.government_id_number);
    if (key) addRider(ridersByValue, `license_number:${key}`, row.rider_id);
  }

  const vehicleByRider = new Map(vehicleRows.map((row) => [row.rider_id, row]));
  const hashesByRider = new Map<string, string[]>();
  for (const row of documentRows) {
    if (!row.sha256) continue;
    const hashes = hashesByRider.get(row.rider_id) ?? [];
    hashes.push(row.sha256);
    hashesByRider.set(row.rider_id, hashes);
  }

  const matches: Match[] = [];
  for (const riderId of riderIds) {
    const vehicle = vehicleByRider.get(riderId);
    if (vehicle) {
      for (const { field, label } of VEHICLE_FIELDS) {
        const key = normalizeKycMatchKey(vehicle[field]);
        if (!key) continue;
        for (const otherRiderId of ridersByValue.get(`${field}:${key}`) ?? []) {
          if (otherRiderId !== riderId) {
            matches.push({ riderId, field, label, otherRiderId });
          }
        }
      }
    }

    const identity = identityByRider.get(riderId);
    if (identity) {
      const key = normalizeKycMatchKey(identity.government_id_number);
      for (const otherRiderId of key ? (ridersByValue.get(`license_number:${key}`) ?? []) : []) {
        if (otherRiderId !== riderId) {
          matches.push({
            riderId,
            field: "government_id",
            label: "Government ID number",
            otherRiderId,
          });
        }
      }
      for (const otherRiderId of ridersByPerson.get(personKey(identity)) ?? []) {
        if (otherRiderId !== riderId) {
          matches.push({ riderId, field: "person", label: "Same name and birthdate", otherRiderId });
        }
      }
    }

    for (const hash of hashesByRider.get(riderId) ?? []) {
      for (const otherRiderId of ridersByHash.get(hash) ?? []) {
        if (otherRiderId !== riderId) {
          matches.push({
            riderId,
            field: "photo",
            label: "Identical photo",
            otherRiderId,
          });
        }
      }
    }
  }

  if (matches.length === 0) return result;

  const otherRiderIds = [...new Set(matches.map((match) => match.otherRiderId))];
  const { data: profiles, error: profileError } = await supabase
    .from("rider_profiles")
    .select("profile_id, kyc_status, profiles!rider_profiles_profile_id_fkey ( display_name )")
    .in("profile_id", otherRiderIds);

  if (profileError) {
    throw new Error(profileError.message);
  }

  type ProfileJoin = { display_name: string } | { display_name: string }[] | null;
  const profileById = new Map<string, { name: string; status: string }>();
  for (const row of profiles ?? []) {
    const join = row.profiles as ProfileJoin;
    const profile = Array.isArray(join) ? join[0] : join;
    profileById.set(row.profile_id as string, {
      name: profile?.display_name?.trim() || "Unnamed rider",
      status: row.kyc_status as string,
    });
  }

  const seen = new Set<string>();
  for (const match of matches) {
    const dedupeKey = `${match.riderId}:${match.field}:${match.otherRiderId}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const other = profileById.get(match.otherRiderId);
    const flags = result.get(match.riderId) ?? [];
    flags.push({
      field: match.field,
      label: match.label,
      otherRiderId: match.otherRiderId,
      otherRiderName: other?.name ?? "Unknown rider",
      otherRiderStatus: other?.status ?? "unknown",
    });
    result.set(match.riderId, flags);
  }

  // Rejected/resubmit matches are the strongest signal, so show them first.
  const statusRank = (status: string) =>
    status === "suspended" || status === "rejected" || status === "resubmit" ? 0 : 1;
  for (const [riderId, flags] of result) {
    result.set(
      riderId,
      flags.sort((a, b) => statusRank(a.otherRiderStatus) - statusRank(b.otherRiderStatus)),
    );
  }

  return result;
}
