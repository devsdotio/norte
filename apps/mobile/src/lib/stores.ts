import { PHASE1_BOGO, isStoreCategory, parseEwkbPoint, type LatLng, type StoreCategory, type StoreStatus } from "@norte/shared";

import { friendlyError } from "./friendly-errors";
import { supabase } from "./supabase";
import * as proto from "@/prototype/backend";
import { PROTOTYPE_MODE } from "@/prototype/mode";

/*
 * F2.7 store directory (ADR-037). Server: 20260115090000_stores.sql. The customer reads listed stores and their own
 * pending ones (RLS), adds a store with `customer_add_store`, and links the picked store to a new Pabili with
 * `customer_set_errand_store` right after it is created. "Anywhere" stays the default; a store is optional.
 */

export type DirectoryStore = {
  id: string;
  name: string;
  category: StoreCategory;
  location: LatLng;
  note: string | null;
  hours: string | null;
  /** `pending` = the customer added it and ops haven't listed it yet (only they see it). */
  status: StoreStatus;
};

export type StoreDbRow = {
  id: string;
  name: string;
  category: string;
  location: unknown;
  note: string | null;
  hours: string | null;
  status: string;
};

const COLUMNS = "id, name, category, location, note, hours, status";

/** A row the app can use, or null when its pin or category can't be read (it is left out, not shown broken). */
export function mapStore(row: StoreDbRow): DirectoryStore | null {
  const location = parseEwkbPoint(row.location);
  if (!location || !isStoreCategory(row.category)) return null;
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    location,
    note: row.note ?? null,
    hours: row.hours ?? null,
    status: row.status === "pending" ? "pending" : row.status === "hidden" ? "hidden" : "listed",
  };
}

function mapRows(rows: unknown): DirectoryStore[] {
  return ((rows ?? []) as StoreDbRow[]).map(mapStore).filter((s): s is DirectoryStore => s != null);
}

/** Every store the customer can pick: listed ones and their own pending ones, by name. */
export async function fetchStores(): Promise<{ stores?: DirectoryStore[]; error?: string }> {
  if (PROTOTYPE_MODE) return { stores: await proto.fetchStores() };
  const { data, error } = await supabase.from("stores").select(COLUMNS).order("name").limit(500);
  if (error) return { error: friendlyError(error.message, "We couldn't load the stores.") };
  return { stores: mapRows(data) };
}

export async function fetchStore(id: string): Promise<{ store?: DirectoryStore | null; error?: string }> {
  if (PROTOTYPE_MODE) return { store: (await proto.fetchStores()).find((s) => s.id === id) ?? null };
  const { data, error } = await supabase.from("stores").select(COLUMNS).eq("id", id).maybeSingle();
  if (error) return { error: friendlyError(error.message, "We couldn't load this store.") };
  return { store: data ? mapStore(data as StoreDbRow) : null };
}

/**
 * The customer's usual stores (their own delivered errands only): the ones they ordered from most often first.
 * null when they can't be read (the search still works; a saved copy may stand in).
 */
export async function fetchRecentStoreIds(): Promise<string[] | null> {
  if (PROTOTYPE_MODE) return proto.fetchRecentStoreIds();
  const { data, error } = await supabase.rpc("customer_recent_stores");
  if (error) return null;
  return mapRows(data).map((s) => s.id);
}

/**
 * Popular listed stores across Bogo, most ordered first (last 30 days, at least 2 customers; ids only).
 * null when they can't be read: Home then shows the stores by name.
 */
export async function fetchPopularStoreIds(): Promise<string[] | null> {
  if (PROTOTYPE_MODE) return proto.fetchPopularStoreIds();
  const { data, error } = await supabase.rpc("popular_stores", { p_zone_slug: PHASE1_BOGO.zoneSlug });
  if (error) return null;
  return ((data ?? []) as { store_id: unknown; rank: unknown }[])
    .filter((row) => typeof row.store_id === "string")
    .sort((a, b) => Number(a.rank) - Number(b.rank))
    .map((row) => row.store_id as string);
}

/** Adds a store the customer named and pinned. It is pending: theirs to use now, everyone's once ops list it. */
export async function addStore(input: {
  name: string;
  category: StoreCategory;
  pin: LatLng;
  note: string | null;
}): Promise<{ store?: DirectoryStore; error?: string }> {
  if (PROTOTYPE_MODE) return proto.addStore(input);
  const { data, error } = await supabase.rpc("customer_add_store", {
    p_name: input.name,
    p_category: input.category,
    p_lng: input.pin.lng,
    p_lat: input.pin.lat,
    p_note: input.note,
  });
  if (error) return { error: friendlyError(error.message, "We couldn't add that store. Try again.") };
  const store = data ? mapStore(data as StoreDbRow) : null;
  return store ? { store } : { error: "We couldn't add that store. Try again." };
}

/** Links the picked store to the customer's new Pabili. Retry-safe; the errand works without it. */
export async function setErrandStore(errandId: string, storeId: string): Promise<{ error?: string }> {
  if (PROTOTYPE_MODE) return {};
  const { error } = await supabase.rpc("customer_set_errand_store", { p_errand_id: errandId, p_store_id: storeId });
  if (error) return { error: friendlyError(error.message, "We couldn't save the store on your errand.") };
  return {};
}
