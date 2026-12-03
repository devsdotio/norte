import { assertAdmin } from "@/lib/admin/session";
import { createServiceClient } from "@/lib/supabase/server";
import { validateFareRates, type FareRates } from "@norte/shared";

/** A fare zone: a group of barangays with its own delivery rates (F3.3). */
export type FareZoneRow = FareRates & {
  id: string;
  name: string;
  sortOrder: number;
  updatedAt: string;
};

export type FareSetup = {
  serviceZoneSlug: string;
  serviceZoneName: string;
  hasHub: boolean;
  zones: FareZoneRow[];
  /** Barangay name → fare zone id. */
  barangayZone: Record<string, string>;
};

type FareZoneDb = {
  id: string;
  name: string;
  base_fee_centavos: number;
  included_meters: number;
  per_km_centavos: number;
  sort_order: number;
  updated_at: string;
};

/** Fare zones and barangay assignments for every service zone. */
export async function fetchFareSetups(): Promise<FareSetup[]> {
  await assertAdmin();
  const supabase = createServiceClient();

  const [zonesRes, faresRes, barangaysRes] = await Promise.all([
    supabase.from("service_zones").select("id, slug, name, fare_hub").order("slug"),
    supabase
      .from("fare_zones")
      .select("id, service_zone_id, name, base_fee_centavos, included_meters, per_km_centavos, sort_order, updated_at")
      .order("sort_order")
      .order("created_at"),
    supabase.from("fare_zone_barangays").select("service_zone_id, barangay, fare_zone_id"),
  ]);

  for (const res of [zonesRes, faresRes, barangaysRes]) {
    if (res.error) throw new Error(res.error.message);
  }

  const fares = (faresRes.data ?? []) as (FareZoneDb & { service_zone_id: string })[];
  const barangays = (barangaysRes.data ?? []) as { service_zone_id: string; barangay: string; fare_zone_id: string }[];

  return ((zonesRes.data ?? []) as { id: string; slug: string; name: string; fare_hub: unknown }[]).map((z) => ({
    serviceZoneSlug: z.slug,
    serviceZoneName: z.name,
    hasHub: z.fare_hub != null,
    zones: fares
      .filter((f) => f.service_zone_id === z.id)
      .map((f) => ({
        id: f.id,
        name: f.name,
        baseFeeCentavos: Number(f.base_fee_centavos),
        includedMeters: Number(f.included_meters),
        perKmCentavos: Number(f.per_km_centavos),
        sortOrder: Number(f.sort_order),
        updatedAt: f.updated_at,
      })),
    barangayZone: Object.fromEntries(
      barangays.filter((b) => b.service_zone_id === z.id).map((b) => [b.barangay, b.fare_zone_id]),
    ),
  }));
}

const RATE_MESSAGES = {
  base_fee_invalid: "Base fee must be ₱0–₱1,000.",
  included_km_invalid: "Included distance must be 0–50 km.",
  per_km_invalid: "Per-km rate must be ₱0–₱100.",
} as const;

export async function saveFareZone(input: {
  serviceZoneSlug: string;
  fareZoneId: string | null;
  name: string;
  rates: FareRates;
}): Promise<void> {
  const admin = await assertAdmin();
  const name = input.name.trim();
  if (name.length < 2 || name.length > 60) throw new Error("Name must be 2–60 characters.");
  const invalid = validateFareRates(input.rates);
  if (invalid) throw new Error(RATE_MESSAGES[invalid]);

  const { error } = await createServiceClient().rpc("admin_save_fare_zone", {
    p_admin_id: admin.userId,
    p_service_zone_slug: input.serviceZoneSlug,
    p_fare_zone_id: input.fareZoneId,
    p_name: name,
    p_base_fee_centavos: input.rates.baseFeeCentavos,
    p_included_meters: input.rates.includedMeters,
    p_per_km_centavos: input.rates.perKmCentavos,
    p_sort_order: null,
  });
  if (error) throw new Error(error.message);
}

export async function assignBarangays(fareZoneId: string, barangays: string[]): Promise<void> {
  const admin = await assertAdmin();
  const { error } = await createServiceClient().rpc("admin_assign_barangays_to_fare_zone", {
    p_admin_id: admin.userId,
    p_fare_zone_id: fareZoneId,
    p_barangays: barangays,
  });
  if (error) throw new Error(error.message);
}

export async function deleteFareZone(fareZoneId: string): Promise<void> {
  const admin = await assertAdmin();
  const { error } = await createServiceClient().rpc("admin_delete_fare_zone", {
    p_admin_id: admin.userId,
    p_fare_zone_id: fareZoneId,
  });
  if (error) throw new Error(error.message);
}
