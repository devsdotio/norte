import { PHASE1_BOGO } from "@norte/shared";
import {
  ArrowRight,
  Bike,
  ChevronRight,
  CircleCheck,
  ClipboardList,
  CreditCard,
  HandCoins,
  Hourglass,
  ListChecks,
  Percent,
  ShieldCheck,
  Truck,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";

import { AdminHeader, AdminHeaderStats, type HeaderStat } from "@/components/admin/header";
import { peso, when } from "@/components/credit/money";
import { ErrandsPerDayChart } from "@/components/dashboard/errands-per-day-chart";
import { MoneyOverviewChart } from "@/components/dashboard/money-overview-chart";
import { StatusDistribution } from "@/components/dashboard/status-distribution";
import { ErrandsTable } from "@/components/errands/errands-table";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { TableCard, TableFrame, tableBody, tableHead } from "@/components/ui/table";
import type { DashboardSummary, TopupsDashboard } from "@/lib/admin/dashboard";
import type { ErrandListRow } from "@/lib/admin/errands";
import { cn } from "@/lib/utils";

/*
 * Shared Dashboard cards rendered immediately with "—" placeholders while data
 * streams in, so the user sees the real Dashboard instead of gray skeletons.
 * Client-safe: uses `import type` only for server-layer shapes.
 */

export const DASHBOARD_INITIAL_STATS: HeaderStat[] = [
  { label: "Errands", icon: ClipboardList, value: "—", note: "last 7 days" },
  { label: "Delivered", icon: CircleCheck, value: "—", note: "—" },
  { label: "Delivery fees", icon: Truck, value: "—", note: "collected on delivered errands" },
  {
    label: `Commission (${Math.round(PHASE1_BOGO.commissionRateOnDelivery * 100)}%)`,
    icon: Percent,
    value: "—",
    note: "of delivery fees",
  },
];

export function dashboardStatsOf(summary: DashboardSummary): HeaderStat[] {
  const windowLabel = `last ${summary.windowDays} days`;
  return [
    { label: "Errands", icon: ClipboardList, value: String(summary.errandCount), note: windowLabel },
    { label: "Delivered", icon: CircleCheck, value: String(summary.delivered), note: `${summary.cancelled} cancelled` },
    {
      label: "Delivery fees",
      icon: Truck,
      value: peso(summary.deliveryFeesCentavos),
      note: `collected on ${summary.settledCount} delivered errands`,
    },
    {
      label: `Commission (${Math.round(PHASE1_BOGO.commissionRateOnDelivery * 100)}%)`,
      icon: Percent,
      value: peso(summary.commissionCentavos),
      note: `of delivery fees; goods were ${peso(summary.goodsCentavos)}`,
    },
  ];
}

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
  value: number | null;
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
        <span className="text-section tabular-nums text-ink">{value == null ? "—" : value}</span>
        <ChevronRight
          aria-hidden
          className="h-4 w-4 text-ink-subtle transition-transform duration-fast group-hover:translate-x-0.5"
        />
      </Link>
    </li>
  );
}

/** Live queue card; shows "—" until `summary` arrives. */
export function FleetQueueCard({
  summary,
  error,
  className,
}: {
  summary?: DashboardSummary | null;
  error?: string | null;
  className?: string;
}) {
  const awaiting = summary
    ? (summary.byStatus.awaiting_rider ?? 0) + (summary.byStatus.awaiting_confirm ?? 0)
    : null;

  return (
    <Card className={className}>
      <CardTitle icon={ListChecks}>Fleet &amp; queue</CardTitle>
      <p className="mt-0.5 text-xs text-ink-muted">Right now. Open one to act on it.</p>
      {error ? (
        <Notice tone="danger" title="Couldn't load queues" className="mt-3">
          {error}
        </Notice>
      ) : (
        <ul className="-mx-2 mt-3 grid gap-0.5">
          <QueueItem href="/riders" icon={Bike} label="Online riders" value={summary ? summary.onlineRiders : null} />
          <QueueItem href="/errands" icon={ClipboardList} label="Active errands" value={summary ? summary.active : null} />
          <QueueItem
            href="/errands"
            icon={Hourglass}
            label="Awaiting rider or confirm"
            value={awaiting}
            hot={awaiting != null && awaiting > 0}
          />
          <QueueItem
            href="/kyc"
            icon={ShieldCheck}
            label="KYC pending / resubmit"
            value={summary ? summary.pendingKyc : null}
            hot={summary != null && summary.pendingKyc > 0}
          />
        </ul>
      )}
      <p className="mt-3 text-xs text-ink-muted">
        Active counts every errand from the request until it&apos;s delivered or cancelled.
      </p>
    </Card>
  );
}

