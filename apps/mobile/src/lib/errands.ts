import {
  PHASE1_BOGO,
  customerCancelPath,
  parseEwkbPoint,
  type DistanceBasis,
  type ErrandStatus,
  type LatLng,
  type RequestKind,
  type RiderReleaseReason,
  type CustomerTrackRecord,
  type SettlementMode,
} from "@norte/shared";

import { supabase } from "./supabase";
import { friendlyError } from "./friendly-errors";
import * as proto from "@/prototype/backend";
import { PROTOTYPE_MODE } from "@/prototype/mode";

export type ErrandRow = {
  id: string;
  kind: RequestKind;
  status: ErrandStatus;
  settlementMode: SettlementMode;
  estimatedGoodsCentavos: number;
  deliveryFeeCentavos: number;
  /** Pabili service fee (ADR-029), collected at the door, 100% to the rider. */
  serviceFeeCentavos: number;
  description: string | null;
  dropoffLandmark: string;
  pickupHint: string | null;
  confirmExpiresAt: string | null;
  /** Set when the fee came from a quote (F3.3); null on errands made before it. */
  fareBasis: DistanceBasis | null;
  /** Store/pickup → drop-off, as priced; null without a store pin. */
  distanceMeters: number | null;
  pickupPoint: LatLng | null;
  dropoffPoint: LatLng | null;
  /** F1.2 — the new-customer goods cap this errand was made under; null = no cap. */
  goodsCapCentavos: number | null;
  /** The rider picked for it (F9.5 suki); null before one is picked. Optional so older mocks still type-check. */
  riderId?: string | null;
};

export type ErrandDbRow = {
  id: string;
  kind: string;
  status: string;
  settlement_mode: string;
  estimated_goods_centavos: number;
  delivery_fee_centavos: number;
  service_fee_centavos?: number | null;
  description: string | null;
  dropoff_landmark: string;
  pickup_hint?: string | null;
  confirm_expires_at: string | null;
  fare_basis?: string | null;
  distance_meters?: number | null;
  pickup_location?: unknown;
  dropoff_location?: unknown;
  goods_cap_centavos?: number | string | null;
  rider_id?: string | null;
};

/** Columns every errand read selects (needs the F3.3 migration on the project). */
export const ERRAND_COLUMNS =
  "id, kind, status, settlement_mode, estimated_goods_centavos, delivery_fee_centavos, service_fee_centavos, description, dropoff_landmark, pickup_hint, confirm_expires_at, fare_basis, distance_meters, pickup_location, dropoff_location, goods_cap_centavos, rider_id";

export function mapErrand(row: ErrandDbRow): ErrandRow {
  return {
    id: row.id,
    kind: row.kind as RequestKind,
    status: row.status as ErrandStatus,
    settlementMode: row.settlement_mode as SettlementMode,
    estimatedGoodsCentavos: row.estimated_goods_centavos,
    deliveryFeeCentavos: row.delivery_fee_centavos,
    serviceFeeCentavos: Number(row.service_fee_centavos ?? 0),
    description: row.description,
    dropoffLandmark: row.dropoff_landmark,
    pickupHint: row.pickup_hint ?? null,
    confirmExpiresAt: row.confirm_expires_at,
    fareBasis: (row.fare_basis as DistanceBasis | null | undefined) ?? null,
    distanceMeters: row.distance_meters ?? null,
    pickupPoint: parseEwkbPoint(row.pickup_location),
    dropoffPoint: parseEwkbPoint(row.dropoff_location),
    riderId: row.rider_id ?? null,
    goodsCapCentavos: row.goods_cap_centavos == null ? null : Number(row.goods_cap_centavos),
  };
}

export type PabiliCategory = "food" | "grocery" | "pharmacy" | "other";

export type NearbyRider = {
  riderId: string;
  vehicleTier: number;
  distanceMeters: number;
  availableFloatCentavos: number;
  /** Rider-basis errands only: this rider's quoted fee and the quote to pick with. */
  feeCentavos?: number;
  feeQuoteId?: string;
  /** F9.5 — set when this rider is the customer's suki: the name the customer sees ("Kuya Juan" or "Juan D."). */
  sukiName?: string;
  /** F7.3 — average from customers, only once the rider has enough ratings (ADR-040). */
  ratingAverage?: number;
  ratingCount?: number;
};

type NearbyRiderDbRow = {
  rider_id: string;
  vehicle_tier: number;
  distance_meters: number;
  available_float_centavos: number;
};

