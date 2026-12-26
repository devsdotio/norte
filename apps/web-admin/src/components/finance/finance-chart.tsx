"use client";

import { financeTotals, uiColor, type FinanceMonth } from "@norte/shared";
import { ChartColumn } from "lucide-react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from "recharts";

import { ChartLegend, ChartTooltipCard, chartAxis, chartCursor, chartGrid } from "@/components/charts/chart-theme";
import { Card, CardTitle } from "@/components/ui/card";
import { monthLabel, signedPeso } from "@/lib/admin/finance-rows";

/* Same validated pair as Errands per day; coral is below 3:1 on white, so the legend, tooltip and table carry it. */
const SERIES = [
  { key: "income", label: "Income", color: uiColor.info },
  { key: "expenses", label: "Expenses", color: uiColor.accent },
  { key: "net", label: "Net", color: uiColor.ink },
] as const;

type Point = { month: string; income: number; expenses: number; net: number };

const axisPeso = (centavos: number) =>
  `${centavos < 0 ? "-" : ""}₱${Math.abs(centavos / 100).toLocaleString("en-PH", { notation: "compact", maximumFractionDigits: 1 })}`;

function MonthTooltip({ active, payload, label }: TooltipContentProps) {
  if (!active || !payload?.length) return null;
  const point = payload[0]?.payload as Point;
  return (
    <ChartTooltipCard
      title={monthLabel(String(label))}
      rows={SERIES.map((s) => ({ label: s.label, value: signedPeso(point[s.key]), color: s.color }))}
    />
  );
}

export function FinanceChart({ months }: { months: FinanceMonth[] }) {
  const data: Point[] = months.map((m) => {
    const t = financeTotals(m);
    return { month: m.month, income: t.incomeCentavos, expenses: t.expenseCentavos, net: t.netCentavos };
  });
  const any = data.some((d) => d.income !== 0 || d.expenses !== 0);

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle icon={ChartColumn}>Income, expenses and net</CardTitle>
          <p className="mt-0.5 text-xs text-ink-muted">Six months ending {monthLabel(months.at(-1)!.month)}.</p>
        </div>
        <ChartLegend items={SERIES.map((s) => ({ label: s.label, value: "", color: s.color }))} />
      </div>

      <div className="relative mt-4 h-64" aria-hidden>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barCategoryGap="28%" barGap={2}>
            <CartesianGrid {...chartGrid} />
            <XAxis dataKey="month" {...chartAxis} tickFormatter={(m: string) => monthLabel(m, "short")} dy={6} />
            <YAxis {...chartAxis} tickFormatter={axisPeso} width={56} domain={any ? undefined : [0, 100_000]} />
            <Tooltip content={MonthTooltip} cursor={chartCursor} isAnimationActive={false} />
            <ReferenceLine y={0} stroke={uiColor.inkMuted} />
            <Bar dataKey="income" fill={uiColor.info} radius={[4, 4, 0, 0]} maxBarSize={28} animationDuration={500} />
            <Bar dataKey="expenses" fill={uiColor.accent} radius={[4, 4, 0, 0]} maxBarSize={28} animationDuration={500} />
            <Line
              dataKey="net"
              type="linear"
              stroke={uiColor.ink}
              strokeWidth={2}
              dot={{ r: 4, fill: uiColor.ink, stroke: uiColor.card, strokeWidth: 2 }}
              activeDot={{ r: 5 }}
              animationDuration={500}
            />
          </ComposedChart>
        </ResponsiveContainer>
        {!any ? (
          <p className="absolute inset-0 flex items-center justify-center text-sm text-ink-muted">
            No income or expenses in these months yet.
          </p>
        ) : null}
      </div>

      {/* The same numbers for screen readers. In a div: a table ignores sr-only's 1px width and widens a phone page. */}
      <div className="sr-only">
        <table>
          <caption>Income, expenses and net per month</caption>
          <thead>
            <tr>
              <th scope="col">Month</th>
              {SERIES.map((s) => <th key={s.key} scope="col">{s.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.month}>
                <th scope="row">{monthLabel(d.month)}</th>
                {SERIES.map((s) => <td key={s.key}>{signedPeso(d[s.key])}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
