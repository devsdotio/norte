"use client";

import { uiColor } from "@norte/shared";
import {
  Bar,
  BarChart,
  BarStack,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from "recharts";

import { ChartColumn } from "lucide-react";

import { ChartLegend, ChartTooltipCard, chartAxis, chartCursor, chartGrid } from "@/components/charts/chart-theme";
import { Card, CardTitle } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { formatDay, type ErrandsPerDay } from "@/lib/admin/dashboard-series";

/*
 * Identity, not status: Pabili is Electric Blue and Padeliver Sunset Coral,
 * always in that order (validated for colour-vision deficiency; coral is
 * below 3:1 on white, so the legend, tooltip and table carry the numbers).
 */
const SERIES = [
  { key: "pabili", label: "Shop", color: uiColor.info },
  { key: "padeliver", label: "Delivery", color: uiColor.accent },
] as const;

function DayTooltip({ active, payload, label }: TooltipContentProps) {
  if (!active || !payload?.length) return null;
  const day = String(label);
  const row = payload[0]?.payload as ErrandsPerDay;
  return (
    <ChartTooltipCard
      title={`${formatDay(day, "weekday")}, ${formatDay(day)}`}
      rows={[
        ...SERIES.map((s) => ({ label: s.label, value: String(row[s.key]), color: s.color })),
        { label: "Total", value: String(row.pabili + row.padeliver) },
      ]}
    />
  );
}

export function ErrandsPerDayChart({
  data,
  windowDays,
  loading = false,
  error,
  className,
}: {
  data: ErrandsPerDay[];
  windowDays?: number;
  loading?: boolean;
  /** Shown instead of the numbers, so a failed read never looks like zero errands. */
  error?: string | null;
  className?: string;
}) {
  if (error) {
    return (
      <Card className={className}>
        <CardTitle icon={ChartColumn}>Errands per day</CardTitle>
        <Notice tone="danger" title="Couldn't load errands per day" className="mt-3">
          {error}
        </Notice>
      </Card>
    );
  }

  const days = windowDays ?? (data.length || 7);
  const totals = SERIES.map((s) => data.reduce((sum, d) => sum + d[s.key], 0));
  const any = totals.some((t) => t > 0);

  return (
    <Card className={className}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle icon={ChartColumn}>Errands per day</CardTitle>
          <p className="mt-0.5 text-xs text-ink-muted">New requests over the last {days} days, by service.</p>
        </div>
        <ChartLegend
          items={SERIES.map((s, i) => ({
            label: s.label,
            value: loading ? "—" : String(totals[i]),
            color: s.color,
          }))}
        />
      </div>

      <div className="relative mt-4 h-64" aria-hidden>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: -18 }} barCategoryGap="28%">
            <CartesianGrid {...chartGrid} />
            <XAxis dataKey="day" {...chartAxis} tickFormatter={(d: string) => formatDay(d, "weekday")} dy={6} />
            <YAxis {...chartAxis} allowDecimals={false} width={44} />
            <Tooltip content={DayTooltip} cursor={chartCursor} isAnimationActive={false} />
            <BarStack radius={[6, 6, 2, 2]}>
              {SERIES.map((s) => (
                <Bar
                  key={s.key}
                  dataKey={s.key}
                  name={s.label}
                  fill={s.color}
                  stroke={uiColor.card}
                  strokeWidth={2}
                  maxBarSize={44}
                  animationDuration={500}
                />
              ))}
            </BarStack>
          </BarChart>
        </ResponsiveContainer>
        {!loading && !any ? (
          <p className="absolute inset-0 flex items-center justify-center text-sm text-ink-muted">
            No errands in this window yet.
          </p>
        ) : null}
      </div>

      {/* The same numbers for screen readers. */}
      <table className="sr-only">
        <caption>Errands per day by service</caption>
        <thead>
          <tr>
            <th scope="col">Day</th>
            {SERIES.map((s) => (
              <th key={s.key} scope="col">
                {s.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.day}>
              <th scope="row">{formatDay(d.day)}</th>
              {SERIES.map((s) => (
                <td key={s.key}>{d[s.key]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