/** F5.2 / F2.2 — eligible riders near the customer, filtered server-side. */
export async function matchNearbyRiders(input: {
  lng: number;
  lat: number;
  kind: RequestKind;
  settlementMode: SettlementMode;
  estimatedGoodsCentavos: number;
  /** The errand's locked fee: riders whose credit can't cover its commission are left out (ADR-028). */
  deliveryFeeCentavos?: number | null;
}): Promise<{ riders?: NearbyRider[]; error?: string }> {
  if (PROTOTYPE_MODE) return proto.matchNearbyRiders(input);
  const { data, error } = await supabase.rpc("match_riders_nearby", {
    p_zone_slug: PHASE1_BOGO.zoneSlug,
    p_lng: input.lng,
    p_lat: input.lat,
    p_kind: input.kind,
    p_settlement_mode: input.settlementMode,
    p_estimated_goods_centavos: input.estimatedGoodsCentavos,
    p_delivery_fee_centavos: input.deliveryFeeCentavos ?? null,
  });

  if (error) {
    return { error: friendlyError(error.message) };
  }

  const rows = (data ?? []) as NearbyRiderDbRow[];
  return {
    riders: rows.map((row) => ({
      riderId: row.rider_id,
      vehicleTier: row.vehicle_tier,
      distanceMeters: row.distance_meters,
      availableFloatCentavos: row.available_float_centavos,
    })),
  };
}

/** F2.2 — customer picks a rider; server sets the 5-minute confirm window. */
export async function selectRider(
  errandId: string,
  riderId: string,
): Promise<{ errand?: ErrandRow; error?: string }> {
  if (PROTOTYPE_MODE) return proto.selectRider(errandId, riderId);
  const { data, error } = await supabase.rpc("customer_select_rider", {
    p_errand_id: errandId,
    p_rider_id: riderId,
  });

  if (error) {
    return { error: friendlyError(error.message) };
  }
  if (!data) {
    return { error: "We couldn't assign that rider. Please try again." };
  }
  return { errand: mapErrand(data as ErrandDbRow) };
}

/**
 * F2.1 / F3.3 — customer creates a Pabili request from a delivery quote; the
 * server copies the quote's fee, pins and distance. Rider selection is F2.2.
 */
export async function createPabiliErrand(input: {
  quoteId: string;
  description: string;
  category: PabiliCategory;
  estimatedGoodsCentavos: number;
  dropoffLandmark: string;
  pickupHint?: string;
  settlementMode: SettlementMode;
}): Promise<{ errand?: ErrandRow; error?: string }> {
  if (PROTOTYPE_MODE) return proto.createPabiliErrand(input);
  const { data, error } = await supabase.rpc("create_errand_v2", {
    p_quote_id: input.quoteId,
    p_settlement_mode: input.settlementMode,
    p_estimated_goods_centavos: input.estimatedGoodsCentavos,
    p_dropoff_landmark: input.dropoffLandmark,
    p_description: input.description,
    p_category: input.category,
    p_pickup_hint: input.pickupHint ?? null,
    p_cargo_size: null,
    p_requires_advance_payment: false,
  });

  if (error) {
    return { error: friendlyError(error.message) };
  }
  if (!data) {
    return { error: "Your request didn't go through. Please try again." };
  }
  return { errand: mapErrand(data as ErrandDbRow) };
}

/**
 * F3.1 — Padeliver: the rider picks up something already paid for (or not a
 * purchase at all) and delivers it. Always `customer_paid_seller`, no goods,
 * no service fee; the customer pays the delivery fee at the door.
 */
export async function createPadeliverErrand(input: {
  quoteId: string;
  description: string;
  dropoffLandmark: string;
  pickupHint?: string;
}): Promise<{ errand?: ErrandRow; error?: string }> {
  if (PROTOTYPE_MODE) return proto.createPadeliverErrand(input);
  const { data, error } = await supabase.rpc("create_errand_v2", {
    p_quote_id: input.quoteId,
    p_settlement_mode: "customer_paid_seller",
    p_estimated_goods_centavos: 0,
    p_dropoff_landmark: input.dropoffLandmark,
    p_description: input.description,
    p_category: null,
    p_pickup_hint: input.pickupHint ?? null,
    p_cargo_size: null,
    p_requires_advance_payment: false,
  });

  if (error) {
    return { error: friendlyError(error.message) };
  }
  if (!data) {
    return { error: "Your request didn't go through. Please try again." };
  }
  return { errand: mapErrand(data as ErrandDbRow) };
}

