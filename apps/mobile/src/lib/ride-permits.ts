/**
 * F4.1 Pasakay: a rider applies for tricycle or motorcycle rides and uploads the permits each needs.
 * Writes go through `rider_apply_ride_type` and the `ride-permit-upload` Edge Function; reads are the rider's own
 * rows (RLS on rider_ride_profiles and rider_ride_permits). Nothing is bookable in Part 1.
 */
import {
  KycDocumentKind,
  RideType,
  rideApplicationNeedsReview,
  rideEligibility,
  requiredRidePermitKinds,
  ridePermitKindHints,
  ridePermitKindLabels,
  type RidePermitKind,
} from "@norte/shared";

import { friendlyError } from "./friendly-errors";
import { captureKycPhoto, readFileAsArrayBuffer, resolveKycMime } from "./kyc-upload";
import { buildMultipartBody } from "./multipart";
import { supabase, supabaseAnonKey, supabaseConfigured, supabaseUrl } from "./supabase";
import * as proto from "@/prototype/backend";
import { PROTOTYPE_MODE } from "@/prototype/mode";

export type RideProfile = {
  rideType: RideType;
  isUnitOwner: boolean;
  /** The town that franchised the tricycle; null for a motorcycle. */
  franchiseZoneId: string | null;
  passengerLimit: number;
  appliedAt: string;
  updatedAt: string;
};

export type RidePermitRow = {
  id: string;
  rideType: RideType;
  kind: RidePermitKind;
  status: "pending" | "approved" | "rejected";
  /** YYYY-MM-DD, valid through that day in Asia/Manila. */
  expiresOn: string | null;
  reviewNote: string | null;
  uploadedAt: string;
};

export type RidePermitState = "missing" | "pending" | "approved" | "expired" | "rejected";

export type RidePermitChecklistRow = {
  kind: RidePermitKind;
  label: string;
  hint: string;
  state: RidePermitState;
  expiresOn: string | null;
  reviewNote: string | null;
};

export type FranchiseZone = { id: string; name: string };

export type ApplyRideTypeInput = {
  rideType: RideType;
  isUnitOwner: boolean;
  franchiseZoneId: string | null;
  passengerLimit: number;
};

export type UploadRidePermitInput = {
  rideType: RideType;
  kind: RidePermitKind;
  expiresOn: string | null;
  uri: string;
};

type ProfileDbRow = {
  ride_type: string;
  is_unit_owner: boolean;
  franchise_zone_id: string | null;
  passenger_limit: number;
  applied_at: string;
  updated_at: string;
};

type PermitDbRow = {
  id: string;
  ride_type: string;
  kind: string;
  status: string;
  expires_on: string | null;
  review_note: string | null;
  uploaded_at: string;
};

const PROFILE_COLUMNS = "ride_type, is_unit_owner, franchise_zone_id, passenger_limit, applied_at, updated_at";
const PERMIT_COLUMNS = "id, ride_type, kind, status, expires_on, review_note, uploaded_at";

function mapProfile(row: ProfileDbRow): RideProfile {
  return {
    rideType: row.ride_type as RideType,
    isUnitOwner: row.is_unit_owner,
    franchiseZoneId: row.franchise_zone_id ?? null,
    passengerLimit: Number(row.passenger_limit),
    appliedAt: row.applied_at,
    updatedAt: row.updated_at,
  };
}

function mapPermit(row: PermitDbRow): RidePermitRow {
  return {
    id: row.id,
    rideType: row.ride_type as RideType,
    kind: row.kind as RidePermitKind,
    status: row.status as RidePermitRow["status"],
    expiresOn: row.expires_on ?? null,
    reviewNote: row.review_note ?? null,
    uploadedAt: row.uploaded_at,
  };
}

/** One row per permit the profile needs, in the shared order; the state follows `rideEligibility`. */
export function ridePermitChecklist(
  profile: RideProfile,
  permits: readonly RidePermitRow[],
  today: string,
): RidePermitChecklistRow[] {
  const own = permits.filter((p) => p.rideType === profile.rideType);
  // Only the permit lists are read: they depend on the permits and today alone.
  const check = rideEligibility({
    type: profile.rideType,
    kycApproved: true,
    riderActive: true,
    isUnitOwner: profile.isUnitOwner,
    franchiseZoneId: profile.franchiseZoneId,
    zoneId: profile.franchiseZoneId ?? "",
    permits: own.map((p) => ({ kind: p.kind, status: p.status, expiresOn: p.expiresOn })),
    todayManila: today,
  });

  return requiredRidePermitKinds(profile.rideType, profile.isUnitOwner).map((kind) => {
    const permit = own.find((p) => p.kind === kind) ?? null;
    let state: RidePermitState = "approved";
    if (!permit) state = "missing";
    else if (permit.status === "rejected") state = "rejected";
    else if (check.pending.includes(kind)) state = "pending";
    else if (check.expired.includes(kind)) state = "expired";
    return {
      kind,
      label: ridePermitKindLabels[kind],
      hint: ridePermitKindHints[kind],
      state,
      expiresOn: permit?.expiresOn ?? null,
      reviewNote: permit?.reviewNote ?? null,
    };
  });
}

export type RideTypeStatus = {
  state: "not_applied" | "papers_needed" | "pending" | "approved";
  /** When approved: the first permit to expire. */
  expiresOn: string | null;
};

