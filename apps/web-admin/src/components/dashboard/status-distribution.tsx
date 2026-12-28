"use client";

import { uiColor } from "@norte/shared";
import { Bar, BarChart, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipContentProps } from "recharts";

import { ChartBar } from "lucide-react";

import { ChartTooltipCard, chartAxis, chartCursor } from "@/components/charts/chart-theme";
import { Card, CardTitle } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { statusMix, type StatusBucketKey, type StatusSlice } from "@/lib/admin/dashboard-series";

/*
 * State, not identity: each bucket wears its status colour and is always
 * named on the axis, with its count beside the bar — never colour alone.
 * "In progress" is graphite rather than blue so it doesn't read as the
 * Pabili series in the chart next to it.
 */
const COLOR: Record<StatusBucketKey, string> = {
  delivered: uiColor.success,
  progress: uiColor.ink,
  awaiting: uiColor.warning,
  cancelled: uiColor.inkSubtle,
  disputed: uiColor.danger,
};

function SliceTooltip({ active, payload }: TooltipContentProps) {
  if (!active || !payload?.length) return null;
  const slice = payload[0]?.payload as StatusSlice;
  return (
    <ChartTooltipCard
      rows={[{ label: slice.label, value: `${slice.count} · ${slice.pct}%`, color: COLOR[slice.key] }]}
    />
  );
}

export function StatusDistribution({
  byStatus,
  total,
  windowDays = 7,
  loading = false,
  error,
  className,
}: {
  byStatus: Record<string, number>;
  total: number;
  windowDays?: number;
  loading?: boolean;
  /** Shown instead of the numbers, so a failed read never looks like zero errands. */
  error?: string | null;
  className?: string;
}) {
  if (error) {
    return (
      <Card className={className}>
        <CardTitle icon={ChartBar}>Errand status mix</CardTitle>
        <Notice tone="danger" title="Couldn't load the status mix" className="mt-3">
          {error}
        </Notice>
      </Card>
    );
  }

  const slices = statusMix(byStatus, total);

  return (
    <Card className={className}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <CardTitle icon={ChartBar}>Errand status mix</CardTitle>
          <p className="mt-0.5 text-xs text-ink-muted">Where the last {windowDays} days&apos; errands stand now.</p>
        </div>
        <p className="text-right">
          <span className="block text-title tabular-nums text-ink">{loading ? "—" : total}</span>
          <span className="text-caption text-ink-muted">errands</span>
        </p>
      </div>

      {!loading && total === 0 ? (
        <p className="mt-10 text-center text-sm text-ink-muted">No errands yet.</p>
      ) : (
        <div className="mt-3 h-56" aria-hidden>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={slices}
              layout="vertical"
              margin={{ top: 0, right: 56, bottom: 0, left: 0 }}
              barCategoryGap="22%"
            >
              <XAxis type="number" hide domain={[0, loading ? 1 : "dataMax"]} />
              <YAxis type="category" dataKey="label" {...chartAxis} width={84} />
              {!loading ? <Tooltip content={SliceTooltip} cursor={chartCursor} isAnimationActive={false} /> : null}
              <Bar
                dataKey="count"
                radius={[2, 6, 6, 2]}
                minPointSize={loading ? 0 : 2}
                maxBarSize={22}
                animationDuration={500}
              >
                {slices.map((slice) => (
                  <Cell key={slice.key} fill={COLOR[slice.key]} />
                ))}
                {!loading ? (
                  <LabelList
                    dataKey="count"
                    position="right"
                    offset={8}
                    fill={uiColor.ink}
                    fontSize={12}
                    fontWeight={600}
                    formatter={(value) => {
                      const slice = slices.find((s) => s.count === Number(value));
                      return slice ? `${value} · ${slice.pct}%` : String(value);
                    }}
                  />
                ) : null}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      <ul className="sr-only">
        {slices.map((slice) => (
          <li key={slice.key}>
            {slice.label}: {slice.count} ({slice.pct}%)
          </li>
        ))}
      </ul>
    </Card>
  );
}
