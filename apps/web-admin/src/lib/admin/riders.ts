import {
  availableFloatCentavos,
  isKycEventType,
  riderPresenceState,
  type KycEventType,
  type RiderPresenceState,
  type VehicleTier,
} from "@norte/shared";

import { assertAdmin } from "@/lib/admin/session";
import { createServiceClient } from "@/lib/supabase/server";

export type RiderListRow = {
  id: string;
  name: string;
  phone: string | null;
  vehicleTier: number;
  kycStatus: string;
  online: boolean;
  /** What matching sees: online only with a location under 5 minutes old (ADR-032). */
  presence: RiderPresenceState;
  pabiliEnabled: boolean;
  padeliverEnabled: boolean;
  declaredCentavos: number;
  reservedCentavos: number;
  availableCentavos: number;
  lastLocationAt: string | null;
  /** Reason ops gave for the current rejection / suspension. */
  statusNote: string | null;
  /** Remark history (rider_kyc_events), newest first, capped per rider. */
  events: RiderEventRow[];
};

export type RiderEventRow = {
  id: string;
  event: KycEventType;
  documentKind: string | null;
  note: string | null;
  createdAt: string;
};

/** History rows shown per rider in the table. */
const EVENTS_PER_RIDER = 6;

type ProfileJoin = { display_name: string | null; phone: string | null };

type RiderDbRow = {
  profile_id: string;
  vehicle_tier: number;
  kyc_status: string;
  kyc_status_note: string | null;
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

type EventDbRow = {
  id: string;
  rider_id: string;
  event: string;
  document_kind: string | null;
  note: string | null;
  created_at: string;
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
      kyc_status_note,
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
  const eventsById = new Map<string, RiderEventRow[]>();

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

    // One query for every listed rider's recent history (F1.8 remark log).
    const { data: events, error: eventsError } = await supabase
      .from("rider_kyc_events")
      .select("id, rider_id, event, document_kind, note, created_at")
      .in(
        "rider_id",
        rows.map((row) => row.profile_id),
      )
      .order("created_at", { ascending: false })
      .limit(rows.length * EVENTS_PER_RIDER * 2);

    if (eventsError) {
      throw new Error(eventsError.message);
    }

    for (const row of (events ?? []) as EventDbRow[]) {
      if (!isKycEventType(row.event)) continue;
      const list = eventsById.get(row.rider_id) ?? [];
      if (list.length >= EVENTS_PER_RIDER) continue;
      list.push({
        id: row.id,
        event: row.event,
        documentKind: row.document_kind,
        note: row.note,
        createdAt: row.created_at,
      });
      eventsById.set(row.rider_id, list);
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
      presence: riderPresenceState({
        online: presence?.online ?? false,
        lastLocationAt: presence?.last_location_at ?? null,
      }),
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
      statusNote: row.kyc_status_note,
      events: eventsById.get(row.profile_id) ?? [],
    };
  });
}
