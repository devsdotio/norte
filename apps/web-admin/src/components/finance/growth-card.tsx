import { financeTotals, percentChange, type FinanceMonth } from "@norte/shared";
import {
  ArrowDown,
  ArrowUp,
  Bike,
  PackageCheck,
  Repeat,
  Scale,
  TrendingUp,
  UserPlus,
  Users,
  type LucideIcon,
} from "lucide-react";

import { Card, CardTitle } from "@/components/ui/card";
import { monthLabel, signedPeso } from "@/lib/admin/finance-rows";
import { cn } from "@/lib/utils";

type GrowthMetric = {
  label: string;
  value: number | null;
  last: number | null;
  format: (n: number | null) => string;
  icon: LucideIcon;
};

/** The month's activity beside the month before. A percent only once the month is over: a part month always looks down. */
export function GrowthCard({
  month,
  previous,
  finished,
}: {
  month: FinanceMonth;
  previous: FinanceMonth;
  finished: boolean;
}) {
  const now = financeTotals(month);
  const before = financeTotals(previous);
  const count = (n: number | null) => (n == null ? "–" : n.toLocaleString("en-PH"));
  const money = (n: number | null) => (n == null ? "–" : signedPeso(n));

  const metrics: GrowthMetric[] = [
    { label: "Delivered errands", value: month.delivered, last: previous.delivered, format: count, icon: PackageCheck },
    { label: "Active customers", value: month.activeCustomers, last: previous.activeCustomers, format: count, icon: Users },
    { label: "New customers", value: month.newCustomers, last: previous.newCustomers, format: count, icon: UserPlus },
    { label: "Repeat customers", value: now.repeatCustomers, last: before.repeatCustomers, format: count, icon: Repeat },
    { label: "Active riders", value: month.activeRiders, last: previous.activeRiders, format: count, icon: Bike },
    { label: "Net per delivery", value: now.netPerDeliveryCentavos, last: before.netPerDeliveryCentavos, format: money, icon: Scale },
  ];

  return (
    <Card className="flex h-full flex-col">
      <CardTitle icon={TrendingUp}>Growth</CardTitle>
      <p className="mt-0.5 text-xs text-ink-muted">
        {monthLabel(month.month)}
        {finished ? "" : " so far"}, beside {monthLabel(previous.month)}.
      </p>

      <dl className="mt-4 grid flex-1 gap-2.5 sm:grid-cols-2">
        {metrics.map((metric) => {
          const Icon = metric.icon;
          const change =
            finished && metric.value != null && metric.last != null
              ? percentChange(metric.value, metric.last)
              : null;

          return (
            <div
              key={metric.label}
              className="rounded-xl border border-line bg-surface-lavender/50 px-3.5 py-3"
            >
              <dt className="flex items-center justify-between gap-2 text-xs font-medium text-ink-muted">
                <span>{metric.label}</span>
                <Icon aria-hidden className="h-3.5 w-3.5 shrink-0 text-ink-subtle" />
              </dt>
              <dd className="mt-1.5">
                <span className="block text-title tabular-nums text-ink">{metric.format(metric.value)}</span>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                  {change != null ? (
                    <span
                      className={cn(
                        "inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 font-semibold tabular-nums",
                        change > 0
                          ? "bg-success-soft text-success"
                          : change < 0
                            ? "bg-danger-soft text-danger"
                            : "bg-surface-muted text-ink-muted",
                      )}
                    >
                      {change > 0 ? (
                        <ArrowUp aria-hidden className="h-3 w-3" />
                      ) : change < 0 ? (
                        <ArrowDown aria-hidden className="h-3 w-3" />
                      ) : null}
                      {change > 0 ? `+${change}%` : `${change}%`}
                    </span>
                  ) : null}
                  <span className="tabular-nums text-ink-muted">was {metric.format(metric.last)}</span>
                </div>
              </dd>
            </div>
          );
        })}
      </dl>
    </Card>
  );
}
