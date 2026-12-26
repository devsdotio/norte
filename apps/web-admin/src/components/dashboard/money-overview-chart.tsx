"use client";

import { financeTotals, uiColor, type FinanceMonth } from "@norte/shared";
import { ChevronDown, ChartLine } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from "recharts";

import { ChartLegend, chartAxis, chartGrid } from "@/components/charts/chart-theme";
import { Card, CardTitle } from "@/components/ui/card";
import { axisPeso, monthLabel, signedPeso } from "@/lib/admin/finance-rows";

/* Same colours as the Finance page. Coral is below 3:1 on white, so the legend, tooltip and table carry it. */
const LINES = [
  { key: "income", label: "Income", color: uiColor.info },
  { key: "expenses", label: "Expenses", color: uiColor.accent },
] as const;

const RANGES = [3, 6, 12] as const;

type Point = { month: string; income: number; expenses: number; deliveries: number };

/** ₱4,120.00 with quiet centavos. */
function Amount({ centavos }: { centavos: number }) {
  const [pesos, cents] = signedPeso(centavos).split(".");
  return (
    <span className="font-semibold tabular-nums text-ink">
      {pesos}
      {cents ? <span className="font-normal text-ink-muted">.{cents}</span> : null}
    </span>
  );
}

function MonthTooltip({ active, payload, current }: Partial<TooltipContentProps> & { current: string }) {
  const point = payload?.[0]?.payload as Point | undefined;
  if (!active || !point) return null;
  return (
    <div className="min-w-[12rem] overflow-hidden rounded-xl border border-line bg-surface-card text-xs">
      <p className="bg-surface-lavender px-3 py-2 font-semibold text-ink">
        {monthLabel(point.month)}
        {point.month === current ? <span className="font-normal text-ink-muted"> so far</span> : null}
      </p>
      <ul className="space-y-1.5 px-3 py-2.5">
        {LINES.map((line) => (
          <li key={line.key} className="flex items-center justify-between gap-6">
            <span className="flex items-center gap-2 text-ink-muted">
              <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: line.color }} />
              {line.label}
            </span>
            <Amount centavos={point[line.key]} />
          </li>
        ))}
        <li className="flex items-center justify-between gap-6 text-ink-muted">
          <span className="flex items-center gap-2">
            <span aria-hidden className="h-2 w-2 rounded-[2px]" style={{ background: uiColor.line }} />
            Deliveries
          </span>
          <span className="font-semibold tabular-nums text-ink">{point.deliveries.toLocaleString("en-PH")}</span>
        </li>
      </ul>
    </div>
  );
}

/** Income and expenses per Manila month (F7.9), with deliveries as quiet bars behind. `months` ends at the current one. */
export function MoneyOverviewChart({ months, className }: { months: FinanceMonth[]; className?: string }) {
  const [range, setRange] = useState<number>(6);
  const [hovered, setHovered] = useState<string | null>(null);

  const data: Point[] = months.slice(-range).map((m) => {
    const t = financeTotals(m);
    return { month: m.month, income: t.incomeCentavos, expenses: t.expenseCentavos, deliveries: m.delivered };
  });
  const current = months.at(-1)!.month;
  const any = data.some((d) => d.income !== 0 || d.expenses !== 0);
  const busiest = Math.max(1, ...data.map((d) => d.deliveries));

  return (
    <Card className={className}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle icon={ChartLine}>Income and expenses</CardTitle>
          <p className="mt-0.5 text-xs text-ink-muted">
            By month. {monthLabel(current)} is still counting.{" "}
            <Link href="/finance" className="font-semibold text-info-ink hover:underline">
              Open Finance
            </Link>
          </p>
        </div>
        <div className="relative">
          <select
            aria-label="Months shown"
            value={range}
            onChange={(e) => setRange(Number(e.target.value))}
            className="h-11 cursor-pointer appearance-none rounded-full border border-field bg-surface-card pl-4 pr-10 text-sm font-semibold text-ink outline-none transition duration-fast hover:bg-surface-muted focus:border-info focus:ring-4 focus:ring-info/15"
          >
            {RANGES.map((n) => (
              <option key={n} value={n}>
                Last {n} months
              </option>
            ))}
          </select>
          <ChevronDown aria-hidden className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
        </div>
      </div>

      <div className="mt-4">
        <ChartLegend
          items={[
            ...LINES.map((line) => ({
              label: line.label,
              value: signedPeso(data.reduce((sum, d) => sum + d[line.key], 0)),
              color: line.color,
            })),
            {
              label: "Deliveries",
              value: data.reduce((sum, d) => sum + d.deliveries, 0).toLocaleString("en-PH"),
              color: uiColor.line,
            },
          ]}
        />
      </div>

      <div className="relative mt-4 h-72" aria-hidden>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={data}
            margin={{ top: 8, right: 12, bottom: 0, left: 0 }}
            onMouseMove={(state) => setHovered(state.activeLabel == null ? null : String(state.activeLabel))}
            onMouseLeave={() => setHovered(null)}
          >
            <CartesianGrid {...chartGrid} vertical strokeDasharray="3 4" />
            <XAxis
              dataKey="month"
              {...chartAxis}
              height={32}
              tick={({ x, y, payload }) => {
                const on = payload.value === hovered;
                return (
                  <text
                    x={x}
                    y={Number(y) + 14}
                    textAnchor="middle"
                    fontSize={12}
                    fontWeight={on ? 600 : 400}
                    fill={on ? uiColor.ink : uiColor.inkMuted}
                  >
                    {monthLabel(payload.value, "short").split(" ")[0]}
                  </text>
                );
              }}
            />
            <YAxis {...chartAxis} tickFormatter={axisPeso} width={56} domain={any ? undefined : [0, 100_000]} />
            {/* Deliveries keep to the bottom sixth, off the peso scale; their numbers are in the tooltip. */}
            <YAxis yAxisId="deliveries" hide domain={[0, busiest * 6]} />
            <Tooltip
              content={(props) => <MonthTooltip {...props} current={current} />}
              cursor={{ stroke: uiColor.inkSubtle, strokeDasharray: "3 3" }}
              offset={16}
              isAnimationActive={false}
            />
            <Bar
              yAxisId="deliveries"
              dataKey="deliveries"
              fill={uiColor.line}
              radius={[4, 4, 0, 0]}
              maxBarSize={36}
              animationDuration={500}
            />
            {LINES.map((line) => (
              <Line
                key={line.key}
                dataKey={line.key}
                type="linear"
                stroke={line.color}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                dot={{ r: 3, fill: line.color, stroke: uiColor.card, strokeWidth: 1.5 }}
                activeDot={{ r: 6, fill: line.color, stroke: uiColor.card, strokeWidth: 2 }}
                animationDuration={700}
              />
            ))}
          </ComposedChart>
        </ResponsiveContainer>
        {!any ? (
          <p className="absolute inset-0 flex items-center justify-center text-sm text-ink-muted">
            No income or expenses in these months yet.
          </p>
        ) : null}
      </div>

      {/* The same numbers for screen readers, in a div so the table can't widen a phone page. */}
      <div className="sr-only">
        <table>
          <caption>Income, expenses and deliveries per month</caption>
          <thead>
            <tr>
              <th scope="col">Month</th>
              {LINES.map((line) => <th key={line.key} scope="col">{line.label}</th>)}
              <th scope="col">Deliveries</th>
            </tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.month}>
                <th scope="row">{monthLabel(d.month)}</th>
                {LINES.map((line) => <td key={line.key}>{signedPeso(d[line.key])}</td>)}
                <td>{d.deliveries}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
