import { Card } from "@/components/ui/card";
import { HeaderSkeleton, ListPageSkeleton, Skeleton, TableCardSkeleton, TabsSkeleton } from "@/components/ui/skeleton";

/*
 * One skeleton per admin route, shown by PendingMain while a slow page loads.
 */

const ERRAND_COLUMNS = ["Errand", "Status", "Customer", "Rider", "Goods budget", "Delivery fee"];

/** Dashboard skeleton: header with four stat tiles, two chart cards, queue + banner, latest errands. */
export function DashboardSkeleton() {
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">Loading the dashboard…</span>
      <HeaderSkeleton section="Dashboard" title="Operations overview" stats={4} />
      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="mt-2 h-3 w-56" />
          <div className="mt-6 flex h-56 items-end gap-[6%] px-6">
            {[40, 65, 30, 80, 55, 70, 45].map((h, i) => (
              <Skeleton key={i} className="w-full rounded-md" style={{ height: `${h}%` }} />
            ))}
          </div>
        </Card>
        <Card>
          <Skeleton className="h-4 w-32" />
          <div className="mt-4 grid gap-3">
            {Array.from({ length: 4 }, (_, j) => (
              <div key={j} className="flex items-center gap-3">
                <Skeleton className="h-10 w-10 rounded-xl" />
                <Skeleton className="h-3.5 flex-1" />
                <Skeleton className="h-4 w-8" />
              </div>
            ))}
          </div>
        </Card>
      </div>
      <Card className="mt-4">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="mt-2 h-3 w-56" />
        <Skeleton className="mt-6 h-72 rounded-xl" />
      </Card>
      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card>
          <Skeleton className="h-4 w-32" />
          <div className="mt-6 grid gap-4">
            {[85, 60, 40, 25, 10].map((w, i) => (
              <div key={i} className="flex items-center gap-3">
                <Skeleton className="h-3 w-16" />
                <Skeleton className="h-4 rounded-md" style={{ width: `${w}%` }} />
              </div>
            ))}
          </div>
        </Card>
        <Skeleton className="min-h-40 rounded-2xl" />
      </div>
      <TableCardSkeleton className="mt-4" columns={ERRAND_COLUMNS} rows={5} />
    </div>
  );
}

export function KycSkeleton() {
  return (
    <ListPageSkeleton
      section="Trust"
      title="KYC queue"
      stats={3}
      columns={["Rider", "Vehicle", "ID", "Submitted", "Photos approved", "Status"]}
    />
  );
}

export function RidersSkeleton() {
  return (
    <ListPageSkeleton
      section="Fleet"
      title="Riders"
      stats={4}
      columns={["Rider", "Vehicle", "KYC", "Status", "Cash available", "Credit"]}
    />
  );
}

export function ErrandsSkeleton() {
  return (
    <ListPageSkeleton
      section="Operations"
      title="Errands"
      stats={3}
      tabs={6}
      columns={ERRAND_COLUMNS}
      rows={8}
    />
  );
}

export function CustomersSkeleton() {
  return (
    <ListPageSkeleton
      section="Operations"
      title="Customers"
      stats={3}
      columns={["Customer", "Joined", "Status", "Delivered", "No-shows", "Wrong pins"]}
    />
  );
}

export function ZonesSkeleton() {
  return (
    <ListPageSkeleton
      section="Setup"
      title="Zones & fares"
      stats={3}
      columns={["Zone", "Municipality", "Phase", "Enabled", "Fare"]}
      rows={2}
    />
  );
}

export function TopupsSkeleton() {
  return (
    <ListPageSkeleton
      section="Money"
      title="Top-ups"
      stats={3}
      tabs={4}
      columns={["Sent", "Rider", "Amount", "GCash reference"]}
    />
  );
}

