import {
  PHASE1_BOGO,
  PricingModel,
  RidePermitKind,
  RideType,
  ridePermitKindLabels,
  ridePermitNeedsExpiry,
  validateRideFareConfig,
  type RideFareConfig,
} from "@norte/shared";

import { FARE_REASON_MAX, FARE_REASON_MIN, fareReasonLength } from "@/lib/admin/fare-review";
import {
  RIDE_DISCOUNT_PERMILLE_MAX,
  RIDE_PERMIT_NOTE_MAX,
  RIDE_PERMIT_REJECT_NOTE_MIN,
  RIDE_TYPES,
} from "@/lib/admin/ride-limits";
import { assertAdmin } from "@/lib/admin/session";
import { createServiceClient } from "@/lib/supabase/server";

/*
 * F4.1 / F4.5 Pasakay part 1 (switched off; nobody books a ride yet): a zone's ride switches, official ride fares,
 * the passenger discount, and the ride-permit review queue. Read with the service role after `assertAdmin()`;
 * written only through the admin RPCs of 20260120090000 and 20260121090000, which check everything again.
 */

/** How long a permit image link works (as `ride-permit-upload` stores them in the private kyc-documents bucket). */
const RIDE_PERMIT_LINK_SECONDS = 15 * 60;
const PERMIT_BUCKET = "kyc-documents";

export type ZoneRideSettings = {
  enabled: boolean;
  /** Motorcycles only: Norte holds the LTFRB authorisation for this zone. */
  platformAuthorized: boolean;
  commissionPermille: number;
};

export type ZoneRide = {
  type: RideType;
  settings: ZoneRideSettings;
  /** The fare in force (newest version), or null when none has been set. */
  currentFare: RideFareConfig | null;
  /** Its id, sent back on the next save so a stale review is refused. */
  fareVersionId: string | null;
  fareCreatedAt: string | null;
  fareNote: string | null;
};

type SettingsRow = {
  ride_type: string;
  enabled: boolean;
  platform_authorized: boolean;
  commission_permille: number;
};

type FareRow = {
  id: string;
  ride_type: string;
  pricing_model: string;
  base_fee_centavos: number | string;
  included_meters: number;
  per_km_centavos: number | string;
  bands: { up_to_meters: number; fee_centavos: number | string }[] | null;
  rounding_step_centavos: number | string;
  max_distance_meters: number;
  per_passenger: boolean;
  special_trip_fee_centavos: number | string | null;
  source_reference: string;
  note: string | null;
  created_at: string;
};

function isRideType(value: string): value is RideType {
  return (RIDE_TYPES as readonly string[]).includes(value);
}

function isPermitKind(value: string): value is RidePermitKind {
  return (Object.values(RidePermitKind) as string[]).includes(value);
}

function toFare(row: FareRow): RideFareConfig {
  return {
    pricingModel: row.pricing_model as PricingModel,
    baseFeeCentavos: Number(row.base_fee_centavos),
    includedMeters: Number(row.included_meters),
    perKmCentavos: Number(row.per_km_centavos),
    bands: (row.bands ?? []).map((b) => ({ upToMeters: Number(b.up_to_meters), feeCentavos: Number(b.fee_centavos) })),
    roundingStepCentavos: Number(row.rounding_step_centavos),
    maxDistanceMeters: Number(row.max_distance_meters),
    perPassenger: row.per_passenger,
    specialTripFeeCentavos: row.special_trip_fee_centavos == null ? null : Number(row.special_trip_fee_centavos),
    sourceReference: row.source_reference,
  };
}

