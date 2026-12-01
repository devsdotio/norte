import { availableFloatCentavos, type VehicleTier } from "@norte/shared";

import { assertAdmin } from "@/lib/admin/session";
import { createServiceClient } from "@/lib/supabase/server";

export type RiderListRow = {
  id: string;
  name: string;
  phone: string | null;
  vehicleTier: number;
  kycStatus: string;
  online: boolean;
  pabiliEnabled: boolean;
  padeliverEnabled: boolean;
  declaredCentavos: number;
  reservedCentavos: number;
  availableCentavos: number;
  lastLocationAt: string | null;
};

type ProfileJoin = { display_name: string | null; phone: string | null };

type RiderDbRow = {
  profile_id: string;
  vehicle_tier: number;
  kyc_status: string;
  pabili_enabled: boolean;
  padeliver_enabled: boolean;
  profile: ProfileJoin | ProfileJoin[] | null;
};

type PresenceDbRow = {
  rider_id: string;
  online: boolean;
  declared_cash_centavos: number;
  reserved_float_centavos: number;
  last_location_at: string | null;
};

function normalizeProfileJoin(
  profiles: ProfileJoin | ProfileJoin[] | null,
): ProfileJoin | null {
  if (!profiles) return null;
  if (Array.isArray(profiles)) return profiles[0] ?? null;
  return profiles;
}

function displayName(profile: ProfileJoin | null, fallback: string): string {
  return profile?.display_name?.trim() || profile?.phone?.trim() || fallback;
}

/** Riders with tier, KYC, service toggles, and float — service role, admin-gated. */
export async function fetchRiders(limit = 100): Promise<RiderListRow[]> {
  await assertAdmin();
  const supabase = createServiceClient();

  const { data: riders, error } = await supabase
    .from("rider_profiles")
    .select(
      `
      profile_id,
      vehicle_tier,
      kyc_status,
      pabili_enabled,
      padeliver_enabled,
      profile:profiles!rider_profiles_profile_id_fkey ( display_name, phone )
    `,
    )
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    throw new Error(error.message);
  }

  const rows = (riders ?? []) as RiderDbRow[];
  const presenceById = new Map<string, PresenceDbRow>();

  if (rows.length > 0) {
    const { data: presence, error: presenceError } = await supabase
      .from("rider_presence")
      .select(
        "rider_id, online, declared_cash_centavos, reserved_float_centavos, last_location_at",
      )
      .in(
        "rider_id",
        rows.map((row) => row.profile_id),
      );

    if (presenceError) {
      throw new Error(presenceError.message);
    }

    for (const row of (presence ?? []) as PresenceDbRow[]) {
      presenceById.set(row.rider_id, row);
    }
  }

  return rows.map((row) => {
    const profile = normalizeProfileJoin(row.profile);
    const presence = presenceById.get(row.profile_id) ?? null;
    const declared = Number(presence?.declared_cash_centavos ?? 0);
    const reserved = Number(presence?.reserved_float_centavos ?? 0);

    return {
      id: row.profile_id,
      name: displayName(profile, "Rider"),
      phone: profile?.phone ?? null,
      vehicleTier: Number(row.vehicle_tier),
      kycStatus: row.kyc_status,
      online: presence?.online ?? false,
      pabiliEnabled: row.pabili_enabled,
      padeliverEnabled: row.padeliver_enabled,
      declaredCentavos: declared,
      reservedCentavos: reserved,
      availableCentavos: availableFloatCentavos(
        declared,
        reserved,
        Number(row.vehicle_tier) as VehicleTier,
      ),
      lastLocationAt: presence?.last_location_at ?? null,
    };
  });
}
