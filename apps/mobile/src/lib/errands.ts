import {
  customerCancelPath,
  parseEwkbPoint,
  parseHandoffError,
  type DistanceBasis,
  type ErrandStatus,
  type LatLng,
  type RequestKind,
  type RiderReleaseReason,
  type CustomerTrackRecord,
  type SettlementMode,
} from "@norte/shared";

import { supabase } from "./supabase";
import { friendlyError, riderAcceptError } from "./friendly-errors";
import { classifyNetworkError } from "./network-errors";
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
  /** F2.8 — set on a Fastest rider offer (not an errand yet picked for this rider); the offer id to accept/decline. */
  offerId?: string;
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
  /** What this errand needs fronted (its item budget on a rider-fronts-COD Pabili, else 0), never the rider's own cash
   *  (20260103093000). Not shown in the picker. */
  availableFloatCentavos: number;
  /** Rider-basis errands only: this rider's quoted fee and the quote to pick with. */
  feeCentavos?: number;
  feeQuoteId?: string;
  /** F9.5 — set when this rider is the customer's suki: the name the customer sees ("Kuya Juan" or "Juan D."). */
  sukiName?: string;
  /** F7.3 — average from customers, only once the rider has enough ratings (ADR-040). */
  ratingAverage?: number;
  ratingCount?: number;
  /** F2.2 — the rider's position snapped to a ~250 m grid, for the picker map (never the exact spot). */
  snapLng?: number;
  snapLat?: number;
};

type NearbyRiderDbRow = {
  rider_id: string;
  vehicle_tier: number;
  distance_meters: number;
  available_float_centavos: number;
  snap_lng?: number | null;
  snap_lat?: number | null;
};

/** F2.8 — Fastest rider offers: state the customer screen polls while offers run. */
export type FastestOfferState = {
  status: "offers_open" | "fallback" | "assigned" | "none";
  round: number | null;
  offerCount: number;
  expiresAt: string | null;
};

/**
 * F5.2 / F2.2 — eligible riders for the customer's own errand awaiting a rider, filtered server-side from its store
 * pin (or drop-off), nearest first. Distance is rounded to 100 m so the list can't locate a rider (20251219090000).
 */
export async function matchRidersForErrand(errand: ErrandRow): Promise<{ riders?: NearbyRider[]; error?: string }> {
  if (PROTOTYPE_MODE) return proto.matchNearbyRiders(errand);
  const { data, error } = await supabase.rpc("customer_match_riders", { p_errand_id: errand.id });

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
      ...(row.snap_lng != null && row.snap_lat != null ? { snapLng: row.snap_lng, snapLat: row.snap_lat } : {}),
    })),
  };
}

/**
 * F2.8 — ask for the Fastest rider: the server offers the errand to the closest 5 eligible riders within 5 km
 * for 45 s (widen once to 8 km, then fall back to the pick list). Same fee for every rider (ADR-027).
 */
export async function requestFastestRider(
  errandId: string,
): Promise<{ offerCount?: number; round?: number | null; expiresAt?: string | null; error?: string }> {
  if (PROTOTYPE_MODE) return proto.requestFastestRider(errandId);
  const { data, error } = await supabase.rpc("customer_request_fastest_rider", { p_errand_id: errandId });
  if (error) return { error: friendlyError(error.message) };
  const row = ((data ?? []) as { offer_count: number; round: number | null; expires_at: string | null }[])[0];
  return {
    offerCount: row?.offer_count ?? 0,
    round: row?.round ?? null,
    expiresAt: row?.expires_at ?? null,
  };
}

