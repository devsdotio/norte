import { assertAdmin } from "@/lib/admin/session";
import { createServiceClient } from "@/lib/supabase/server";

export const DASHBOARD_WINDOW_DAYS = 7;

export const ACTIVE_ERRAND_STATUSES = [
  "awaiting_rider",
  "awaiting_confirm",
  "confirmed",
  "purchasing",
  "picking_up",
  "in_transit",
] as const;

export type DashboardSummary = {
  windowDays: number;
  errandCount: number;
  byStatus: Record<string, number>;
  active: number;
  delivered: number;
  cancelled: number;
  deliveryFeesCentavos: number;
  commissionCentavos: number;
  goodsCentavos: number;
  onlineRiders: number;
  pendingKyc: number;
};

type ErrandDbRow = { status: string; delivery_fee_centavos: number };
type SettlementDbRow = {
  goods_centavos: number;
  delivery_fee_centavos: number;
  commission_centavos: number;
};

/** Pilot overview from the real tables — service role, admin-gated. */
export async function fetchDashboardSummary(): Promise<DashboardSummary> {
  await assertAdmin();
  const supabase = createServiceClient();
  const since = new Date(
    Date.now() - DASHBOARD_WINDOW_DAYS * 24 * 60 * 60 * 1000,
  ).toISOString();

  const [errandsResult, settlementsResult, onlineResult, kycResult] = await Promise.all([
    supabase
      .from("errands")
      .select("status, delivery_fee_centavos")
      .gte("created_at", since),
    supabase
      .from("errand_settlements")
      .select("goods_centavos, delivery_fee_centavos, commission_centavos")
      .gte("created_at", since),
    supabase
      .from("rider_presence")
      .select("*", { count: "exact", head: true })
      .eq("online", true),
    supabase
      .from("rider_profiles")
      .select("*", { count: "exact", head: true })
      .in("kyc_status", ["pending", "resubmit"]),
  ]);

  const firstError =
    errandsResult.error ?? settlementsResult.error ?? onlineResult.error ?? kycResult.error;
  if (firstError) {
    throw new Error(firstError.message);
  }

  const byStatus: Record<string, number> = {};
  let deliveryFeesCentavos = 0;
  const errands = (errandsResult.data ?? []) as ErrandDbRow[];

  for (const row of errands) {
    byStatus[row.status] = (byStatus[row.status] ?? 0) + 1;
    deliveryFeesCentavos += Number(row.delivery_fee_centavos ?? 0);
  }

  let commissionCentavos = 0;
  let goodsCentavos = 0;
  for (const row of (settlementsResult.data ?? []) as SettlementDbRow[]) {
    commissionCentavos += Number(row.commission_centavos ?? 0);
    goodsCentavos += Number(row.goods_centavos ?? 0);
  }

  const active = ACTIVE_ERRAND_STATUSES.reduce(
    (sum, status) => sum + (byStatus[status] ?? 0),
    0,
  );

  return {
    windowDays: DASHBOARD_WINDOW_DAYS,
    errandCount: errands.length,
    byStatus,
    active,
    delivered: byStatus.delivered ?? 0,
    cancelled: byStatus.cancelled ?? 0,
    deliveryFeesCentavos,
    commissionCentavos,
    goodsCentavos,
    onlineRiders: onlineResult.count ?? 0,
    pendingKyc: kycResult.count ?? 0,
  };
}
