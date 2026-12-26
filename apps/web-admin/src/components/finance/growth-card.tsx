import { financeTotals, percentChange, type FinanceMonth } from "@norte/shared";
import {
  Bike,
  type LucideIcon,
  PackageCheck,
  Repeat,
  Scale,
  TrendingDown,
  TrendingUp,
  UserRoundPlus,
  Users,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardTitle } from "@/components/ui/card";
import { monthLabel, signedPeso } from "@/lib/admin/finance-rows";

/** The month's activity beside the month before. A percent only once the month is over: a part month always looks down. */
export function GrowthCard({ month, previous, finished }: { month: FinanceMonth; previous: FinanceMonth; finished: boolean }) {
  const now = financeTotals(month);
  const before = financeTotals(previous);
  const count = (n: number | null) => (n == null ? "–" : n.toLocaleString("en-PH"));
  const money = (n: number | null) => (n == null ? "–" : signedPeso(n));
  const rows: [string, number | null, number | null, (n: number | null) => string, LucideIcon][] = [
    ["Delivered errands", month.delivered, previous.delivered, count, PackageCheck],
    ["Active customers", month.activeCustomers, previous.activeCustomers, count, Users],
    ["New customers", month.newCustomers, previous.newCustomers, count, UserRoundPlus],
    ["Repeat customers", now.repeatCustomers, before.repeatCustomers, count, Repeat],
    ["Active riders", month.activeRiders, previous.activeRiders, count, Bike],
    ["Net per delivery", now.netPerDeliveryCentavos, before.netPerDeliveryCentavos, money, Scale],
  ];
  return (
    <Card>
      <CardTitle icon={TrendingUp}>Growth</CardTitle>
      <p className="mt-0.5 text-xs text-ink-muted">
        {monthLabel(month.month)}{finished ? "" : " so far"}, beside {monthLabel(previous.month)}.
      </p>
      <dl className="mt-3 grid gap-x-6 sm:grid-cols-2">
        {rows.map(([label, value, last, format, Icon]) => {
          const change = finished && value != null && last != null ? percentChange(value, last) : null;
          return (
            <div key={label} className="flex items-baseline justify-between gap-3 border-b border-line py-2.5">
              <dt className="flex items-center gap-2 text-sm text-ink-muted">
                <Icon aria-hidden className="h-4 w-4 shrink-0 text-ink-subtle" />
                {label}
              </dt>
              <dd className="text-right">
                <span className="block text-section tabular-nums text-ink">{format(value)}</span>
                <span className="mt-0.5 flex items-center justify-end gap-1.5 text-xs tabular-nums text-ink-muted">
                  {change ? (
                    <Badge tone={change > 0 ? "success" : "danger"} icon={change > 0 ? TrendingUp : TrendingDown}>
                      {change > 0 ? "+" : ""}
                      {change}%
                    </Badge>
                  ) : null}
                  was {format(last)}
                </span>
              </dd>
            </div>
          );
        })}
      </dl>
    </Card>
  );
}
