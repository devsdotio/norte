import {
  PHASE1_BOGO,
  availableFloatCentavos,
  centavosToPhp,
  phpToCentavos,
  type VehicleTier,
} from "@norte/shared";

import { supabase } from "./supabase";
import { friendlyError } from "./friendly-errors";
import { stopRiderBackgroundLocation } from "./rider-background-location";
import * as proto from "@/prototype/backend";
import { PROTOTYPE_MODE } from "@/prototype/mode";

export type RiderPresenceRow = {
  riderId: string;
  zoneId: string | null;
  online: boolean;
  declaredCashCentavos: number;
  reservedFloatCentavos: number;
  lastLocationAt: string | null;
};

type PresenceRpcRow = {
  rider_id: string;
  zone_id: string | null;
  online: boolean;
  declared_cash_centavos: number;
  reserved_float_centavos: number;
  last_location_at: string | null;
};

function mapPresence(row: PresenceRpcRow): RiderPresenceRow {
  return {
    riderId: row.rider_id,
    zoneId: row.zone_id,
    online: row.online,
    declaredCashCentavos: row.declared_cash_centavos,
    reservedFloatCentavos: row.reserved_float_centavos,
    lastLocationAt: row.last_location_at,
  };
}

export async function fetchBogoZoneId(): Promise<string> {
  if (PROTOTYPE_MODE) return proto.fetchBogoZoneId();
  const { data, error } = await supabase
    .from("service_zones")
    .select("id")
    .eq("slug", PHASE1_BOGO.zoneSlug)
    .eq("enabled", true)
    .single();

  if (error || !data) {
    throw new Error(friendlyError(error?.message, "We couldn't find your area. Please try again."));
  }
  return data.id as string;
}

export async function fetchOwnRiderPresence(userId: string): Promise<RiderPresenceRow | null> {
  if (PROTOTYPE_MODE) return proto.fetchOwnRiderPresence();
  const { data, error } = await supabase
    .from("rider_presence")
    .select(
      "rider_id, zone_id, online, declared_cash_centavos, reserved_float_centavos, last_location_at",
    )
    .eq("rider_id", userId)
    .maybeSingle();

  if (error) {
    throw new Error(friendlyError(error.message));
  }
  if (!data) return null;
  return mapPresence(data as PresenceRpcRow);
}

export async function declareRiderCashPhp(
  amountPhp: number,
): Promise<{ presence?: RiderPresenceRow; error?: string }> {
  if (PROTOTYPE_MODE) return proto.declareRiderCashPhp(amountPhp);
  if (!Number.isFinite(amountPhp) || amountPhp < 0) {
    return { error: "Enter a valid amount." };
  }
  const { data, error } = await supabase.rpc("rider_update_declared_cash", {
    p_declared_centavos: phpToCentavos(amountPhp),
  });
  if (error) {
    return { error: friendlyError(error.message) };
  }
  return { presence: mapPresence(data as PresenceRpcRow) };
}

export async function setRiderOnline(input: {
  online: boolean;
  zoneId: string;
  lng?: number;
  lat?: number;
}): Promise<{ presence?: RiderPresenceRow; error?: string }> {
  if (PROTOTYPE_MODE) return proto.setRiderOnline(input);
  const { data, error } = await supabase.rpc("rider_set_online", {
    p_online: input.online,
    p_zone_id: input.online ? input.zoneId : null,
    p_lng: input.lng ?? null,
    p_lat: input.lat ?? null,
  });
  if (error) {
    return { error: friendlyError(error.message) };
  }
  // Offline now (the toggle, switching side, signing out): the background service stops with it (F5.3). Only after
  // the server agreed: a failed go-offline leaves the rider online, still sharing.
  if (!input.online) await stopRiderBackgroundLocation();
  return { presence: mapPresence(data as PresenceRpcRow) };
}

export async function pushRiderLocation(
  lng: number,
  lat: number,
): Promise<{ presence?: RiderPresenceRow; error?: string }> {
  if (PROTOTYPE_MODE) return proto.pushRiderLocation();
  const { data, error } = await supabase.rpc("rider_update_location", {
    p_lng: lng,
    p_lat: lat,
  });
  if (error) {
    return { error: friendlyError(error.message) };
  }
  return { presence: mapPresence(data as PresenceRpcRow) };
}

export function availableFloatPhp(
  presence: RiderPresenceRow,
  vehicleTier: VehicleTier,
): number {
  return centavosToPhp(
    availableFloatCentavos(
      presence.declaredCashCentavos,
      presence.reservedFloatCentavos,
      vehicleTier,
    ),
  );
}