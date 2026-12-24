import {
  PHASE1_BOGO,
  type DistanceBasis,
  type DistanceSource,
  type LatLng,
  type RequestKind,
  type VoucherKind,
} from "@norte/shared";

import * as proto from "@/prototype/backend";
import { PROTOTYPE_MODE } from "@/prototype/mode";

import { mapErrand, type ErrandDbRow, type ErrandRow } from "./errands";
import { friendlyError } from "./friendly-errors";
import { supabase } from "./supabase";

/** A server-priced delivery fee (F3.3, ADR-026). Valid 10 minutes, used once. */
export type DeliveryQuote = {
  id: string;
  feeCentavos: number;
  /** Pabili service fee for the budget sent with the quote (ADR-029); 0 for Padeliver. */
  serviceFeeCentavos: number;
  /** The item budget the quote was priced for; an order with another budget may need a new quote. */
  goodsCentavos: number;
  /** Store/pickup → drop-off after the road factor; null for "any nearby store". */
  distanceMeters: number | null;
  distanceSource: DistanceSource;
  /** rider_store_dropoff: the fee grows by each rider's leg to the store. */
  fareBasis: DistanceBasis;
  expiresAt: string;
  /** F9.1: off the delivery fee, picked by the server; 0 without a voucher. */
  discountCentavos: number;
  voucherKind: VoucherKind | null;
};

type QuoteDbRow = {
  id: string;
  fee_centavos: number;
  service_fee_centavos?: number | null;
  goods_centavos?: number | null;
  distance_meters: number | null;
  distance_source: string;
  fare_basis: string;
  expires_at: string;
  rider_id?: string | null;
  rider_leg_meters?: number | null;
  voucher_id?: string | null;
  discount_centavos?: number | null;
};

function mapQuote(row: QuoteDbRow, voucherKind: VoucherKind | null = null): DeliveryQuote {
  return {
    id: row.id,
    feeCentavos: Number(row.fee_centavos),
    serviceFeeCentavos: Number(row.service_fee_centavos ?? 0),
    goodsCentavos: Number(row.goods_centavos ?? 0),
    distanceMeters: row.distance_meters,
    distanceSource: row.distance_source as DistanceSource,
    fareBasis: row.fare_basis as DistanceBasis,
    expiresAt: row.expires_at,
    discountCentavos: Number(row.discount_centavos ?? 0),
    voucherKind,
  };
}

/** Server messages worth showing as they are (zone, distance, rate limits). */
function quoteError(message: string): string {
  if (/outside|farther|Pin the|Too many|Wait a moment|not taking orders|expired|already used|service fee|item budget/i.test(message)) {
    return message;
  }
  return "Couldn't work out the delivery fee. Check your connection and try again.";
}

/** Price a delivery between pins. Pabili without `pickup` = "any nearby store". */
export async function quoteDelivery(input: {
  kind: RequestKind;
  dropoff: LatLng;
  pickup?: LatLng | null;
  /** Pabili item budget: prices the service fee into the same quote (ADR-029). */
  estimatedGoodsCentavos?: number | null;
}): Promise<{ quote?: DeliveryQuote; error?: string }> {
  if (PROTOTYPE_MODE) return proto.quoteDelivery(input);
  const { data, error } = await supabase.rpc("quote_delivery", {
    p_zone_slug: PHASE1_BOGO.zoneSlug,
    p_kind: input.kind,
    p_dropoff_lng: input.dropoff.lng,
    p_dropoff_lat: input.dropoff.lat,
    p_pickup_lng: input.pickup?.lng ?? null,
    p_pickup_lat: input.pickup?.lat ?? null,
    p_estimated_goods_centavos: input.estimatedGoodsCentavos ?? null,
  });
  if (error) return { error: quoteError(error.message) };
  if (!data) return { error: quoteError("") };
  const row = data as QuoteDbRow;
  // Only the label needs the kind; the amount is already on the quote.
  const kind = row.voucher_id
    ? ((await supabase.from("customer_vouchers").select("kind").eq("id", row.voucher_id).maybeSingle()).data?.kind ?? null)
    : null;
  return { quote: mapQuote(row, kind as VoucherKind | null) };
}

/** One rider's fee on a rider → store → drop-off errand. */
export type RiderFeeQuote = {
  quoteId: string;
  riderId: string;
  feeCentavos: number;
  riderLegMeters: number;
  expiresAt: string;
};

/** Per-rider fees for an errand priced on the rider's distance to the store. */
export async function quoteRiderFees(
  errandId: string,
): Promise<{ fees?: RiderFeeQuote[]; error?: string }> {
  if (PROTOTYPE_MODE) return proto.quoteRiderFees(errandId);
  const { data, error } = await supabase.rpc("quote_rider_fees", { p_errand_id: errandId });
  if (error) return { error: quoteError(error.message) };
  return {
    fees: ((data ?? []) as QuoteDbRow[])
      .filter((r) => r.rider_id != null)
      .map((r) => ({
        quoteId: r.id,
        riderId: r.rider_id as string,
        feeCentavos: Number(r.fee_centavos),
        riderLegMeters: r.rider_leg_meters ?? 0,
        expiresAt: r.expires_at,
      })),
  };
}

/** Pick a rider at the fee they were quoted; the fee is locked from here on. */
export async function selectRiderAtFee(
  errandId: string,
  riderQuoteId: string,
): Promise<{ errand?: ErrandRow; error?: string }> {
  if (PROTOTYPE_MODE) return proto.selectRiderAtFee(errandId, riderQuoteId);
  const { data, error } = await supabase.rpc("customer_select_rider_v2", {
    p_errand_id: errandId,
    p_rider_quote_id: riderQuoteId,
  });
  if (error) return { error: friendlyError(error.message) };
  if (!data) return { error: "We couldn't assign that rider. Please try again." };
  return { errand: mapErrand(data as ErrandDbRow) };
}