/** Cards of label and value lines, two across. */
function DetailCards({ count }: { count: number }) {
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      {Array.from({ length: count }, (_, i) => (
        <Card key={i}>
          <Skeleton className="h-4 w-32" />
          <Skeleton className="mt-2 h-3 w-80 max-w-full" />
          <div className="mt-6 grid gap-5">
            {Array.from({ length: 3 }, (_, j) => (
              <div key={j} className="flex justify-between gap-6">
                <Skeleton className="h-3.5 w-36" />
                <Skeleton className="h-3.5 w-20" />
              </div>
            ))}
          </div>
        </Card>
      ))}
    </div>
  );
}

export function SettingsSkeleton() {
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">Loading settings…</span>
      <HeaderSkeleton section="Admin" title="Settings" />
      <DetailCards count={4} />
    </div>
  );
}

export function PromosSkeleton() {
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">Loading promos…</span>
      <HeaderSkeleton section="Money" title="Promos" stats={4} />
      <TabsSkeleton count={4} />
      <DetailCards count={2} />
    </div>
  );
}

export function MonitoringSkeleton() {
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">Loading monitoring…</span>
      <HeaderSkeleton section="Admin" title="Monitoring" stats={4} />
      {[0, 1].map((i) => (
        <TableCardSkeleton key={i} className="mb-4" columns={["Job", "Runs", "Last run", "Last 24 hours", "Status"]} rows={4} />
      ))}
    </div>
  );
}

export function FinanceSkeleton() {
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">Loading finance…</span>
      <HeaderSkeleton section="Money" title="Finance" stats={4} />
      <div className="grid grid-cols-1 gap-4">
        <Card>
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <div className="flex gap-1.5">
                {Array.from({ length: 4 }, (_, i) => (
                  <Skeleton key={i} className="h-6 w-20 rounded-lg" />
                ))}
              </div>
              <Skeleton className="mt-3 h-9 w-44 rounded-xl" />
              <Skeleton className="mt-2 h-4 w-56" />
            </div>
            <Skeleton className="h-9 w-72 max-w-full rounded-xl" />
          </div>
          <Skeleton className="mt-5 h-72 rounded-xl" />
          <div className="mt-3 flex justify-between border-t border-line pt-3">
            <Skeleton className="h-3.5 w-40" />
            <Skeleton className="h-3.5 w-36" />
          </div>
        </Card>
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <Card>
            <Skeleton className="h-4 w-40" />
            <Skeleton className="mt-2 h-3 w-28" />
            <div className="mt-4 space-y-3">
              {[85, 55, 35].map((w, i) => (
                <div key={i} className="space-y-1.5">
                  <div className="flex justify-between">
                    <Skeleton className="h-3.5 w-28" />
                    <Skeleton className="h-3.5 w-20" />
                  </div>
                  <Skeleton className="h-1.5 w-full rounded-full" style={{ width: `${w}%` }} />
                </div>
              ))}
            </div>
          </Card>
          <Card>
            <Skeleton className="h-4 w-28" />
            <Skeleton className="mt-2 h-3 w-48" />
            <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
              {Array.from({ length: 6 }, (_, i) => (
                <Skeleton key={i} className="h-24 rounded-xl" />
              ))}
            </div>
          </Card>
        </div>
        <TableCardSkeleton columns={["Paid to", "Date", "Category", "Added by", "Amount"]} rows={4} />
      </div>
    </div>
  );
}

const BY_ROUTE: Record<string, () => React.ReactElement> = {
  "/": DashboardSkeleton,
  "/kyc": KycSkeleton,
  "/riders": RidersSkeleton,
  "/errands": ErrandsSkeleton,
  "/customers": CustomersSkeleton,
  "/zones": ZonesSkeleton,
  "/topups": TopupsSkeleton,
  "/settings": SettingsSkeleton,
  "/promos": PromosSkeleton,
  "/monitoring": MonitoringSkeleton,
  "/finance": FinanceSkeleton,
};

/** The skeleton for a sidebar destination, or null if there isn't one. */
export function RouteSkeleton({ href }: { href: string }) {
  const path = href.split("?")[0] ?? href;
  const Match = BY_ROUTE[path];
  return Match ? <Match /> : null;
}