/** The one line on a ride type's card. */
export function rideTypeStatus(profile: RideProfile | null, rows: readonly RidePermitChecklistRow[]): RideTypeStatus {
  if (!profile) return { state: "not_applied", expiresOn: null };
  if (rows.some((r) => r.state === "missing" || r.state === "rejected" || r.state === "expired")) {
    return { state: "papers_needed", expiresOn: null };
  }
  if (rows.some((r) => r.state === "pending")) return { state: "pending", expiresOn: null };
  const dates = rows.map((r) => r.expiresOn).filter((d): d is string => d != null).sort();
  return { state: "approved", expiresOn: dates[0] ?? null };
}

/**
 * Changing the franchise town, the passenger limit or a tricycle's ownership sends this type's permits back to
 * review (`rideApplicationNeedsReview`, mirrored in rider_apply_ride_type). A motorcycle ownership change doesn't.
 */
export function applicationChanges(profile: RideProfile | null, input: ApplyRideTypeInput): boolean {
  if (!profile) return false;
  return rideApplicationNeedsReview(profile.rideType, profile, normalise(input));
}

/** A motorcycle has no franchise town and always carries one passenger (rider_apply_ride_type). */
function normalise(input: ApplyRideTypeInput): ApplyRideTypeInput {
  return input.rideType === RideType.Motorcycle ? { ...input, franchiseZoneId: null, passengerLimit: 1 } : input;
}

export async function applyRideType(input: ApplyRideTypeInput): Promise<{ profile?: RideProfile; error?: string }> {
  const next = normalise(input);
  if (PROTOTYPE_MODE) return proto.applyRideType(next);
  const { data, error } = await supabase.rpc("rider_apply_ride_type", {
    p_ride_type: next.rideType,
    p_is_unit_owner: next.isUnitOwner,
    p_franchise_zone_id: next.franchiseZoneId,
    p_passenger_limit: next.passengerLimit,
  });
  if (error || !data) return { error: friendlyError(error?.message) };
  return { profile: mapProfile(data as ProfileDbRow) };
}

export async function fetchMyRidePermits(): Promise<{ profiles: RideProfile[]; permits: RidePermitRow[] }> {
  if (PROTOTYPE_MODE) return proto.fetchMyRidePermits();
  // RLS returns only the rider's own rows.
  const [profiles, permits] = await Promise.all([
    supabase.from("rider_ride_profiles").select(PROFILE_COLUMNS),
    supabase.from("rider_ride_permits").select(PERMIT_COLUMNS),
  ]);
  const error = profiles.error ?? permits.error;
  if (error) throw new Error(friendlyError(error.message, "We couldn't load your ride papers. Pull down to refresh."));
  return {
    profiles: ((profiles.data ?? []) as ProfileDbRow[]).map(mapProfile),
    permits: ((permits.data ?? []) as PermitDbRow[]).map(mapPermit),
  };
}

/** The towns a tricycle can be franchised in: the enabled zones. */
export async function fetchFranchiseZones(): Promise<FranchiseZone[]> {
  if (PROTOTYPE_MODE) return proto.fetchFranchiseZones();
  const { data, error } = await supabase.from("service_zones").select("id, name").eq("enabled", true).order("name");
  if (error) throw new Error(friendlyError(error.message, "We couldn't load the towns. Pull down to refresh."));
  return ((data ?? []) as { id: string; name: string }[]).map((z) => ({ id: z.id, name: z.name }));
}

/** Permits are taken with the in-app camera like KYC papers (rear lens, never the gallery). */
export function captureRidePermitPhoto(): Promise<{ uri: string; mimeType: string } | null> {
  return captureKycPhoto(KycDocumentKind.VehicleOr);
}

/** Sends one captured permit photo to `ride-permit-upload`; it goes back to review as `pending`. */
export async function uploadRidePermit(input: UploadRidePermitInput): Promise<{ error?: string }> {
  if (PROTOTYPE_MODE) return proto.uploadRidePermit(input);
  if (!supabaseConfigured) {
    return { error: "Photo uploads aren't available right now. Please try again later." };
  }

  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) return { error: "You've been signed out. Please sign in again." };

  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await readFileAsArrayBuffer(input.uri));
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : "We couldn't open that photo. Please take it again." };
  }

  const fields: Record<string, string> = { ride_type: input.rideType, kind: input.kind };
  if (input.expiresOn) fields.expires_on = input.expiresOn;
  // Not FormData: Expo's fetch rejects React Native `{ uri }` parts (see multipart.ts).
  const { body, contentType } = buildMultipartBody(fields, {
    field: "file",
    filename: `${input.kind}.jpg`,
    type: resolveKycMime(input.uri, "image/jpeg"),
    bytes,
  });

  let response: Response;
  try {
    response = await fetch(`${supabaseUrl}/functions/v1/ride-permit-upload`, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, apikey: supabaseAnonKey, "Content-Type": contentType },
      body,
    });
  } catch (err: unknown) {
    return { error: friendlyError(err instanceof Error ? err.message : String(err)) };
  }

  const payload = (await response.json().catch(() => null)) as { error?: string } | null;
  if (!response.ok) return { error: friendlyError(payload?.error, `Upload failed (${response.status}). Try again.`) };
  return {};
}
