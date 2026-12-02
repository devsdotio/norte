import { PHASE1_BOGO, centavosToPhp } from "@norte/shared";

import { AdminHeader } from "@/components/admin/header";
import { PilotCtaBanner } from "@/components/dashboard/pilot-cta-banner";
import { StatusDistribution } from "@/components/dashboard/status-distribution";
import { ErrandsTable } from "@/components/errands/errands-table";
import { Card, CardTitle } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import {
  ACTIVE_ERRAND_STATUSES,
  fetchDashboardSummary,
  type DashboardSummary,
} from "@/lib/admin/dashboard";
import { fetchRecentErrands, type ErrandListRow } from "@/lib/admin/errands";

function peso(centavos: number): string {
  return `₱${centavosToPhp(centavos).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function StatCard({ label, value, note, index }: { label: string; value: string; note: string; index: number }) {
  return (
    <Card className={`animate-rise-in stagger-${index}`}>
      <p className="text-xs font-medium uppercase tracking-wide text-ink-muted">{label}</p>
      <p className="mt-2 font-display text-2xl font-bold tabular-nums text-ink">{value}</p>
      <p className="mt-1 text-xs text-ink-muted">{note}</p>
    </Card>
  );
}

export default async function DashboardPage() {
  let summary: DashboardSummary | null = null;
  let recent: ErrandListRow[] = [];
  let loadError: string | null = null;

  try {
    [summary, recent] = await Promise.all([
      fetchDashboardSummary(),
      fetchRecentErrands(10),
    ]);
  } catch (e) {
    loadError =
      e instanceof Error
        ? e.message
        : "Could not load dashboard data. Check SUPABASE_SERVICE_ROLE_KEY in .env.local.";
  }

  if (loadError || !summary) {
    return (
      <>
        <AdminHeader section="Dashboard" title="Operations overview" />
        <Notice tone="danger" title="Couldn't load the dashboard">
          {loadError ?? "Dashboard data unavailable."}
        </Notice>
      </>
    );
  }

  const awaiting =
    (summary.byStatus.awaiting_rider ?? 0) + (summary.byStatus.awaiting_confirm ?? 0);
  const windowLabel = `last ${summary.windowDays} days`;

  return (
    <>
      <AdminHeader section="Dashboard" title="Operations overview" />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard index={0} label="Errands" value={String(summary.errandCount)} note={windowLabel} />
        <StatCard
          index={1}
          label="Delivered"
          value={String(summary.delivered)}
          note={`${summary.cancelled} cancelled`}
        />
        <StatCard
          index={2}
          label="Delivery fees"
          value={peso(summary.deliveryFeesCentavos)}
          note={`booked on ${windowLabel} errands`}
        />
        <StatCard
          index={3}
          label={`Commission (${Math.round(PHASE1_BOGO.commissionRateOnDelivery * 100)}%)`}
          value={peso(summary.commissionCentavos)}
          note={`on ${peso(summary.goodsCentavos)} settled goods`}
        />
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <StatusDistribution byStatus={summary.byStatus} total={summary.errandCount} />

        <Card>
          <CardTitle className="mb-4">Fleet &amp; queue</CardTitle>
          <dl className="grid gap-3 text-sm">
            <div className="flex items-center justify-between">
              <dt className="text-ink-muted">Online riders</dt>
              <dd className="font-semibold text-ink">{summary.onlineRiders}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-ink-muted">Active errands</dt>
              <dd className="font-semibold text-ink">{summary.active}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-ink-muted">Awaiting rider or confirm</dt>
              <dd className="font-semibold text-ink">{awaiting}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-ink-muted">KYC pending / resubmit</dt>
              <dd className="font-semibold text-ink">{summary.pendingKyc}</dd>
            </div>
          </dl>
          <p className="mt-4 text-xs text-ink-muted">
            Active = {ACTIVE_ERRAND_STATUSES.join(", ")}.
          </p>
        </Card>
      </div>

      <Card className="mt-4">
        <CardTitle className="mb-1">Latest errands</CardTitle>
        <p className="mb-2 text-xs text-ink-muted">
          Newest 10 from <code>public.errands</code>.
        </p>
        <ErrandsTable rows={recent} />
      </Card>

      <div className="mt-4">
        <PilotCtaBanner />
      </div>
    </>
  );
}
