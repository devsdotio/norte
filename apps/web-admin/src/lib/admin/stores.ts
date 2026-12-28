import { isStoreCategory, parseEwkbPoint, type LatLng, type StoreCategory, type StoreSource, type StoreStatus } from "@norte/shared";

import { assertAdmin } from "@/lib/admin/session";
import { createServiceClient } from "@/lib/supabase/server";

/*
 * F2.7 store directory (migration 20260115090000). Ops add and edit stores (listed at once), and review the ones
 * customers added (pending: only that customer sees them) — list, merge into a listed duplicate, or hide. Read with
 * the service role after `assertAdmin()`; written only through admin_save_store / admin_review_store.
 */

export type AdminStoreRow = {
  id: string;
  zoneName: string;
  name: string;
  category: StoreCategory;
  pin: LatLng | null;
  note: string | null;
  hours: string | null;
  status: StoreStatus;
  source: StoreSource;
  createdAt: string;
  /** Who added it: the customer for a customer store, else the admin. */
  addedBy: string | null;
  addedByPhone: string | null;
  /** Errands linked to it (a merge moves them). */
  errandCount: number;
};

type Profile = { id: string; display_name: string | null; phone: string | null };

/** Every store that isn't merged away, newest first; the page splits them by status. */
export async function fetchAdminStores(limit = 500): Promise<AdminStoreRow[]> {
  await assertAdmin();
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("stores")
    .select("id, zone_id, name, category, location, note, hours, status, source, created_by, created_at")
    .is("merged_into", null)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  const rows = (data ?? []).filter((r) => isStoreCategory(r.category));
  if (rows.length === 0) return [];

  const ids = rows.map((r) => r.id as string);
  const people = [...new Set(rows.map((r) => r.created_by as string | null).filter((v): v is string => !!v))];
  const zoneIds = [...new Set(rows.map((r) => r.zone_id as string))];
  const [profiles, zones, errands] = await Promise.all([
    people.length ? supabase.from("profiles").select("id, display_name, phone").in("id", people) : { data: [], error: null },
    supabase.from("service_zones").select("id, name").in("id", zoneIds),
    supabase.from("errands").select("store_id").in("store_id", ids),
  ]);
  if (profiles.error) throw new Error(profiles.error.message);
  if (zones.error) throw new Error(zones.error.message);
  if (errands.error) throw new Error(errands.error.message);

  const profileById = new Map(((profiles.data ?? []) as Profile[]).map((p) => [p.id, p]));
  const zoneById = new Map((zones.data ?? []).map((z) => [z.id as string, z.name as string]));
  const count = new Map<string, number>();
  for (const e of errands.data ?? []) {
    const id = e.store_id as string;
    count.set(id, (count.get(id) ?? 0) + 1);
  }

  return rows.map((r) => {
    const by = r.created_by ? profileById.get(r.created_by as string) : undefined;
    return {
      id: r.id as string,
      zoneName: zoneById.get(r.zone_id as string) ?? "",
      name: r.name as string,
      category: r.category as StoreCategory,
      pin: parseEwkbPoint(r.location),
      note: (r.note as string | null) ?? null,
      hours: (r.hours as string | null) ?? null,
      status: r.status as StoreStatus,
      source: r.source as StoreSource,
      createdAt: r.created_at as string,
      addedBy: by?.display_name?.trim() || by?.phone?.trim() || null,
      addedByPhone: by?.phone ?? null,
      errandCount: count.get(r.id as string) ?? 0,
    };
  });
}

export async function saveStore(input: {
  storeId: string | null;
  name: string;
  category: StoreCategory;
  pin: LatLng;
  note: string;
  hours: string;
}): Promise<void> {
  const admin = await assertAdmin();
  const { error } = await createServiceClient().rpc("admin_save_store", {
    p_admin_id: admin.userId,
    p_store_id: input.storeId,
    p_name: input.name,
    p_category: input.category,
    p_lng: input.pin.lng,
    p_lat: input.pin.lat,
    p_note: input.note.trim() || null,
    p_hours: input.hours.trim() || null,
  });
  if (error) throw new Error(error.message);
}

export async function reviewStore(input: {
  storeId: string;
  action: "list" | "hide" | "merge";
  mergeInto: string | null;
}): Promise<void> {
  const admin = await assertAdmin();
  const { error } = await createServiceClient().rpc("admin_review_store", {
    p_admin_id: admin.userId,
    p_store_id: input.storeId,
    p_action: input.action,
    p_merge_into: input.action === "merge" ? input.mergeInto : null,
  });
  if (error) throw new Error(error.message);
}
