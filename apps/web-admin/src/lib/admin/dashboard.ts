import { RIDER_LOCATION_FRESH_MS } from "@norte/shared";

import { assertAdmin } from "@/lib/admin/session";
import { createServiceClient } from "@/lib/supabase/server";

import { errandsPerDay, manilaDayStart, type ErrandsPerDay } from "./dashboard-series";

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
  /** Errands created per Manila day and kind, oldest first, one entry per day. */
  perDay: ErrandsPerDay[];
};

type ErrandDbRow = { status: string; kind: string; created_at: string; delivery_fee_centavos: number };
type SettlementDbRow = {
  goods_centavos: number;
  delivery_fee_centavos: number;
  commission_centavos: number;
};

/** Pilot overview from the real tables — service role, admin-gated. */
export async function fetchDashboardSummary(): Promise<DashboardSummary> {
  await assertAdmin();
  const supabase = createServiceClient();
  const now = new Date();
  // The last 7 Bogo calendar days, today included, so the totals and the
  // per-day chart count the same errands.
  const since = manilaDayStart(now, DASHBOARD_WINDOW_DAYS - 1).toISOString();

  const [errandsResult, settlementsResult, onlineResult, kycResult] = await Promise.all([
    supabase
      .from("errands")
      .select("status, kind, created_at, delivery_fee_centavos")
      .gte("created_at", since),
    supabase
      .from("errand_settlements")
      .select("goods_centavos, delivery_fee_centavos, commission_centavos")
      .gte("created_at", since),
    supabase
      .from("rider_presence")
      .select("*", { count: "exact", head: true })
      .eq("online", true)
      // As matching does (ADR-032): online only with a location under 5 minutes old.
      .gt("last_location_at", new Date(now.getTime() - RIDER_LOCATION_FRESH_MS).toISOString()),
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
    perDay: errandsPerDay(errands, now, DASHBOARD_WINDOW_DAYS),
  };
}
