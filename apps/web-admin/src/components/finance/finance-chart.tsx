"use client";

import { uiColor, type FinanceMonth } from "@norte/shared";
import { ArrowDown, ArrowUp } from "lucide-react";
import { useId, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from "recharts";

import { Card } from "@/components/ui/card";
import { axisPeso, signedPeso } from "@/lib/admin/finance-rows";
import {
  buildChartSeries,
  computeNiceAxis,
  percentDelta,
  type ChartDatum,
  type FinanceDayPoint,
  type FinanceLens,
  type FinanceRange,
} from "@/lib/admin/finance-series";
import { cn } from "@/lib/utils";

type SingleMetric = "income" | "expenses" | "net";

const LENS_OPTIONS: ReadonlyArray<{ id: FinanceLens; label: string }> = [
  { id: "overview", label: "Income & Expenses" },
  { id: "income", label: "Income" },
  { id: "expenses", label: "Expenses" },
  { id: "net", label: "Net" },
];

const METRIC_META: Record<SingleMetric, { label: string; color: string; ringClass: string; invertTrend?: boolean }> = {
  income: { label: "Income", color: uiColor.info, ringClass: "border-info" },
  expenses: { label: "Expenses", color: uiColor.accent, ringClass: "border-accent", invertTrend: true },
  net: { label: "Net", color: uiColor.ink, ringClass: "border-ink" },
};

const RANGE_LABELS: Record<FinanceRange, string> = {
  "12m": "12 months",
  "6m": "6 months",
  "30d": "30 days",
  "7d": "7 days",
};

function getMetricValue(point: ChartDatum, metric: SingleMetric): number {
  return point[metric];
}

function getPrevMetricValue(point: ChartDatum, metric: SingleMetric): number | null {
  if (metric === "income") return point.prevIncome;
  if (metric === "expenses") return point.prevExpenses;
  return point.prevNet;
}

function getPrevDataKey(metric: SingleMetric): "prevIncome" | "prevExpenses" | "prevNet" {
  if (metric === "income") return "prevIncome";
  if (metric === "expenses") return "prevExpenses";
  return "prevNet";
}

function RingDot({ className }: { className: string }) {
  return <span aria-hidden className={cn("h-2.5 w-2.5 shrink-0 rounded-full border-2 bg-surface-card", className)} />;
}

function LineSwatch({ color, dotted }: { color: string; dotted?: boolean }) {
  return (
    <span aria-hidden className="inline-flex h-2 w-5 shrink-0 items-center">
      <svg viewBox="0 0 20 6" className="h-1.5 w-5 overflow-visible">
        <line
          x1="0"
          y1="3"
          x2="20"
          y2="3"
          stroke={color}
          strokeWidth={dotted ? 2 : 2.25}
          strokeDasharray={dotted ? "1.5 4" : undefined}
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
}

function FinanceTooltip({
  active,
  payload,
  lens,
}: Partial<TooltipContentProps> & { lens: FinanceLens }) {
  const point = payload?.[0]?.payload as ChartDatum | undefined;
  if (!active || !point) return null;

  if (lens === "overview") {
    return (
      <div className="min-w-[13.5rem] animate-scale-in rounded-xl border border-line bg-surface-card px-3.5 py-2.5 text-xs">
        <p className="mb-2 font-medium text-ink-muted">{point.fullLabel}</p>
        <ul className="space-y-1.5">
          <li className="flex items-center justify-between gap-5">
            <span className="flex items-center gap-2 text-ink-muted">
              <RingDot className="border-info" />
              Income
            </span>
            <span className="font-semibold tabular-nums text-ink">{signedPeso(point.income)}</span>
          </li>
          <li className="flex items-center justify-between gap-5">
            <span className="flex items-center gap-2 text-ink-muted">
              <RingDot className="border-accent" />
              Expenses
            </span>
            <span className="font-semibold tabular-nums text-ink">{signedPeso(point.expenses)}</span>
          </li>
          <li className="flex items-center justify-between gap-5 border-t border-line pt-1.5">
            <span className="flex items-center gap-2 text-ink-muted">
              <RingDot className="border-ink" />
              Net
            </span>
            <span className="font-semibold tabular-nums text-ink">{signedPeso(point.net)}</span>
          </li>
        </ul>
      </div>
    );
  }

  const meta = METRIC_META[lens];
  const currentVal = getMetricValue(point, lens);
  const prevVal = getPrevMetricValue(point, lens);

  return (
    <div className="min-w-[14rem] animate-scale-in rounded-xl border border-line bg-surface-card px-3.5 py-2.5 text-xs">
      <ul className="space-y-1.5">
        <li className="flex items-center justify-between gap-5">
          <span className="flex items-center gap-2">
            <RingDot className={meta.ringClass} />
            <span className="font-semibold tabular-nums text-ink">{signedPeso(currentVal)}</span>
          </span>
          <span className="whitespace-nowrap text-ink-muted">{point.fullLabel}</span>
        </li>
        {prevVal != null && point.prevFullLabel ? (
          <li className="flex items-center justify-between gap-5">
            <span className="flex items-center gap-2">
              <RingDot className="border-ink-subtle" />
              <span className="font-medium tabular-nums text-ink-muted">{signedPeso(prevVal)}</span>
            </span>
            <span className="whitespace-nowrap text-ink-subtle">{point.prevFullLabel}</span>
          </li>
        ) : null}
      </ul>
    </div>
  );
}

/** Modern flat Income, Expenses & Net chart with segmented time ranges and previous-period comparison overlays. */
export function FinanceChart({
  months,
  days,
  loading = false,
  className,
  action,
}: {
  months: FinanceMonth[];
  days?: FinanceDayPoint[] | null;
  loading?: boolean;
  className?: string;
  action?: React.ReactNode;
}) {
  const uid = useId().replace(/:/g, "");
  const hasDaily = Boolean(days && days.length > 0);
  const ranges: FinanceRange[] = hasDaily || loading ? ["12m", "6m", "30d", "7d"] : ["12m", "6m"];

  const [range, setRange] = useState<FinanceRange>(hasDaily || loading ? "30d" : "6m");
  const [lens, setLens] = useState<FinanceLens>("overview");
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const effectiveRange: FinanceRange = ranges.includes(range) ? range : "6m";

  const series = useMemo(
    () => buildChartSeries(effectiveRange, months, days ?? null),
    [effectiveRange, months, days],
  );

  const activeMetric: SingleMetric = lens === "overview" ? "net" : lens;
  const heroValue = series.totals[activeMetric];
  const prevHeroValue = series.previousTotals ? series.previousTotals[activeMetric] : null;
  const delta = percentDelta(heroValue, prevHeroValue);
  const invertTrend = METRIC_META[activeMetric].invertTrend ?? false;

  const axis = useMemo(() => {
    const values: number[] = [];
    for (const p of series.points) {
      if (lens === "overview") {
        values.push(p.income, p.expenses);
      } else {
        values.push(getMetricValue(p, lens));
        const prev = getPrevMetricValue(p, lens);
        if (prev != null) values.push(prev);
      }
    }
    return computeNiceAxis(values);
  }, [series.points, lens]);

  const labelsByKey = useMemo(
    () => new Map(series.points.map((p) => [p.key, p.axisLabel])),
    [series.points],
  );

  const isGoodDelta = delta == null || delta === 0 ? null : invertTrend ? delta < 0 : delta > 0;
  const trendColorClass =
    isGoodDelta === null ? "text-ink-muted" : isGoodDelta ? "text-success" : "text-danger";

  const activeMeta = lens === "overview" ? null : METRIC_META[lens];
  const prevDataKey = activeMeta ? getPrevDataKey(lens as SingleMetric) : null;

  return (
    <Card className={cn("overflow-hidden", className)}>
      {/* Top bar: lens pills + hero KPI on the left, segmented range control on the right */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Chart metric view">
            {LENS_OPTIONS.map((option) => {
              const selected = lens === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setLens(option.id)}
                  className={cn(
                    "rounded-lg px-2.5 py-1 text-xs transition-colors duration-fast",
                    selected
                      ? "bg-info-soft font-semibold text-info-ink"
                      : "font-medium text-ink-muted hover:bg-surface-muted hover:text-ink",
                  )}
                >
                  {option.label}
                </button>
              );
            })}
          </div>

          <div className="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <p className="text-3xl font-extrabold tracking-tight tabular-nums text-ink">
              {loading ? "—" : signedPeso(heroValue)}
            </p>
            <span className="text-xs font-medium text-ink-muted">
              {lens === "overview" ? "Net" : METRIC_META[lens].label} · {RANGE_LABELS[effectiveRange]}
            </span>
          </div>

          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
            {loading ? (
              <span className="text-ink-muted">Updating…</span>
            ) : delta != null ? (
              <span className="inline-flex items-center gap-1">
                <span className={cn("inline-flex items-center gap-0.5 font-semibold tabular-nums", trendColorClass)}>
                  {delta > 0 ? (
                    <ArrowUp aria-hidden className="h-3.5 w-3.5" />
                  ) : delta < 0 ? (
                    <ArrowDown aria-hidden className="h-3.5 w-3.5" />
                  ) : null}
                  {Math.abs(delta).toFixed(1)}%
                </span>
                <span className="text-ink-muted">{series.comparisonLabel}</span>
              </span>
            ) : heroValue !== 0 ? (
              <span className="inline-flex items-center gap-1.5">
                <span className="font-semibold text-info-ink">New activity</span>
                <span className="text-ink-muted">{series.comparisonLabel}</span>
              </span>
            ) : (
              <span className="text-ink-muted">No activity in this window</span>
            )}

            {lens === "overview" ? (
              <div className="flex flex-wrap items-center gap-2 border-l border-line pl-3">
                <button
                  type="button"
                  onClick={() => setLens("income")}
                  className="inline-flex items-center gap-1.5 rounded-full bg-surface-muted px-2.5 py-0.5 font-medium text-ink transition-colors duration-fast hover:bg-info-soft hover:text-info-ink"
                >
                  <span aria-hidden className="h-2 w-2 rounded-full bg-info" />
                  Income{" "}
                  <span className="font-semibold tabular-nums">
                    {loading ? "—" : signedPeso(series.totals.income)}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setLens("expenses")}
                  className="inline-flex items-center gap-1.5 rounded-full bg-surface-muted px-2.5 py-0.5 font-medium text-ink transition-colors duration-fast hover:bg-accent-soft"
                >
                  <span aria-hidden className="h-2 w-2 rounded-full bg-accent" />
                  Expenses{" "}
                  <span className="font-semibold tabular-nums">
                    {loading ? "—" : signedPeso(series.totals.expenses)}
                  </span>
                </button>
              </div>
            ) : null}
          </div>
        </div>

        {/* Segmented time-range switcher (+ optional header action, e.g. Open Finance on Dashboard) */}
        <div className="flex flex-wrap items-center gap-3">
          <div
            role="group"
            aria-label="Chart time range"
            className="inline-flex w-fit flex-wrap items-center rounded-xl border border-line bg-surface-muted p-1"
          >
            {ranges.map((r) => {
              const active = effectiveRange === r;
              return (
                <button
                  key={r}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setRange(r)}
                  className={cn(
                    "whitespace-nowrap rounded-lg px-3 py-1.5 text-xs transition-colors duration-fast",
                    active
                      ? "bg-surface-card font-semibold text-ink shadow-rim"
                      : "font-medium text-ink-muted hover:text-ink",
                  )}
                >
                  {RANGE_LABELS[r]}
                </button>
              );
            })}
          </div>
          {action}
        </div>
      </div>

      {/* Main curved area chart */}
      <div className="relative mt-5 h-72" aria-hidden>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={series.points}
            margin={{ top: 10, right: 12, bottom: 2, left: 0 }}
            onMouseMove={(state) => {
              setHoveredKey(state.activeLabel == null ? null : String(state.activeLabel));
            }}
            onMouseLeave={() => setHoveredKey(null)}
          >
            <defs>
              <linearGradient id={`${uid}-income`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={uiColor.info} stopOpacity={0.16} />
                <stop offset="65%" stopColor={uiColor.info} stopOpacity={0.03} />
                <stop offset="100%" stopColor={uiColor.info} stopOpacity={0} />
              </linearGradient>
              <linearGradient id={`${uid}-expenses`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={uiColor.accent} stopOpacity={0.11} />
                <stop offset="65%" stopColor={uiColor.accent} stopOpacity={0.02} />
                <stop offset="100%" stopColor={uiColor.accent} stopOpacity={0} />
              </linearGradient>
              <linearGradient id={`${uid}-net`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={uiColor.ink} stopOpacity={0.12} />
                <stop offset="65%" stopColor={uiColor.ink} stopOpacity={0.02} />
                <stop offset="100%" stopColor={uiColor.ink} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke={uiColor.line} strokeOpacity={0.75} vertical={false} />
            <XAxis
              dataKey="key"
              axisLine={false}
              tickLine={false}
              interval="preserveStartEnd"
              minTickGap={28}
              height={28}
              tick={(tickProps: { x?: string | number; y?: string | number; payload?: { value: string } }) => {
                const value = tickProps.payload?.value ?? "";
                const label = labelsByKey.get(value) ?? value;
                const active = value === hoveredKey;
                return (
                  <text
                    x={tickProps.x}
                    y={Number(tickProps.y ?? 0) + 14}
                    textAnchor="middle"
                    fontSize={11}
                    fontWeight={active ? 600 : 400}
                    fill={active ? uiColor.ink : uiColor.inkSubtle}
                  >
                    {label}
                  </text>
                );
              }}
            />
            <YAxis
              axisLine={false}
              tickLine={false}
              width={54}
              domain={axis.domain}
              ticks={axis.ticks}
              tick={{ fill: uiColor.inkSubtle, fontSize: 11, fontFamily: "inherit" }}
              tickFormatter={axisPeso}
            />
            {axis.domain[0] < 0 ? (
              <ReferenceLine y={0} stroke={uiColor.line} strokeDasharray="4 4" />
            ) : null}
            <Tooltip
              content={(props) => <FinanceTooltip {...props} lens={lens} />}
              cursor={{ stroke: uiColor.line, strokeWidth: 1 }}
              isAnimationActive={false}
            />

            {lens === "overview" ? (
              <>
                <Area
                  dataKey="income"
                  type="monotone"
                  stroke={uiColor.info}
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill={`url(#${uid}-income)`}
                  baseValue={0}
                  dot={false}
                  activeDot={{ r: 5, fill: uiColor.card, stroke: uiColor.info, strokeWidth: 2 }}
                  animationDuration={450}
                />
                <Area
                  dataKey="expenses"
                  type="monotone"
                  stroke={uiColor.accent}
                  strokeWidth={2}
                  strokeDasharray="2 4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill={`url(#${uid}-expenses)`}
                  baseValue={0}
                  dot={false}
                  activeDot={{ r: 5, fill: uiColor.card, stroke: uiColor.accent, strokeWidth: 2 }}
                  animationDuration={450}
                />
              </>
            ) : activeMeta && prevDataKey ? (
              <>
                <Area
                  dataKey={prevDataKey}
                  type="monotone"
                  stroke={uiColor.inkSubtle}
                  strokeWidth={1.75}
                  strokeDasharray="2 4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                  dot={false}
                  activeDot={{ r: 4.5, fill: uiColor.card, stroke: uiColor.inkSubtle, strokeWidth: 2 }}
                  connectNulls
                  animationDuration={450}
                />
                <Area
                  dataKey={lens}
                  type="monotone"
                  stroke={activeMeta.color}
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill={`url(#${uid}-${lens})`}
                  baseValue={0}
                  dot={false}
                  activeDot={{ r: 5, fill: uiColor.card, stroke: activeMeta.color, strokeWidth: 2 }}
                  animationDuration={450}
                />
              </>
            ) : null}
          </AreaChart>
        </ResponsiveContainer>

        {!loading && !series.hasAnyActivity ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <p className="rounded-full border border-line bg-surface-card/95 px-3.5 py-1.5 text-xs font-medium text-ink-muted">
              No income or expenses recorded in this window yet.
            </p>
          </div>
        ) : null}
      </div>

      {/* Bottom metadata bar */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-xs text-ink-muted">
        <ul className="flex flex-wrap items-center gap-x-5 gap-y-1">
          {lens === "overview" ? (
            <>
              <li className="inline-flex items-center gap-2">
                <LineSwatch color={uiColor.info} />
                <span>Income</span>
              </li>
              <li className="inline-flex items-center gap-2">
                <LineSwatch color={uiColor.accent} dotted />
                <span>Expenses</span>
              </li>
            </>
          ) : activeMeta ? (
            <>
              <li className="inline-flex items-center gap-2">
                <LineSwatch color={activeMeta.color} />
                <span>Current ({RANGE_LABELS[effectiveRange]})</span>
              </li>
              <li className="inline-flex items-center gap-2">
                <LineSwatch color={uiColor.inkSubtle} dotted />
                <span>Previous period</span>
              </li>
            </>
          ) : null}
        </ul>
        <p className="tabular-nums">
          {series.periodSummary ? `${series.periodSummary} · ` : ""}Asia/Manila
        </p>
      </div>

      {/* The same numbers for screen readers. In a div so the table can't widen a phone page. */}
      <div className="sr-only">
        <table>
          <caption>Income, expenses and net for {RANGE_LABELS[effectiveRange]}</caption>
          <thead>
            <tr>
              <th scope="col">Period</th>
              <th scope="col">Income</th>
              <th scope="col">Expenses</th>
              <th scope="col">Net</th>
            </tr>
          </thead>
          <tbody>
            {series.points.map((d) => (
              <tr key={d.key}>
                <th scope="row">{d.fullLabel}</th>
                <td>{signedPeso(d.income)}</td>
                <td>{signedPeso(d.expenses)}</td>
                <td>{signedPeso(d.net)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
