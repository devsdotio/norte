import AsyncStorage from "@react-native-async-storage/async-storage";
import { parseEwkbPoint, type LatLng, type PlaceLabel } from "@norte/shared";

import * as proto from "@/prototype/backend";
import { PROTOTYPE_MODE } from "@/prototype/mode";

import { supabase } from "./supabase";
import { friendlyError } from "./friendly-errors";

/** A customer's saved place (ADR-023). */
export type CustomerAddress = {
  id: string;
  label: PlaceLabel;
  barangay: string;
  landmark: string;
  /** True when the server kept a GPS point (it was inside a service zone). */
  hasPin: boolean;
  /** That point, for prefilling the drop-off pin; null when there is none. */
  location: LatLng | null;
};

type CustomerAddressDbRow = {
  id: string;
  label: string;
  barangay: string;
  landmark: string;
  location: unknown;
};

function mapAddress(row: CustomerAddressDbRow): CustomerAddress {
  return {
    id: row.id,
    label: row.label as PlaceLabel,
    barangay: row.barangay,
    landmark: row.landmark,
    hasPin: row.location != null,
    location: parseEwkbPoint(row.location),
  };
}

export async function fetchDefaultCustomerAddress(): Promise<{
  address: CustomerAddress | null;
  error?: string;
}> {
  if (PROTOTYPE_MODE) return { address: await proto.fetchDefaultCustomerAddress() };
  const { data, error } = await supabase
    .from("customer_addresses")
    .select("id,label,barangay,landmark,location")
    .eq("is_default", true)
    .maybeSingle();
  if (error) return { address: null, error: friendlyError(error.message) };
  return { address: data ? mapAddress(data as CustomerAddressDbRow) : null };
}

/** Slug of the enabled service zone covering a point, or null when none does. */
export async function customerZoneAt(coords: {
  lng: number;
  lat: number;
}): Promise<{ zoneSlug: string | null; error?: string }> {
  if (PROTOTYPE_MODE) return { zoneSlug: await proto.customerZoneAt() };
  const { data, error } = await supabase.rpc("customer_zone_at", {
    p_lng: coords.lng,
    p_lat: coords.lat,
  });
  if (error) return { zoneSlug: null, error: friendlyError(error.message) };
  return { zoneSlug: (data as string | null) ?? null };
}

export async function saveCustomerAddress(input: {
  barangay: string;
  landmark: string;
  label: PlaceLabel;
  /** Only pass a point the customer chose to share; the server drops it if out of zone. */
  coords?: { lng: number; lat: number };
}): Promise<{ address?: CustomerAddress; error?: string }> {
  if (PROTOTYPE_MODE) return proto.saveCustomerAddress(input);
  const { data, error } = await supabase.rpc("save_customer_address", {
    p_barangay: input.barangay,
    p_landmark: input.landmark,
    p_label: input.label,
    p_lng: input.coords?.lng ?? null,
    p_lat: input.coords?.lat ?? null,
  });
  if (error) return { error: "Couldn't save your place. Check your connection and try again." };
  return { address: mapAddress(data as CustomerAddressDbRow) };
}

const skipKey = (userId: string) => `norte.placeSkipped.${userId}`;

/**
 * Prototype mode signs everyone in as the same fake user, so a stored skip
 * would hide the Location step from every later test sign-up. There, a skip
 * lasts only until the app reloads.
 */
const protoSkipped = new Set<string>();

/** Whether this customer chose "Skip for now" (until they sign out). */
export async function hasSkippedPlace(userId: string): Promise<boolean> {
  if (PROTOTYPE_MODE) return protoSkipped.has(userId);
  return (await AsyncStorage.getItem(skipKey(userId))) === "1";
}

export async function markPlaceSkipped(userId: string): Promise<void> {
  if (PROTOTYPE_MODE) {
    protoSkipped.add(userId);
    return;
  }
  await AsyncStorage.setItem(skipKey(userId), "1");
}

/** Forget a skip, so the Location step is offered again at the next sign-in. */
export async function clearPlaceSkipped(userId: string): Promise<void> {
  protoSkipped.delete(userId);
  await AsyncStorage.removeItem(skipKey(userId)).catch(() => undefined);
}

/**
 * Sign-up: whether to offer the Location step next (no saved place, not
 * skipped). If the check fails, offer it; it can still be skipped.
 */
export async function shouldOfferPlaceStep(userId: string | undefined): Promise<boolean> {
  try {
    const [{ address }, skipped] = await Promise.all([
      fetchDefaultCustomerAddress(),
      userId ? hasSkippedPlace(userId) : Promise.resolve(false),
    ]);
    return !address && !skipped;
  } catch {
    return true;
  }
}
