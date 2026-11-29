import {
  PHASE1_BOGO,
  type ErrandStatus,
  type RequestKind,
  type SettlementMode,
} from "@sugo/shared";

import { supabase } from "./supabase";

export type ErrandRow = {
  id: string;
  kind: RequestKind;
  status: ErrandStatus;
  settlementMode: SettlementMode;
  estimatedGoodsCentavos: number;
  deliveryFeeCentavos: number;
  description: string | null;
  dropoffLandmark: string;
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
    confirmExpiresAt: row.confirm_expires_at,
  };
}

export type PabiliCategory = "food" | "grocery" | "pharmacy" | "other";

/** F2.1 — customer creates a Pabili request. Rider selection is F2.2. */
export async function createPabiliErrand(input: {
  description: string;
  category: PabiliCategory;
  estimatedGoodsCentavos: number;
  dropoffLandmark: string;
  pickupHint?: string;
  settlementMode: SettlementMode;
}): Promise<{ errand?: ErrandRow; error?: string }> {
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
  });

  if (error) {
    return { error: error.message };
  }
  if (!data) {
    return { error: "Request was not created." };
  }
  return { errand: mapErrand(data as ErrandDbRow) };
}
