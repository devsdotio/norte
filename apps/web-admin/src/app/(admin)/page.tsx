import { PHASE1_BOGO, centavosToPhp } from "@norte/shared";
import Link from "next/link";
import { Bike, ChevronRight, ClipboardList, Hourglass, ShieldCheck, type LucideIcon } from "lucide-react";

import { AdminHeader } from "@/components/admin/header";
import { ErrandsPerDayChart } from "@/components/dashboard/errands-per-day-chart";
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
import { friendlyAdminError } from "@/lib/friendly-error";
import { cn } from "@/lib/utils";

function peso(centavos: number): string {
  return `₱${centavosToPhp(centavos).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/** One live queue number, linking to the page where it's handled. */
function QueueItem({
  href,
  icon: Icon,
  label,
  value,
  hot,
}: {
  href: string;
  icon: LucideIcon;
  label: string;
  value: number;
  /** Something is waiting on ops: the icon well turns coral. */
  hot?: boolean;
}) {
  return (
    <li>
      <Link
        href={href}
        className="group flex min-h-touch items-center gap-3 rounded-2xl px-2 py-2 transition-colors duration-fast hover:bg-surface-muted"
      >
        <span
          className={cn(
            "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl shadow-chip",
            hot ? "bg-accent bg-sheen-coral text-accent-fg" : "bg-surface-card bg-sheen-light text-info",
          )}
        >
          <Icon aria-hidden className="h-[18px] w-[18px]" />
        </span>
        <span className="flex-1 text-sm text-ink-muted group-hover:text-ink">{label}</span>
        <span className="text-section tabular-nums text-ink">{value}</span>
        <ChevronRight aria-hidden className="h-4 w-4 text-ink-subtle transition-transform duration-fast group-hover:translate-x-0.5" />
      </Link>
    </li>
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
    loadError = friendlyAdminError(e, "We couldn't load the dashboard. Refresh the page to try again.");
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
      <AdminHeader
        section="Dashboard"
        title="Operations overview"
        stats={[
          { label: "Errands", value: String(summary.errandCount), note: windowLabel },
          { label: "Delivered", value: String(summary.delivered), note: `${summary.cancelled} cancelled` },
          {
            label: "Delivery fees",
            value: peso(summary.deliveryFeesCentavos),
            note: `collected on ${summary.settledCount} delivered errands`,
          },
          {
            label: `Commission (${Math.round(PHASE1_BOGO.commissionRateOnDelivery * 100)}%)`,
            value: peso(summary.commissionCentavos),
            note: `of delivery fees on settled errands (goods ${peso(summary.goodsCentavos)})`,
            tone: "accent",
          },
        ]}
      />

      <div className="grid gap-4 xl:grid-cols-3">
        <ErrandsPerDayChart data={summary.perDay} className="animate-rise-in stagger-2 xl:col-span-2" />
        <StatusDistribution
          byStatus={summary.byStatus}
          total={summary.errandCount}
          windowDays={summary.windowDays}
          className="animate-rise-in stagger-3"
        />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card className="animate-rise-in stagger-4">
          <CardTitle>Fleet &amp; queue</CardTitle>
          <p className="mt-0.5 text-xs text-ink-muted">Right now. Open one to act on it.</p>
          <ul className="-mx-2 mt-3 grid gap-0.5">
            <QueueItem href="/riders" icon={Bike} label="Online riders" value={summary.onlineRiders} />
            <QueueItem href="/errands" icon={ClipboardList} label="Active errands" value={summary.active} />
            <QueueItem
              href="/errands"
              icon={Hourglass}
              label="Awaiting rider or confirm"
              value={awaiting}
              hot={awaiting > 0}
            />
            <QueueItem
              href="/kyc"
              icon={ShieldCheck}
              label="KYC pending / resubmit"
              value={summary.pendingKyc}
              hot={summary.pendingKyc > 0}
            />
          </ul>
          <p className="mt-3 text-xs text-ink-subtle">
            Active = {ACTIVE_ERRAND_STATUSES.join(", ")}.
          </p>
        </Card>

        <PilotCtaBanner className="animate-rise-in stagger-5 xl:col-span-2" />
      </div>

      <Card className="mt-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <CardTitle>Latest errands</CardTitle>
            <p className="mt-0.5 text-xs text-ink-muted">The 10 most recent requests.</p>
          </div>
          <Link href="/errands" className="text-sm font-semibold text-info-ink hover:underline">
            All errands
          </Link>
        </div>
        <ErrandsTable rows={recent} />
      </Card>
    </>
  );
}
