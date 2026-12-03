import {
  PHASE1_BOGO,
  computeDeliveryFare,
  pilotFareRates,
  type ErrandStatus,
  type RequestKind,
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
  description: string | null;
  dropoffLandmark: string;
  pickupHint: string | null;
  confirmExpiresAt: string | null;
};

type ErrandDbRow = {
  id: string;
  kind: string;
  status: string;
  settlement_mode: string;
  estimated_goods_centavos: number;
  delivery_fee_centavos: number;
  description: string | null;
  dropoff_landmark: string;
  pickup_hint?: string | null;
  confirm_expires_at: string | null;
};

function mapErrand(row: ErrandDbRow): ErrandRow {
  return {
    id: row.id,
    kind: row.kind as RequestKind,
    status: row.status as ErrandStatus,
    settlementMode: row.settlement_mode as SettlementMode,
    estimatedGoodsCentavos: row.estimated_goods_centavos,
    deliveryFeeCentavos: row.delivery_fee_centavos,
    description: row.description,
    dropoffLandmark: row.dropoff_landmark,
    pickupHint: row.pickup_hint ?? null,
    confirmExpiresAt: row.confirm_expires_at,
  };
}

export type PabiliCategory = "food" | "grocery" | "pharmacy" | "other";

export type NearbyRider = {
  riderId: string;
  vehicleTier: number;
  distanceMeters: number;
  availableFloatCentavos: number;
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
}): Promise<{ riders?: NearbyRider[]; error?: string }> {
  if (PROTOTYPE_MODE) return proto.matchNearbyRiders(input);
  const { data, error } = await supabase.rpc("match_riders_nearby", {
    p_zone_slug: PHASE1_BOGO.zoneSlug,
    p_lng: input.lng,
    p_lat: input.lat,
    p_kind: input.kind,
    p_settlement_mode: input.settlementMode,
    p_estimated_goods_centavos: input.estimatedGoodsCentavos,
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
  if (PROTOTYPE_MODE) return proto.selectRider(errandId);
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

/** F3.3 — what the server will charge, priced on the customer's saved place. */
export type DeliveryQuote = {
  totalCentavos: number;
  baseFeeCentavos: number;
  includedMeters: number;
  perKmCentavos: number;
  fareZoneName: string | null;
  barangay: string | null;
  /** False: no pin saved, so only the base fee applies. */
  hasPin: boolean;
  roadMeters: number;
};

type QuoteDbRow = {
  fare_zone_name: string | null;
  base_fee_centavos: number;
  included_meters: number;
  per_km_centavos: number;
  dropoff_barangay: string | null;
  has_pin: boolean;
  road_meters: number;
  total_centavos: number;
};

export async function quoteDeliveryFee(): Promise<{ quote?: DeliveryQuote; error?: string }> {
  if (PROTOTYPE_MODE) {
    const rates = pilotFareRates();
    const fare = computeDeliveryFare(rates, null);
    return {
      quote: { ...rates, totalCentavos: fare.totalCentavos, fareZoneName: "Bogo City", barangay: null, hasPin: true, roadMeters: 0 },
    };
  }
  const { data, error } = await supabase.rpc("quote_delivery_fee", { p_zone_slug: PHASE1_BOGO.zoneSlug });
  if (error) return { error: friendlyError(error.message) };
  const row = (Array.isArray(data) ? data[0] : data) as QuoteDbRow | undefined;
  if (!row) return { error: "We couldn't work out the delivery fee. Please try again." };
  return {
    quote: {
      totalCentavos: Number(row.total_centavos),
      baseFeeCentavos: Number(row.base_fee_centavos),
      includedMeters: Number(row.included_meters),
      perKmCentavos: Number(row.per_km_centavos),
      fareZoneName: row.fare_zone_name,
      barangay: row.dropoff_barangay,
      hasPin: row.has_pin,
      roadMeters: Number(row.road_meters),
    },
  };
}

/** F2.1 — customer creates a Pabili request. Rider selection is F2.2. */
export async function createPabiliErrand(input: {
  description: string;
  category: PabiliCategory;
  estimatedGoodsCentavos: number;
  dropoffLandmark: string;
  pickupHint?: string;
  settlementMode: SettlementMode;
  /** The quote shown; the server refuses the errand if the fee changed. */
  expectedFeeCentavos?: number;
}): Promise<{ errand?: ErrandRow; error?: string; feeChanged?: boolean; pinRequired?: boolean }> {
  if (PROTOTYPE_MODE) return proto.createPabiliErrand(input);
  const { data, error } = await supabase.rpc("create_errand", {
    p_zone_slug: PHASE1_BOGO.zoneSlug,
    p_kind: "pabili",
    p_settlement_mode: input.settlementMode,
    p_estimated_goods_centavos: input.estimatedGoodsCentavos,
    p_dropoff_landmark: input.dropoffLandmark,
    p_description: input.description,
    p_category: input.category,
    p_pickup_hint: input.pickupHint ?? null,
    p_cargo_size: null,
    p_requires_advance_payment: false,
    p_expected_fee_centavos: input.expectedFeeCentavos ?? null,
  });

  if (error) {
    if (error.hint === "fee_changed") {
      return { error: "The delivery fee changed. Check the new fee and send again.", feeChanged: true };
    }
    if (error.hint === "pin_required") {
      return { error: "Pin your drop-off on the map first, so we can price the delivery.", pinRequired: true };
    }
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
    .select(
      "id, kind, status, settlement_mode, estimated_goods_centavos, delivery_fee_centavos, description, dropoff_landmark, pickup_hint, confirm_expires_at",
    )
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
    .select(
      "id, kind, status, settlement_mode, estimated_goods_centavos, delivery_fee_centavos, description, dropoff_landmark, pickup_hint, confirm_expires_at",
    )
    .eq("rider_id", riderId)
    .eq("status", "awaiting_confirm")
    .order("created_at", { ascending: true });

  if (error) {
    return { error: friendlyError(error.message) };
  }
  return { errands: ((data ?? []) as ErrandDbRow[]).map(mapErrand) };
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
    .select(
      "id, kind, status, settlement_mode, estimated_goods_centavos, delivery_fee_centavos, description, dropoff_landmark, pickup_hint, confirm_expires_at",
    )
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

/** F2.3 — decline sends the request back to the customer for a re-pick. */
export async function declineErrand(
  errandId: string,
): Promise<{ errand?: ErrandRow; error?: string }> {
  if (PROTOTYPE_MODE) return proto.declineErrand(errandId);
  const { data, error } = await supabase.rpc("rider_decline_errand", {
    p_errand_id: errandId,
  });

  if (error) {
    return { error: friendlyError(error.message) };
  }
  if (!data) {
    return { error: "We couldn't decline this errand. Please try again." };
  }
  return { errand: mapErrand(data as ErrandDbRow) };
}