/** One row per ride type: its switch, authorisation, commission and the fare in force. */
export async function fetchZoneRides(zoneId: string): Promise<ZoneRide[]> {
  await assertAdmin();
  const supabase = createServiceClient();

  const [settings, ...fares] = await Promise.all([
    supabase
      .from("zone_ride_settings")
      .select("ride_type, enabled, platform_authorized, commission_permille")
      .eq("zone_id", zoneId),
    // The newest version of each type is the one in force (append-only table).
    ...RIDE_TYPES.map((type) =>
      supabase
        .from("zone_ride_fare_config")
        .select("*")
        .eq("zone_id", zoneId)
        .eq("ride_type", type)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(1),
    ),
  ]);

  const failed = [settings, ...fares].find((part) => part.error);
  if (failed?.error) throw new Error(failed.error.message);

  const settingsByType = new Map<string, SettingsRow>();
  for (const row of (settings.data ?? []) as SettingsRow[]) settingsByType.set(row.ride_type, row);

  return RIDE_TYPES.map((type, i) => {
    const s = settingsByType.get(type);
    const fareRow = ((fares[i]?.data ?? []) as FareRow[]).find((row) => isRideType(row.ride_type) && row.ride_type === type);
    return {
      type,
      // A zone without a row yet reads as the table's defaults: off, not authorised, default commission.
      settings: {
        enabled: s?.enabled ?? false,
        platformAuthorized: s?.platform_authorized ?? false,
        commissionPermille: s ? Number(s.commission_permille) : PHASE1_BOGO.rideCommissionPermilleDefault,
      },
      currentFare: fareRow ? toFare(fareRow) : null,
      fareVersionId: fareRow?.id ?? null,
      fareCreatedAt: fareRow?.created_at ?? null,
      fareNote: fareRow?.note ?? null,
    };
  });
}

export type ZoneRideSettingsInput = {
  zoneId: string;
  type: RideType;
  enabled: boolean;
  platformAuthorized: boolean;
  commissionPermille: number;
  confirmZoneName: string;
};

/** The switch, authorisation and commission (`admin_set_zone_ride_settings`, which refuses a switch-on without a fare). */
export async function setZoneRideSettings(input: ZoneRideSettingsInput): Promise<void> {
  const admin = await assertAdmin();
  const max = PHASE1_BOGO.rideCommissionPermilleMax;
  if (!Number.isInteger(input.commissionPermille) || input.commissionPermille < 0 || input.commissionPermille > max) {
    throw new Error(`Set a commission from 0% to ${max / 10}%.`);
  }
  if (input.type === RideType.Motorcycle && input.enabled && !input.platformAuthorized) {
    throw new Error("Motorcycle rides need platform authorisation for this zone before they can be switched on.");
  }

  const { error } = await createServiceClient().rpc("admin_set_zone_ride_settings", {
    p_admin_id: admin.userId,
    p_zone_id: input.zoneId,
    p_ride_type: input.type,
    p_enabled: input.enabled,
    p_platform_authorized: input.platformAuthorized,
    p_commission_permille: input.commissionPermille,
    p_confirm_zone_name: input.confirmZoneName.trim(),
  });
  if (error) throw new Error(error.message);
}

export type ZoneRideFareInput = {
  zoneId: string;
  type: RideType;
  config: RideFareConfig;
  /** Why the fare changed; kept with the version. */
  note: string;
  /** The version on screen when the edit began; null for the zone's first fare of this type. */
  expectedVersionId: string | null;
  confirmZoneName: string;
};

/** Appends a fare version (`admin_set_zone_ride_fare`; refuses a stale version, a wrong zone name or no change). */
export async function setZoneRideFare(input: ZoneRideFareInput): Promise<void> {
  const admin = await assertAdmin();

  const reason = input.note.trim();
  if (fareReasonLength(reason) < FARE_REASON_MIN) {
    throw new Error("Write why you're changing the fare (at least 10 characters).");
  }
  if (fareReasonLength(reason) > FARE_REASON_MAX) {
    throw new Error("Keep the reason under 500 characters.");
  }
  const problem = validateRideFareConfig(input.type, input.config)[0];
  if (problem) throw new Error(problem);

  const c = input.config;
  const { error } = await createServiceClient().rpc("admin_set_zone_ride_fare", {
    p_admin_id: admin.userId,
    p_zone_id: input.zoneId,
    p_ride_type: input.type,
    p_note: reason,
    p_expected_version_id: input.expectedVersionId,
    p_confirm_zone_name: input.confirmZoneName.trim(),
    p_config: {
      pricing_model: c.pricingModel,
      base_fee_centavos: c.baseFeeCentavos,
      included_meters: c.includedMeters,
      per_km_centavos: c.perKmCentavos,
      bands:
        c.pricingModel === PricingModel.Bands
          ? c.bands.map((b) => ({ up_to_meters: b.upToMeters, fee_centavos: b.feeCentavos }))
          : [],
      rounding_step_centavos: c.roundingStepCentavos,
      max_distance_meters: c.maxDistanceMeters,
      per_passenger: c.perPassenger,
      special_trip_fee_centavos: c.specialTripFeeCentavos,
      source_reference: c.sourceReference.trim(),
    },
  });
  if (error) throw new Error(error.message);
}

