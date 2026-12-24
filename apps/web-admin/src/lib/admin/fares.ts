import {
  DistanceBasis,
  PHASE1_BOGO,
  PricingModel,
  validateFareConfig,
  type FareBand,
  type FareConfig,
} from "@norte/shared";

import { FARE_REASON_MAX, FARE_REASON_MIN, fareReasonLength, fareVersionAuthor } from "@/lib/admin/fare-review";
import { assertAdmin } from "@/lib/admin/session";
import { createServiceClient } from "@/lib/supabase/server";

/** One stored version of a zone's fare rules (`zone_fare_config`, ADR-026). */
export type FareVersion = {
  id: string;
  config: FareConfig;
  note: string | null;
  createdAt: string;
  /** History label: display name, "An admin", or "Set by migration" (`fareVersionAuthor`). */
  createdBy: string;
};

export type ZoneFares = {
  zoneId: string;
  current: FareVersion | null;
  /** Newest first, current included; at most 10. */
  history: FareVersion[];
};

type FareRow = {
  id: string;
  zone_id: string;
  pricing_model: string;
  base_fee_centavos: number;
  included_meters: number;
  per_km_centavos: number;
  bands: { up_to_meters: number; fee_centavos: number }[];
  min_fee_centavos: number;
  max_fee_centavos: number | null;
  rounding_step_centavos: number;
  max_distance_meters: number;
  distance_basis: string;
  no_store_fee_centavos: number;
  road_factor_permille: number;
  service_fee_bands?: { over_centavos: number; fee_centavos: number }[] | null;
  note: string | null;
  created_at: string;
  created_by: string | null;
  creator: { display_name: string | null } | { display_name: string | null }[] | null;
};

const HISTORY = 10;

function toVersion(row: FareRow): FareVersion {
  const creator = Array.isArray(row.creator) ? row.creator[0] : row.creator;
  return {
    id: row.id,
    note: row.note,
    createdAt: row.created_at,
    createdBy: fareVersionAuthor(row.created_by, creator?.display_name),
    config: {
      pricingModel: row.pricing_model as PricingModel,
      baseFeeCentavos: Number(row.base_fee_centavos),
      includedMeters: Number(row.included_meters),
      perKmCentavos: Number(row.per_km_centavos),
      bands: (row.bands ?? []).map((b): FareBand => ({
        upToMeters: Number(b.up_to_meters),
        feeCentavos: Number(b.fee_centavos),
      })),
      minFeeCentavos: Number(row.min_fee_centavos),
      maxFeeCentavos: row.max_fee_centavos == null ? null : Number(row.max_fee_centavos),
      roundingStepCentavos: Number(row.rounding_step_centavos),
      maxDistanceMeters: Number(row.max_distance_meters),
      distanceBasis: row.distance_basis as DistanceBasis,
      noStoreFeeCentavos: Number(row.no_store_fee_centavos),
      roadFactorPermille: Number(row.road_factor_permille),
      serviceFeeBands: (row.service_fee_bands ?? []).map((b) => ({
        overCentavos: Number(b.over_centavos),
        feeCentavos: Number(b.fee_centavos),
      })),
    },
  };
}

/** The pilot zone's current base delivery fee, or null when it can't be read (F7.5). */
export async function fetchDeliveryFromCentavos(): Promise<number | null> {
  await assertAdmin();
  const { data, error } = await createServiceClient()
    .from("service_zones")
    .select("delivery_fee_base_centavos")
    .eq("slug", PHASE1_BOGO.zoneSlug)
    .eq("enabled", true)
    .maybeSingle();

  if (error || data?.delivery_fee_base_centavos == null) return null;
  return Number(data.delivery_fee_base_centavos);
}

/** Current fare and recent versions per zone. */
export async function fetchZoneFares(zoneIds: string[]): Promise<Map<string, ZoneFares>> {
  await assertAdmin();
  const result = new Map<string, ZoneFares>();
  for (const zoneId of zoneIds) result.set(zoneId, { zoneId, current: null, history: [] });
  if (zoneIds.length === 0) return result;

  const { data, error } = await createServiceClient()
    .from("zone_fare_config")
    .select("*, creator:profiles!zone_fare_config_created_by_fkey ( display_name )")
    .in("zone_id", zoneIds)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });

  if (error) {
    throw new Error(error.message);
  }

  for (const row of (data ?? []) as FareRow[]) {
    const entry = result.get(row.zone_id);
    if (!entry || entry.history.length >= HISTORY) continue;
    const version = toVersion(row);
    if (!entry.current) entry.current = version;
    entry.history.push(version);
  }
  return result;
}

/**
 * Appends a new fare version through `admin_set_zone_fare`, which validates it again and refuses a
 * missing reason, a wrong zone name, a stale `expectedVersionId` or no change (F7.5).
 */
export async function setZoneFare(
  zoneId: string,
  config: FareConfig,
  note: string,
  expectedVersionId: string,
  confirmZoneName: string,
): Promise<void> {
  const admin = await assertAdmin();

  const reason = note.trim();
  if (fareReasonLength(reason) < FARE_REASON_MIN) {
    throw new Error("Write why you're changing the fare (at least 10 characters).");
  }
  if (fareReasonLength(reason) > FARE_REASON_MAX) {
    throw new Error("Keep the reason under 500 characters.");
  }

  const errors = validateFareConfig(config);
  const first = Object.values(errors)[0];
  if (first) {
    throw new Error(first);
  }

  const { error } = await createServiceClient().rpc("admin_set_zone_fare", {
    p_admin_id: admin.userId,
    p_zone_id: zoneId,
    p_note: reason,
    p_expected_version_id: expectedVersionId,
    p_confirm_zone_name: confirmZoneName,
    p_config: {
      pricing_model: config.pricingModel,
      base_fee_centavos: config.baseFeeCentavos,
      included_meters: config.includedMeters,
      per_km_centavos: config.perKmCentavos,
      bands:
        config.pricingModel === PricingModel.Bands
          ? config.bands.map((b) => ({ up_to_meters: b.upToMeters, fee_centavos: b.feeCentavos }))
          : [],
      min_fee_centavos: config.minFeeCentavos,
      max_fee_centavos: config.maxFeeCentavos,
      rounding_step_centavos: config.roundingStepCentavos,
      max_distance_meters: config.maxDistanceMeters,
      distance_basis: config.distanceBasis,
      no_store_fee_centavos: config.noStoreFeeCentavos,
      road_factor_permille: config.roadFactorPermille,
      service_fee_bands: config.serviceFeeBands.map((b) => ({
        over_centavos: b.overCentavos,
        fee_centavos: b.feeCentavos,
      })),
    },
  });

  if (error) {
    throw new Error(error.message);
  }
}
