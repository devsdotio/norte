import { assertAdmin } from "@/lib/admin/session";
import { createServiceClient } from "@/lib/supabase/server";

export type ErrandListRow = {
  id: string;
  kind: string;
  status: string;
  createdAt: string;
  customerName: string;
  riderName: string | null;
  estimatedGoodsCentavos: number;
  deliveryFeeCentavos: number;
  dropoffLandmark: string;
};

type ProfileJoin = { display_name: string | null; phone: string | null };

function normalizeProfileJoin(
  profiles: ProfileJoin | ProfileJoin[] | null,
): ProfileJoin | null {
  if (!profiles) return null;
  if (Array.isArray(profiles)) return profiles[0] ?? null;
  return profiles;
}

function displayName(profile: ProfileJoin | null, fallback: string): string {
  return profile?.display_name?.trim() || profile?.phone?.trim() || fallback;
}

/** Newest errands across the zone — service role, admin-gated. */
export async function fetchRecentErrands(limit = 50): Promise<ErrandListRow[]> {
  await assertAdmin();
  const supabase = createServiceClient();

  const { data, error } = await supabase
    .from("errands")
    .select(
      `
      id,
      kind,
      status,
      created_at,
      estimated_goods_centavos,
      delivery_fee_centavos,
      dropoff_landmark,
      customer:profiles!errands_customer_id_fkey ( display_name, phone ),
      rider:profiles!errands_rider_id_fkey ( display_name, phone )
    `,
    )
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    throw new Error(error.message);
  }

  return (data ?? []).map((row) => {
    const customer = normalizeProfileJoin(
      row.customer as ProfileJoin | ProfileJoin[] | null,
    );
    const rider = normalizeProfileJoin(row.rider as ProfileJoin | ProfileJoin[] | null);

    return {
      id: row.id as string,
      kind: row.kind as string,
      status: row.status as string,
      createdAt: row.created_at as string,
      customerName: displayName(customer, "Customer"),
      riderName: rider ? displayName(rider, "Rider") : null,
      estimatedGoodsCentavos: Number(row.estimated_goods_centavos ?? 0),
      deliveryFeeCentavos: Number(row.delivery_fee_centavos ?? 0),
      dropoffLandmark: row.dropoff_landmark as string,
    };
  });
}