/** The senior / PWD / student discount in permille, or null when it can't be read. */
export async function fetchRideDiscount(): Promise<number | null> {
  await assertAdmin();
  const { data, error } = await createServiceClient()
    .from("payment_settings")
    .select("ride_discount_permille")
    .eq("id", true)
    .maybeSingle();
  if (error || !data) return null;
  const value = (data as { ride_discount_permille: number | string | null }).ride_discount_permille;
  return value == null ? null : Number(value);
}

/** One discount for every zone (`admin_set_ride_discount`). */
export async function setRideDiscount(permille: number): Promise<void> {
  const admin = await assertAdmin();
  if (!Number.isInteger(permille) || permille < 0 || permille > RIDE_DISCOUNT_PERMILLE_MAX) {
    throw new Error("Set a discount from 0% to 100%.");
  }
  const { error } = await createServiceClient().rpc("admin_set_ride_discount", {
    p_admin_id: admin.userId,
    p_permille: permille,
  });
  if (error) throw new Error(error.message);
}

export type RidePermitStatus = "pending" | "approved" | "rejected";

export type RidePermitRow = {
  id: string;
  type: RideType;
  kind: RidePermitKind;
  label: string;
  /** Only these kinds carry an expiry date (`ridePermitNeedsExpiry`). */
  needsExpiry: boolean;
  /** YYYY-MM-DD, valid through this day in Manila. */
  expiresOn: string | null;
  status: RidePermitStatus;
  reviewNote: string | null;
  uploadedAt: string;
  /** A 15-minute signed link, or null when it couldn't be signed. */
  imageUrl: string | null;
};

export type RideApplication = {
  type: RideType;
  isUnitOwner: boolean;
  franchiseZoneName: string | null;
  passengerLimit: number;
};

export type RidePermitQueueRider = {
  riderId: string;
  riderName: string;
  riderPhone: string | null;
  applications: RideApplication[];
  /** Oldest upload first. */
  permits: RidePermitRow[];
};

type PermitDbRow = {
  id: string;
  rider_id: string;
  ride_type: string;
  kind: string;
  storage_path: string;
  mime_type: string;
  expires_on: string | null;
  status: string;
  review_note: string | null;
  uploaded_at: string;
  rider: { display_name: string | null; phone: string | null } | { display_name: string | null; phone: string | null }[] | null;
};

type ProfileDbRow = {
  rider_id: string;
  ride_type: string;
  is_unit_owner: boolean;
  passenger_limit: number;
  zone: { name: string } | { name: string }[] | null;
};

