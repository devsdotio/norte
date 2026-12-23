import { PHASE1_BOGO } from "@norte/shared";

import { pesoFromCentavos } from "../features/shared/money";
import { supabase } from "./supabase";
import * as proto from "@/prototype/backend";
import { PROTOTYPE_MODE } from "@/prototype/mode";

/** The pilot zone's current base delivery fee, or null when it can't be read (F7.5). */
export async function fetchDeliveryFromCentavos(): Promise<number | null> {
  if (PROTOTYPE_MODE) return proto.fetchDeliveryFromCentavos();
  try {
    const { data, error } = await supabase
      .from("service_zones")
      .select("delivery_fee_base_centavos")
      .eq("slug", PHASE1_BOGO.zoneSlug)
      .eq("enabled", true)
      .maybeSingle();

    if (error || data?.delivery_fee_base_centavos == null) return null;
    return Number(data.delivery_fee_base_centavos);
  } catch {
    return null;
  }
}

/** "Delivery from ₱X", or null so the screen leaves it out rather than guess a fare. */
export function deliveryFromLabel(centavos: number | null): string | null {
  return centavos == null ? null : `Delivery from ${pesoFromCentavos(centavos)}`;
}
