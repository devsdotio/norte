import { RIDER_LOCATION_FRESH_MS } from "@norte/shared";

import { assertAdmin } from "@/lib/admin/session";
import { createServiceClient } from "@/lib/supabase/server";

import { errandsPerDay, manilaDayStart, type ErrandsPerDay } from "./dashboard-series";
import { topupsToday, type TopupTodayDbRow, type TopupsToday } from "./topups-today";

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
  /** Delivery fees collected on errands settled in the window. */
  deliveryFeesCentavos: number;
  settledCount: number;
  commissionCentavos: number;
  goodsCentavos: number;
  onlineRiders: number;
  pendingKyc: number;
  /** Errands created per Manila day and kind, oldest first, one entry per day. */
  perDay: ErrandsPerDay[];
};

type ErrandDbRow = { status: string; kind: string; created_at: string };
type SettlementDbRow = {
  goods_centavos: number;
  delivery_fee_centavos: number;
  commission_centavos: number;
};

/** PostgREST returns at most 1,000 rows a request: read a window in pages so no total is cut short. */
const PAGE_ROWS = 1000;
async function allRows<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_ROWS) {
    const { data, error } = await page(from, from + PAGE_ROWS - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_ROWS) return rows;
  }
}

/** Pilot overview from the real tables — service role, admin-gated. */
export async function fetchDashboardSummary(): Promise<DashboardSummary> {
  await assertAdmin();
  const supabase = createServiceClient();
  const now = new Date();
  // The last 7 Bogo calendar days, today included, so the totals and the
  // per-day chart count the same errands.
  const since = manilaDayStart(now, DASHBOARD_WINDOW_DAYS - 1).toISOString();

  const [errands, settlements, onlineResult, kycResult] = await Promise.all([
    allRows<ErrandDbRow>((from, to) =>
      supabase
        .from("errands")
        .select("status, kind, created_at")
        .gte("created_at", since)
        .order("created_at")
        .order("id")
        .range(from, to),
    ),
    allRows<SettlementDbRow>((from, to) =>
      supabase
        .from("errand_settlements")
        .select("goods_centavos, delivery_fee_centavos, commission_centavos")
        .gte("created_at", since)
        .order("created_at")
        .order("errand_id")
        .range(from, to),
    ),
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

  const firstError = onlineResult.error ?? kycResult.error;
  if (firstError) {
    throw new Error(firstError.message);
  }

  const byStatus: Record<string, number> = {};
  for (const row of errands) {
    byStatus[row.status] = (byStatus[row.status] ?? 0) + 1;
  }

  // Fees, commission and goods all come from settlements (delivered errands), so the three totals agree
  // (audit 2026-12-21: fees used to include cancelled and unfinished errands).
  let deliveryFeesCentavos = 0;
  let commissionCentavos = 0;
  let goodsCentavos = 0;
  for (const row of settlements) {
    deliveryFeesCentavos += Number(row.delivery_fee_centavos ?? 0);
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
    settledCount: settlements.length,
    commissionCentavos,
    goodsCentavos,
    onlineRiders: onlineResult.count ?? 0,
    pendingKyc: kycResult.count ?? 0,
    perDay: errandsPerDay(errands, now, DASHBOARD_WINDOW_DAYS),
  };
}

export type ReconciliationRunSummary = {
  startedAt: string;
  finishedAt: string | null;
  checked: number;
  mismatches: number;
  error: string | null;
};

export type TopupsDashboard = {
  today: TopupsToday;
  /** The last daily Xendit reconciliation, or null if none has run. */
  lastDailyRun: ReconciliationRunSummary | null;
};

const TOPUP_TODAY_SELECT = "method, status, amount_centavos, paid_amount_centavos, fee_centavos, paid_at, reviewed_at";

/** F6.3 — credit bought today (Manila day) and the last daily reconciliation. Service role, admin-gated. */
export async function fetchTopupsDashboard(): Promise<TopupsDashboard> {
  await assertAdmin();
  const supabase = createServiceClient();
  const now = new Date();
  const since = manilaDayStart(now, 0).toISOString();

  const [xendit, manual, runResult] = await Promise.all([
    allRows<TopupTodayDbRow>((from, to) =>
      supabase
        .from("rider_credit_topups")
        .select(TOPUP_TODAY_SELECT)
        .eq("method", "xendit")
        .eq("status", "approved")
        .gte("paid_at", since)
        .order("paid_at")
        .order("id")
        .range(from, to),
    ),
    allRows<TopupTodayDbRow>((from, to) =>
      supabase
        .from("rider_credit_topups")
        .select(TOPUP_TODAY_SELECT)
        .eq("method", "gcash_manual")
        .eq("status", "approved")
        .gte("reviewed_at", since)
        .order("reviewed_at")
        .order("id")
        .range(from, to),
    ),
    supabase
      .from("xendit_reconciliation_runs")
      .select("started_at, finished_at, checked, mismatches, error")
      .eq("kind", "daily")
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  if (runResult.error) {
    throw new Error(runResult.error.message);
  }
  const run = runResult.data;
  return {
    today: topupsToday([...xendit, ...manual], now),
    lastDailyRun: run
      ? {
          startedAt: run.started_at,
          finishedAt: run.finished_at,
          checked: Number(run.checked),
          mismatches: Number(run.mismatches),
          error: run.error,
        }
      : null,
  };
}
