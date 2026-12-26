import { PHASE1_BOGO } from "@norte/shared";
import Link from "next/link";
import {
  ArrowRight,
  Bike,
  ChartLine,
  ChevronRight,
  CircleCheck,
  ClipboardList,
  CreditCard,
  HandCoins,
  Hourglass,
  ListChecks,
  type LucideIcon,
  Percent,
  ShieldCheck,
  Truck,
  Wallet,
} from "lucide-react";

import { AdminHeader } from "@/components/admin/header";
import { peso, when } from "@/components/credit/money";
import { ErrandsPerDayChart } from "@/components/dashboard/errands-per-day-chart";
import { MoneyOverviewChart } from "@/components/dashboard/money-overview-chart";
import { StatusDistribution } from "@/components/dashboard/status-distribution";
import { ErrandsTable } from "@/components/errands/errands-table";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { TableCard } from "@/components/ui/table";
import {
  fetchDashboardSummary,
  fetchTopupsDashboard,
  type DashboardSummary,
  type TopupsDashboard,
} from "@/lib/admin/dashboard";
import { fetchRecentErrands, type ErrandListRow } from "@/lib/admin/errands";
import { fetchFinanceMonths } from "@/lib/admin/finance";
import { manilaMonth } from "@/lib/admin/promo-rows";
import { friendlyAdminError } from "@/lib/friendly-error";
import { cn } from "@/lib/utils";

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
            "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
            hot ? "bg-accent text-accent-fg" : "bg-info-soft text-info-ink",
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

/** F6.3 — credit bought today (Bogo day) and the last daily Xendit reconciliation. */
function TopupsTile({ data, error }: { data: TopupsDashboard | null; error: string | null }) {
  const run = data?.lastDailyRun ?? null;
  return (
    <Card>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <CardTitle icon={Wallet}>Top-ups today</CardTitle>
          <p className="mt-0.5 text-xs text-ink-muted">Bogo time. Xendit&apos;s fees are Norte&apos;s cost.</p>
        </div>
        <Link href="/topups" className="text-sm font-semibold text-info-ink hover:underline">
          Top-ups
        </Link>
      </div>
      {error || !data ? (
        <Notice tone="danger" title="Couldn't load today's top-ups" className="mt-3">
          {error ?? "Refresh the page to try again."}
        </Notice>
      ) : (
        <div className="mt-4 grid gap-4">
          <dl className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl bg-surface-lavender p-3">
              <dt className="flex items-center gap-1.5 text-xs font-semibold text-ink"><HandCoins aria-hidden className="h-4 w-4 text-info" />Manual GCash</dt>
              <dd className="mt-1 text-title tabular-nums text-ink">{peso(data.today.manualCentavos)}</dd>
              <dd className="text-xs text-ink-muted">
                {data.today.manualCount} top-up{data.today.manualCount === 1 ? "" : "s"} approved
              </dd>
            </div>
            <div className="rounded-xl bg-surface-lavender p-3">
              <dt className="flex items-center gap-1.5 text-xs font-semibold text-ink"><CreditCard aria-hidden className="h-4 w-4 text-info" />Xendit</dt>
              <dd className="mt-1 text-title tabular-nums text-ink">{peso(data.today.xenditCentavos)}</dd>
              <dd className="text-xs text-ink-muted">
                {data.today.xenditCount} payment{data.today.xenditCount === 1 ? "" : "s"} · fees{" "}
                {peso(data.today.xenditFeesCentavos)}, recorded the next day
              </dd>
            </div>
          </dl>
          <div className="text-sm text-ink">
            <span className="font-semibold">Last daily check</span>
            {!run ? (
              <span className="block text-xs text-ink-muted">Hasn&apos;t run yet.</span>
            ) : (
              <span className="block text-xs text-ink-muted">
                {run.finishedAt ? `Finished ${when(run.finishedAt)}` : `Started ${when(run.startedAt)}, not finished`}
                {" · "}
                {run.checked} checked ·{" "}
                <Badge tone={run.mismatches > 0 ? "danger" : "success"}>
                  {run.mismatches} mismatch{run.mismatches === 1 ? "" : "es"}
                </Badge>
                {run.error ? <span className="block text-danger">Error: {run.error}</span> : null}
              </span>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}

export default async function DashboardPage() {
  let summary: DashboardSummary | null = null;
  let recent: ErrandListRow[] = [];
  let loadError: string | null = null;
  let topups: TopupsDashboard | null = null;
  let topupsError: string | null = null;

  // Top-ups and money read separately: either failing doesn't hide the rest of the dashboard.
  const [main, credit, money] = await Promise.allSettled([
    Promise.all([fetchDashboardSummary(), fetchRecentErrands(10)]),
    fetchTopupsDashboard(),
    fetchFinanceMonths(manilaMonth(), 12),
  ]);
  if (main.status === "fulfilled") {
    [summary, recent] = main.value;
  } else {
    loadError = friendlyAdminError(main.reason, "We couldn't load the dashboard. Refresh the page to try again.");
  }
  if (credit.status === "fulfilled") {
    topups = credit.value;
  } else {
    topupsError = friendlyAdminError(credit.reason, "We couldn't load today's top-ups. Refresh the page to try again.");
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
          { label: "Errands", icon: ClipboardList, value: String(summary.errandCount), note: windowLabel },
          { label: "Delivered", icon: CircleCheck, value: String(summary.delivered), note: `${summary.cancelled} cancelled` },
          {
            label: "Delivery fees", icon: Truck,
            value: peso(summary.deliveryFeesCentavos),
            note: `collected on ${summary.settledCount} delivered errands`,
          },
          {
            label: `Commission (${Math.round(PHASE1_BOGO.commissionRateOnDelivery * 100)}%)`,
            icon: Percent,
            value: peso(summary.commissionCentavos),
            note: `of delivery fees; goods were ${peso(summary.goodsCentavos)}`,
          },
        ]}
      />

      <div className="grid gap-4 xl:grid-cols-3">
        <ErrandsPerDayChart data={summary.perDay} className="animate-rise-in stagger-2 xl:col-span-2" />
        <Card className="animate-rise-in stagger-3">
          <CardTitle icon={ListChecks}>Fleet &amp; queue</CardTitle>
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
          <p className="mt-3 text-xs text-ink-muted">
            Active counts every errand from the request until it&apos;s delivered or cancelled.
          </p>
        </Card>
      </div>

      {money.status === "fulfilled" ? (
        <MoneyOverviewChart months={money.value} className="mt-4 animate-rise-in stagger-4" />
      ) : (
        <Card className="mt-4">
          <CardTitle icon={ChartLine}>Income and expenses</CardTitle>
          <Notice tone="warning" className="mt-3">
            {friendlyAdminError(money.reason, "We couldn't load income and expenses. Refresh the page to try again.")}
          </Notice>
        </Card>
      )}

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <StatusDistribution byStatus={summary.byStatus} total={summary.errandCount} windowDays={summary.windowDays} />
        <TopupsTile data={topups} error={topupsError} />
      </div>

      <TableCard
        className="mt-4"
        icon={ClipboardList}
        title="Latest errands"
        description="The 10 most recent requests."
        actions={
          <Link href="/errands" className={buttonClass("outline", "sm")}>
            All errands
            <ArrowRight aria-hidden />
          </Link>
        }
      >
        <ErrandsTable rows={recent} />
      </TableCard>
    </>
  );
}
