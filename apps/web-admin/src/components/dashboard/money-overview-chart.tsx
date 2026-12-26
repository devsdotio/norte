import type { FinanceMonth } from "@norte/shared";
import { ChartColumn } from "lucide-react";
import Link from "next/link";

import { FinanceChart } from "@/components/finance/finance-chart";
import { buttonClass } from "@/components/ui/button";
import type { FinanceDayPoint } from "@/lib/admin/finance-series";

/** Dashboard Income, Expenses & Net chart — shares the Finance page's curved area chart. */
export function MoneyOverviewChart({
  months,
  days,
  loading = false,
  className,
}: {
  months: FinanceMonth[];
  days?: FinanceDayPoint[] | null;
  loading?: boolean;
  className?: string;
}) {
  return (
    <FinanceChart
      months={months}
      days={days}
      loading={loading}
      className={className}
      action={
        // The key stops a false "unique key" warning: React loses its check on elements passed from server to client.
        <Link key="open-finance" href="/finance" className={buttonClass("outline", "sm")}>
          <ChartColumn aria-hidden />
          Open Finance
        </Link>
      }
    />
  );
}