/** F2.1–F2.5 — reload one errand after the customer or rider acts on it. */
export async function fetchErrand(
  errandId: string,
): Promise<{ errand?: ErrandRow; error?: string }> {
  if (PROTOTYPE_MODE) return proto.fetchErrand(errandId);
  const { data, error } = await supabase
    .from("errands")
    .select(ERRAND_COLUMNS)
    .eq("id", errandId)
    .maybeSingle();

  if (error) {
    return { error: friendlyError(error.message) };
  }
  if (!data) {
    return { error: "We couldn't find that errand." };
  }
  return { errand: mapErrand(data as ErrandDbRow) };
}

/** F2.3 — errands assigned to this rider that still need a confirm/decline. */
export async function fetchIncomingErrands(
  riderId: string,
): Promise<{ errands?: ErrandRow[]; error?: string }> {
  if (PROTOTYPE_MODE) return proto.fetchIncomingErrands();
  const { data, error } = await supabase
    .from("errands")
    .select(ERRAND_COLUMNS)
    .eq("rider_id", riderId)
    .eq("status", "awaiting_confirm")
    .order("created_at", { ascending: true });

  if (error) {
    return { error: friendlyError(error.message) };
  }
  return { errands: ((data ?? []) as ErrandDbRow[]).map(mapErrand) };
}

export type ErrandCustomer = {
  displayName: string;
  record: CustomerTrackRecord;
  /** F9.5 — this customer saved the rider as suki (shown on open errands only). */
  isSuki?: boolean;
};

type ErrandCustomerDbRow = {
  display_name: string | null;
  delivered_count: number | null;
  at_fault_cancel_count: number | null;
};

/**
 * F1.2 — who the rider delivers to: name and track record. Only the errand's
 * own rider gets a row (`rider_errand_customer`); null otherwise or on error.
 * Wrong-pin reports stay ops-only (ADR-031), so they count as 0 here.
 */
export async function fetchErrandCustomer(errandId: string): Promise<ErrandCustomer | null> {
  if (PROTOTYPE_MODE) return proto.fetchErrandCustomer(errandId);
  const [{ data, error }, suki] = await Promise.all([
    supabase.rpc("rider_errand_customer", { p_errand_id: errandId }),
    supabase.rpc("rider_errand_is_suki", { p_errand_id: errandId }),
  ]);
  if (error) return null;
  const row = ((data ?? []) as ErrandCustomerDbRow[])[0];
  if (!row) return null;
  return {
    displayName: row.display_name?.trim() || "Customer",
    record: {
      deliveredCount: Number(row.delivered_count ?? 0),
      atFaultCancelCount: Number(row.at_fault_cancel_count ?? 0),
      wrongPinReports: 0,
    },
    // Unknown (older project, or an error) reads as not suki.
    isSuki: !suki.error && suki.data === true,
  };
}

/** F2.3 — accept within the confirm window; server reserves float. */
export async function acceptErrand(
  errandId: string,
): Promise<{ errand?: ErrandRow; error?: string }> {
  if (PROTOTYPE_MODE) return proto.acceptErrand(errandId);
  const { data, error } = await supabase.rpc("rider_accept_errand", {
    p_errand_id: errandId,
  });

  if (error) {
    return { error: friendlyError(error.message) };
  }
  if (!data) {
    return { error: "We couldn't accept this errand. Please try again." };
  }
  return { errand: mapErrand(data as ErrandDbRow) };
}

/** Errands this rider is already carrying (confirmed → in_transit). */
export async function fetchActiveErrands(
  riderId: string,
): Promise<{ errands?: ErrandRow[]; error?: string }> {
  if (PROTOTYPE_MODE) return proto.fetchActiveErrands();
  const { data, error } = await supabase
    .from("errands")
    .select(ERRAND_COLUMNS)
    .eq("rider_id", riderId)
    .in("status", ["confirmed", "purchasing", "picking_up", "in_transit"])
    .order("created_at", { ascending: true });

  if (error) {
    return { error: friendlyError(error.message) };
  }
  return { errands: ((data ?? []) as ErrandDbRow[]).map(mapErrand) };
}

