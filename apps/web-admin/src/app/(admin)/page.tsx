import { ChartLine } from "lucide-react";
import { Suspense } from "react";

import { AdminHeader, AdminHeaderStats } from "@/components/admin/header";
import {
  DASHBOARD_INITIAL_STATS,
  FleetQueueCard,
  LatestErrandsCard,
  TopupsTile,
  dashboardStatsOf,
} from "@/components/dashboard/dashboard-cards";
import { ErrandsPerDayChart } from "@/components/dashboard/errands-per-day-chart";
import { MoneyOverviewChart } from "@/components/dashboard/money-overview-chart";
import { StatusDistribution } from "@/components/dashboard/status-distribution";
import { Card, CardTitle } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { fetchDashboardSummary, fetchTopupsDashboard, type DashboardSummary, type TopupsDashboard } from "@/lib/admin/dashboard";
import { fetchRecentErrands, type ErrandListRow } from "@/lib/admin/errands";
import { fetchFinanceDays, fetchFinanceMonths } from "@/lib/admin/finance";
import { manilaDate, manilaMonth } from "@/lib/admin/promo-rows";
import { friendlyAdminError } from "@/lib/friendly-error";

export const dynamic = "force-dynamic";

type Settled<T> = { ok: true; value: T } | { ok: false; reason: unknown };

function settle<T>(promise: Promise<T>): Promise<Settled<T>> {
  return promise.then(
    (value): Settled<T> => ({ ok: true, value }),
    (reason: unknown): Settled<T> => ({ ok: false, reason }),
  );
}

async function DashboardStats({ promise }: { promise: Promise<Settled<DashboardSummary>> }) {
  const result = await promise;
  if (!result.ok) {
    return (
      <Notice tone="danger" title="Couldn't load the dashboard" className="mb-4">
        {friendlyAdminError(result.reason, "We couldn't load the dashboard. Refresh the page to try again.")}
      </Notice>
    );
  }
  return <AdminHeaderStats stats={dashboardStatsOf(result.value)} />;
}

async function DashboardErrandsChart({ promise }: { promise: Promise<Settled<DashboardSummary>> }) {
  const result = await promise;
  if (!result.ok) {
    return (
      <ErrandsPerDayChart
        data={[]}
        error={friendlyAdminError(result.reason, "We couldn't load the last 7 days' errands. Refresh the page to try again.")}
        className="xl:col-span-2"
      />
    );
  }
  return (
    <ErrandsPerDayChart
      data={result.value.perDay}
      windowDays={result.value.windowDays}
      className="xl:col-span-2"
    />
  );
}

async function DashboardFleetQueue({ promise }: { promise: Promise<Settled<DashboardSummary>> }) {
  const result = await promise;
  if (!result.ok) {
    return (
      <FleetQueueCard
        error={friendlyAdminError(result.reason, "We couldn't load the live queues. Refresh the page to try again.")}
      />
    );
  }
  return <FleetQueueCard summary={result.value} />;
}

async function DashboardMoneyChart({
  monthsPromise,
  daysPromise,
}: {
  monthsPromise: Promise<Settled<Awaited<ReturnType<typeof fetchFinanceMonths>>>>;
  daysPromise: Promise<Settled<Awaited<ReturnType<typeof fetchFinanceDays>>>>;
}) {
  const [money, moneyDays] = await Promise.all([monthsPromise, daysPromise]);
  if (!money.ok) {
    return (
      <Card className="mt-4">
        <CardTitle icon={ChartLine}>Income and expenses</CardTitle>
        <Notice tone="warning" className="mt-3">
          {friendlyAdminError(money.reason, "We couldn't load income and expenses. Refresh the page to try again.")}
        </Notice>
      </Card>
    );
  }
  return (
    <MoneyOverviewChart
      months={money.value}
      days={moneyDays.ok ? moneyDays.value : null}
      className="mt-4"
    />
  );
}

async function DashboardStatusMix({ promise }: { promise: Promise<Settled<DashboardSummary>> }) {
  const result = await promise;
  if (!result.ok) {
    return (
      <StatusDistribution
        byStatus={{}}
        total={0}
        error={friendlyAdminError(result.reason, "We couldn't load the last 7 days' errands. Refresh the page to try again.")}
      />
    );
  }
  return (
    <StatusDistribution
      byStatus={result.value.byStatus}
      total={result.value.errandCount}
      windowDays={result.value.windowDays}
    />
  );
}

async function DashboardTopups({ promise }: { promise: Promise<Settled<TopupsDashboard>> }) {
  const result = await promise;
  if (!result.ok) {
    return (
      <TopupsTile
        data={null}
        error={friendlyAdminError(result.reason, "We couldn't load today's top-ups. Refresh the page to try again.")}
      />
    );
  }
  return <TopupsTile data={result.value} error={null} />;
}

async function DashboardLatestErrands({ promise }: { promise: Promise<Settled<ErrandListRow[]>> }) {
  const result = await promise;
  if (!result.ok) {
    return (
      <LatestErrandsCard
        error={friendlyAdminError(result.reason, "We couldn't load the latest errands. Refresh the page to try again.")}
      />
    );
  }
  return <LatestErrandsCard rows={result.value} />;
}

/** Holds the splash after sign-in until every read is back; the cards' own loading state shows no skeleton to look for. */
async function AllLoaded({ reads }: { reads: Promise<unknown>[] }) {
  await Promise.all(reads);
  return null;
}

export default function DashboardPage() {
  // Start every read immediately; each section renders its real component at once and updates when its read finishes.
  const summaryP = settle(fetchDashboardSummary());
  const recentP = settle(fetchRecentErrands(10));
  const creditP = settle(fetchTopupsDashboard());
  const moneyP = settle(fetchFinanceMonths(manilaMonth(), 24));
  const moneyDaysP = settle(fetchFinanceDays(manilaDate(), 60));

  return (
    <>
      <AdminHeader section="Dashboard" title="Operations overview" />
      <Suspense fallback={<span hidden data-page-loading />}>
        <AllLoaded reads={[summaryP, recentP, creditP, moneyP, moneyDaysP]} />
      </Suspense>

      <Suspense fallback={<AdminHeaderStats stats={DASHBOARD_INITIAL_STATS} />}>
        <DashboardStats promise={summaryP} />
      </Suspense>

      <div className="grid gap-4 xl:grid-cols-3">
        <Suspense fallback={<ErrandsPerDayChart data={[]} loading windowDays={7} className="xl:col-span-2" />}>
          <DashboardErrandsChart promise={summaryP} />
        </Suspense>
        <Suspense fallback={<FleetQueueCard />}>
          <DashboardFleetQueue promise={summaryP} />
        </Suspense>
      </div>

      <Suspense fallback={<MoneyOverviewChart months={[]} loading className="mt-4" />}>
        <DashboardMoneyChart monthsPromise={moneyP} daysPromise={moneyDaysP} />
      </Suspense>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Suspense fallback={<StatusDistribution byStatus={{}} total={0} loading />}>
          <DashboardStatusMix promise={summaryP} />
        </Suspense>
        <Suspense fallback={<TopupsTile data={null} error={null} loading />}>
          <DashboardTopups promise={creditP} />
        </Suspense>
      </div>

      <Suspense fallback={<LatestErrandsCard loading />}>
        <DashboardLatestErrands promise={recentP} />
      </Suspense>
    </>
  );
}