/** F6.3 — credit bought today (Bogo day) and the last daily PayMongo reconciliation. */
export function TopupsTile({
  data,
  error,
  loading = false,
}: {
  data: TopupsDashboard | null;
  error: string | null;
  loading?: boolean;
}) {
  const run = data?.lastDailyRun ?? null;
  return (
    <Card>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <CardTitle icon={Wallet}>Top-ups today</CardTitle>
          <p className="mt-0.5 text-xs text-ink-muted">Bogo time. PayMongo&apos;s fees are Norte&apos;s cost.</p>
        </div>
        <Link href="/topups" className="text-sm font-semibold text-info-ink hover:underline">
          Top-ups
        </Link>
      </div>
      {!loading && (error || !data) ? (
        <Notice tone="danger" title="Couldn't load today's top-ups" className="mt-3">
          {error ?? "Refresh the page to try again."}
        </Notice>
      ) : (
        <div className="mt-4 grid gap-4">
          <dl className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl bg-surface-lavender p-3">
              <dt className="flex items-center gap-1.5 text-xs font-semibold text-ink"><HandCoins aria-hidden className="h-4 w-4 text-info" />Manual GCash</dt>
              <dd className="mt-1 text-title tabular-nums text-ink">
                {loading || !data ? "—" : peso(data.today.manualCentavos)}
              </dd>
              <dd className="text-xs text-ink-muted">
                {loading || !data
                  ? "top-ups approved"
                  : `${data.today.manualCount} top-up${data.today.manualCount === 1 ? "" : "s"} approved`}
              </dd>
            </div>
            <div className="rounded-xl bg-surface-lavender p-3">
              <dt className="flex items-center gap-1.5 text-xs font-semibold text-ink"><CreditCard aria-hidden className="h-4 w-4 text-info" />PayMongo</dt>
              <dd className="mt-1 text-title tabular-nums text-ink">
                {loading || !data ? "—" : peso(data.today.onlineCentavos)}
              </dd>
              <dd className="text-xs text-ink-muted">
                {loading || !data
                  ? "payments · fees recorded next day"
                  : `${data.today.onlineCount} payment${data.today.onlineCount === 1 ? "" : "s"} · fees ${peso(data.today.onlineFeesCentavos)}, recorded the next day`}
              </dd>
            </div>
          </dl>
          <div className="text-sm text-ink">
            <span className="font-semibold">Last daily check</span>
            {loading || !data ? (
              <span className="block text-xs text-ink-muted">—</span>
            ) : !run ? (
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

const LATEST_COLUMNS = ["Errand", "Status", "Customer", "Rider", "Goods budget", "Delivery fee", ""];

/** Latest errands card; renders the real table frame with calm "—" rows while loading. */
export function LatestErrandsCard({
  rows,
  error,
  loading = false,
}: {
  rows?: ErrandListRow[] | null;
  error?: string | null;
  loading?: boolean;
}) {
  return (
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
      {loading ? (
        <TableFrame minWidth={980} label="Errands">
          <thead className={tableHead}>
            <tr>
              {LATEST_COLUMNS.map((column, i) => (
                <th key={column || `actions-${i}`}>{column ? column : <span className="sr-only">Actions</span>}</th>
              ))}
            </tr>
          </thead>
          <tbody className={tableBody}>
            {Array.from({ length: 5 }, (_, r) => (
              <tr key={r}>
                {LATEST_COLUMNS.map((column, c) => (
                  <td key={column || `actions-${c}`} className="text-ink-subtle">
                    {c < LATEST_COLUMNS.length - 1 ? "—" : null}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </TableFrame>
      ) : error ? (
        <Notice tone="danger" title="Couldn't load the latest errands" className="mx-5 mb-5">
          {error}
        </Notice>
      ) : (
        <ErrandsTable rows={rows ?? []} />
      )}
    </TableCard>
  );
}

/** Real Dashboard components in their calm initial state (used when navigating to `/` before data arrives). */
export function DashboardPlaceholder() {
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">Loading the dashboard…</span>
      <AdminHeader section="Dashboard" title="Operations overview" />
      <AdminHeaderStats stats={DASHBOARD_INITIAL_STATS} />

      <div className="grid gap-4 xl:grid-cols-3">
        <ErrandsPerDayChart data={[]} loading windowDays={7} className="xl:col-span-2" />
        <FleetQueueCard />
      </div>

      <MoneyOverviewChart months={[]} loading className="mt-4" />

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <StatusDistribution byStatus={{}} total={0} loading />
        <TopupsTile data={null} error={null} loading />
      </div>

      <LatestErrandsCard loading />
    </div>
  );
}