/** F2.6 — rider records the cash collected at the door; this delivers the errand. */
export async function settleErrand(input: {
  errandId: string;
  cashCollectedCentavos: number;
  tipCentavos: number;
}): Promise<{ errand?: ErrandRow; error?: string }> {
  if (PROTOTYPE_MODE) return proto.settleErrand(input);
  const { data, error } = await supabase.rpc("rider_settle_errand", {
    p_errand_id: input.errandId,
    p_cash_collected_centavos: input.cashCollectedCentavos,
    p_tip_centavos: input.tipCentavos,
  });

  if (error) {
    return { error: friendlyError(error.message) };
  }
  if (!data) {
    return { error: "We couldn't record the payment. Please try again." };
  }
  return { errand: mapErrand(data as ErrandDbRow) };
}

/** F2.5 — rider advances the errand up to in_transit (delivery goes through settlement). */
export async function advanceErrand(
  errandId: string,
  toStatus: ErrandStatus,
): Promise<{ errand?: ErrandRow; error?: string }> {
  if (PROTOTYPE_MODE) return proto.advanceErrand(errandId, toStatus);
  const { data, error } = await supabase.rpc("rider_advance_errand", {
    p_errand_id: errandId,
    p_to_status: toStatus,
  });

  if (error) {
    return { error: friendlyError(error.message) };
  }
  if (!data) {
    return { error: "We couldn't update the errand. Please try again." };
  }
  return { errand: mapErrand(data as ErrandDbRow) };
}

/**
 * F5.2 — the rider gives an accepted job back while nothing is in hand (`riderReleasable`). The errand returns to
 * the customer, who picks someone else; the rider's float and commission hold come back.
 */
export async function releaseErrand(errandId: string, reason: RiderReleaseReason): Promise<{ error?: string }> {
  if (PROTOTYPE_MODE) return proto.releaseErrand(errandId);
  const { error } = await supabase.rpc("rider_release_errand", { p_errand_id: errandId, p_reason: reason });
  if (error) return { error: friendlyError(error.message) };
  return {};
}

/** F2.3 — decline sends the request back to the customer for a re-pick. */
/** F2.3: the reason (typed or a suggestion) is required and kept for ops (`rider_decline_errand`, 20251227090000). */
export async function declineErrand(
  errandId: string,
  reason: string,
): Promise<{ errand?: ErrandRow; error?: string }> {
  if (PROTOTYPE_MODE) return proto.declineErrand(errandId);
  const { data, error } = await supabase.rpc("rider_decline_errand", {
    p_errand_id: errandId,
    p_reason: reason,
  });

  if (error) {
    return { error: friendlyError(error.message) };
  }
  if (!data) {
    return { error: "We couldn't decline this errand. Please try again." };
  }
  return { errand: mapErrand(data as ErrandDbRow) };
}

/**
 * F5.6 — the customer cancels before the rider starts buying or picking up.
 * Picks the server call from the status (`customerCancelPath`); the server
 * checks the status again, so a stale screen can't cancel a later step.
 */
export async function cancelErrand(
  errand: Pick<ErrandRow, "id" | "status">,
): Promise<{ errand?: ErrandRow; error?: string }> {
  const path = customerCancelPath(errand.status);
  if (!path) {
    return { error: "Your rider has already started, so this errand can't be cancelled here." };
  }
  if (PROTOTYPE_MODE) return { error: "Cancelling isn't available in the prototype." };
  const { data, error } = await supabase.rpc(
    path === "unassigned" ? "customer_cancel_errand" : "cancel_active_errand",
    { p_errand_id: errand.id },
  );

  if (error) {
    return { error: friendlyError(error.message) };
  }
  if (!data) {
    return { error: "We couldn't cancel this errand. Please try again." };
  }
  return { errand: mapErrand(data as ErrandDbRow) };
}

/** Activity list: how many of the customer's latest errands to load. */
export const ACTIVITY_PAGE_SIZE = 30;

export type ActivityErrand = ErrandRow & { createdAt: string };

/** F5.6 — the customer's errands, newest first (RLS: only their own). */
export async function fetchCustomerErrands(
  customerId: string,
): Promise<{ errands?: ActivityErrand[]; error?: string }> {
  if (PROTOTYPE_MODE) return { errands: [] };
  const { data, error } = await supabase
    .from("errands")
    .select(`${ERRAND_COLUMNS}, created_at`)
    .eq("customer_id", customerId)
    .neq("status", "draft")
    .order("created_at", { ascending: false })
    .limit(ACTIVITY_PAGE_SIZE);

  if (error) {
    return { error: friendlyError(error.message) };
  }
  return {
    errands: ((data ?? []) as (ErrandDbRow & { created_at: string })[]).map((row) => ({
      ...mapErrand(row),
      createdAt: row.created_at,
    })),
  };
}