/** A PostgREST join comes back as an object or a one-item list. */
function one<T>(value: T | T[] | null): T | null {
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

/** Permits with the given status, grouped by rider (who waited longest first), each image signed for 15 minutes. */
export async function fetchRidePermitQueue({ status }: { status: RidePermitStatus }): Promise<RidePermitQueueRider[]> {
  await assertAdmin();
  const supabase = createServiceClient();

  const { data, error } = await supabase
    .from("rider_ride_permits")
    .select(
      "id, rider_id, ride_type, kind, storage_path, mime_type, expires_on, status, review_note, uploaded_at, rider:profiles!rider_ride_permits_rider_id_fkey ( display_name, phone )",
    )
    .eq("status", status)
    .order("uploaded_at", { ascending: true })
    .limit(200);
  if (error) throw new Error(error.message);

  const rows = ((data ?? []) as PermitDbRow[]).filter((row) => isRideType(row.ride_type) && isPermitKind(row.kind));
  if (rows.length === 0) return [];

  const riderIds = [...new Set(rows.map((row) => row.rider_id))];
  const [signed, profiles] = await Promise.all([
    supabase.storage.from(PERMIT_BUCKET).createSignedUrls(
      rows.map((row) => row.storage_path),
      RIDE_PERMIT_LINK_SECONDS,
    ),
    supabase
      .from("rider_ride_profiles")
      .select("rider_id, ride_type, is_unit_owner, passenger_limit, zone:service_zones!rider_ride_profiles_franchise_zone_id_fkey ( name )")
      .in("rider_id", riderIds),
  ]);
  if (profiles.error) throw new Error(profiles.error.message);
  // A failed signing must not show permits with no image that can still be approved.
  if (signed.error) throw new Error(signed.error.message);
  const urlByPath = new Map((signed.data ?? []).map((s) => [s.path, s.signedUrl]));

  const applications = new Map<string, RideApplication[]>();
  for (const row of (profiles.data ?? []) as ProfileDbRow[]) {
    if (!isRideType(row.ride_type)) continue;
    const list = applications.get(row.rider_id) ?? [];
    list.push({
      type: row.ride_type,
      isUnitOwner: row.is_unit_owner,
      franchiseZoneName: one(row.zone)?.name ?? null,
      passengerLimit: Number(row.passenger_limit),
    });
    applications.set(row.rider_id, list);
  }

  const byRider = new Map<string, RidePermitQueueRider>();
  for (const row of rows) {
    const kind = row.kind as RidePermitKind;
    const rider = one(row.rider);
    const entry =
      byRider.get(row.rider_id) ??
      ({
        riderId: row.rider_id,
        riderName: rider?.display_name?.trim() || "Rider",
        riderPhone: rider?.phone ?? null,
        applications: applications.get(row.rider_id) ?? [],
        permits: [],
      } satisfies RidePermitQueueRider);
    entry.permits.push({
      id: row.id,
      type: row.ride_type as RideType,
      kind,
      label: ridePermitKindLabels[kind],
      needsExpiry: ridePermitNeedsExpiry(kind),
      expiresOn: row.expires_on,
      status: row.status as RidePermitStatus,
      reviewNote: row.review_note,
      uploadedAt: row.uploaded_at,
      imageUrl: urlByPath.get(row.storage_path) || null,
    });
    byRider.set(row.rider_id, entry);
  }
  return [...byRider.values()];
}

/** Count of permits waiting for review, for the sidebar badge. */
export async function countPendingRidePermits(): Promise<number> {
  await assertAdmin();
  const { count, error } = await createServiceClient()
    .from("rider_ride_permits")
    .select("id", { count: "exact", head: true })
    .eq("status", "pending");
  if (error) return 0;
  return count ?? 0;
}

export type ReviewRidePermitInput = {
  permitId: string;
  approve: boolean;
  /** YYYY-MM-DD; on approve, corrects the date the rider typed. null keeps it. */
  expiresOn: string | null;
  note: string;
  /** The permit's uploaded_at as the queue read it (kept as the database string, microseconds and all). */
  expectedUploadedAt: string;
};

const PERMIT_CHANGED = "This permit changed since you opened it. Reload and check it again.";

/** Approve (optionally correcting the expiry) or reject with a reason (`admin_review_ride_permit`). */
export async function reviewRidePermit(input: ReviewRidePermitInput): Promise<void> {
  const admin = await assertAdmin();
  const note = input.note.trim();
  if (!input.approve && note.length < RIDE_PERMIT_REJECT_NOTE_MIN) {
    throw new Error("Give the rider a reason of at least 10 characters.");
  }
  if (note.length > RIDE_PERMIT_NOTE_MAX) {
    throw new Error("Keep the reason under 500 characters.");
  }
  const expiresOn = input.approve && input.expiresOn ? input.expiresOn.trim() : null;
  if (expiresOn && !/^\d{4}-\d{2}-\d{2}$/.test(expiresOn)) {
    throw new Error("Enter the expiry date as a full date.");
  }
  const expectedUploadedAt = input.expectedUploadedAt?.trim();
  if (!expectedUploadedAt) throw new Error(PERMIT_CHANGED);

  const { error } = await createServiceClient().rpc("admin_review_ride_permit", {
    p_admin_id: admin.userId,
    p_permit_id: input.permitId,
    p_approve: input.approve,
    p_expires_on: expiresOn,
    p_note: note || null,
    // Only the upload the admin looked at: a re-upload or a changed application since is refused.
    p_expected_uploaded_at: expectedUploadedAt,
  });
  if (error) throw new Error(error.message);
}