/** F2.8 — the state of the offers for this errand (advances the expiry / one widening on the server). */
export async function fetchFastestOfferState(
  errandId: string,
): Promise<{ data?: FastestOfferState; error?: string }> {
  if (PROTOTYPE_MODE) return proto.fetchFastestOfferState(errandId);
  const { data, error } = await supabase.rpc("customer_fastest_offer_state", { p_errand_id: errandId });
  if (error) return { error: friendlyError(error.message) };
  const row = ((data ?? []) as { status: string; round: number | null; offer_count: number; expires_at: string | null }[])[0];
  if (!row) return { data: { status: "none", round: null, offerCount: 0, expiresAt: null } };
  return {
    data: {
      status: row.status as FastestOfferState["status"],
      round: row.round,
      offerCount: row.offer_count,
      expiresAt: row.expires_at,
    },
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
/** An order whose reply was lost and couldn't be looked up yet: it may have been placed. */
let unsure: { quoteId: string; description: string } | null = null;

/** The caller's own errand placed with this fee quote (one quote, one errand), or null when there is none. */
async function errandForQuote(quoteId: string): Promise<{ errand: ErrandRow | null } | { error: string }> {
  const { data, error } = await supabase.from("errands").select(ERRAND_COLUMNS).eq("quote_id", quoteId).maybeSingle();
  if (error) return { error: friendlyError(error.message) };
  return { errand: data ? mapErrand(data as ErrandDbRow) : null };
}

/**
 * Places an order once. When the reply is lost the server may still have placed it, and a retry uses a new quote,
 * which would place a second order. So a failed call is looked up by its quote, at once or before the next try.
 */
async function placeErrand(args: {
  p_quote_id: string;
  p_description: string;
  [key: string]: unknown;
}): Promise<{ errand?: ErrandRow; error?: string }> {
  if (unsure) {
    const earlier = await errandForQuote(unsure.quoteId);
    if ("error" in earlier) return earlier;
    const same = unsure.description === args.p_description;
    unsure = null;
    if (earlier.errand && same) return { errand: earlier.errand };
  }
  const { data, error } = await supabase.rpc("create_errand_v2", args);
  if (!error && data) return { errand: mapErrand(data as ErrandDbRow) };
  const kind = error ? classifyNetworkError(error) : "other";
  if (kind === "offline" || kind === "timeout" || kind === "server") {
    const placed = await errandForQuote(args.p_quote_id);
    if ("error" in placed) unsure = { quoteId: args.p_quote_id, description: args.p_description };
    else if (placed.errand) return { errand: placed.errand };
  }
  return { error: error ? friendlyError(error.message) : "Your request didn't go through. Please try again." };
}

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
  return placeErrand({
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
  return placeErrand({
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
    return { error: riderAcceptError(error.message) };
  }
  if (!data) {
    return { error: "We couldn't accept this errand. Please try again." };
  }
  return { errand: mapErrand(data as ErrandDbRow) };
}

/** F2.8 — the rider's open Fastest rider offers, shaped like incoming jobs (status awaiting_confirm, 45 s window). */
export async function fetchOpenOffers(): Promise<{ errands?: ErrandRow[]; error?: string }> {
  if (PROTOTYPE_MODE) return proto.fetchOpenOffers();
  const { data, error } = await supabase.rpc("rider_open_offers");
  if (error) return { error: friendlyError(error.message) };
  type OfferDbRow = {
    offer_id: string;
    expires_at: string;
    errand_id: string;
    kind: string;
    description: string | null;
    dropoff_landmark: string;
    pickup_hint: string | null;
    settlement_mode: string;
    estimated_goods_centavos: number;
    delivery_fee_centavos: number;
    service_fee_centavos?: number | null;
    goods_cap_centavos?: number | string | null;
    fare_basis?: string | null;
    distance_meters?: number | null;
    pickup_location?: unknown;
    dropoff_location?: unknown;
  };
  return {
    errands: ((data ?? []) as OfferDbRow[]).map((row) => ({
      id: row.errand_id,
      kind: row.kind as RequestKind,
      status: "awaiting_confirm" as ErrandStatus,
      settlementMode: row.settlement_mode as SettlementMode,
      estimatedGoodsCentavos: row.estimated_goods_centavos,
      deliveryFeeCentavos: row.delivery_fee_centavos,
      serviceFeeCentavos: Number(row.service_fee_centavos ?? 0),
      description: row.description,
      dropoffLandmark: row.dropoff_landmark,
      pickupHint: row.pickup_hint ?? null,
      confirmExpiresAt: row.expires_at,
      fareBasis: (row.fare_basis as DistanceBasis | null | undefined) ?? null,
      distanceMeters: row.distance_meters ?? null,
      pickupPoint: parseEwkbPoint(row.pickup_location),
      dropoffPoint: parseEwkbPoint(row.dropoff_location),
      goodsCapCentavos: row.goods_cap_centavos == null ? null : Number(row.goods_cap_centavos),
      offerId: row.offer_id,
    })),
  };
}

/** F2.8 — first to accept wins: the server confirms the errand, reserves float and holds credit. */
export async function acceptOffer(offerId: string): Promise<{ errand?: ErrandRow; error?: string }> {
  if (PROTOTYPE_MODE) return proto.acceptOffer(offerId);
  const { data, error } = await supabase.rpc("rider_accept_offer", { p_offer_id: offerId });
  if (error) return { error: riderAcceptError(error.message) };
  if (!data) return { error: "That offer is no longer available." };
  return { errand: mapErrand(data as ErrandDbRow) };
}

/** F2.8 — the rider passes on an offer. */
export async function declineOffer(offerId: string): Promise<{ error?: string }> {
  if (PROTOTYPE_MODE) return proto.declineOffer(offerId);
  const { error } = await supabase.rpc("rider_decline_offer", { p_offer_id: offerId });
  if (error) return { error: friendlyError(error.message) };
  return {};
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

/** F2.6 — rider records the cash collected at the door; this delivers the errand. Tips aren't recorded (20251219090000). */
export async function settleErrand(input: {
  errandId: string;
  cashCollectedCentavos: number;
}): Promise<{ errand?: ErrandRow; error?: string; codeRequired?: boolean }> {
  if (PROTOTYPE_MODE) return proto.settleErrand(input);
  const { data, error } = await supabase.rpc("rider_settle_errand", {
    p_errand_id: input.errandId,
    p_cash_collected_centavos: input.cashCollectedCentavos,
  });

  if (error) {
    return { error: friendlyError(error.message), codeRequired: parseHandoffError(error.message)?.kind === "code_required" };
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

/** Home's errands in progress, newest first; Activity has the rest. */
export async function fetchOpenCustomerErrands(
  customerId: string,
): Promise<{ errands?: ErrandRow[]; error?: string }> {
  if (PROTOTYPE_MODE) return proto.fetchOpenCustomerErrands();
  const { data, error } = await supabase
    .from("errands")
    .select(ERRAND_COLUMNS)
    .eq("customer_id", customerId)
    .in("status", ["awaiting_rider", "awaiting_confirm", "confirmed", "purchasing", "picking_up", "in_transit"])
    .order("created_at", { ascending: false })
    .limit(3);

  if (error) {
    return { error: friendlyError(error.message) };
  }
  return { errands: ((data ?? []) as ErrandDbRow[]).map(mapErrand) };
}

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
