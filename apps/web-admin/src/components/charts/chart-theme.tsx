"use client";

import { uiColor } from "@norte/shared";

/*
 * Shared chart look for the admin (Recharts). Values come from @norte/shared
 * tokens: recessive grid and axes in the lavender hairline and muted ink,
 * text always in text inks (never the series colour), Figtree via
 * `font-family: inherit`.
 */

export const chartAxis = {
  tick: { fill: uiColor.inkMuted, fontSize: 12, fontFamily: "inherit" },
  axisLine: false,
  tickLine: false,
} as const;

export const chartGrid = {
  stroke: uiColor.line,
  strokeDasharray: "0",
  vertical: false,
} as const;

/** Hover band behind the active category. */
export const chartCursor = { fill: uiColor.lavenderSoft, radius: 8 } as const;

export type TooltipRow = {
  label: string;
  value: string;
  /** The mark's colour; shown as a swatch next to the text. */
  color?: string;
};

/** Tooltip card — white soft-3D popover like the rest of the kit. */
export function ChartTooltipCard({ title, rows }: { title?: string; rows: TooltipRow[] }) {
  return (
    <div className="min-w-[9rem] animate-scale-in rounded-xl bg-surface-card bg-sheen-light px-3 py-2.5 text-xs shadow-float">
      {title ? <p className="mb-1.5 font-semibold text-ink">{title}</p> : null}
      <ul className="space-y-1">
        {rows.map((row) => (
          <li key={row.label} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-ink-muted">
              {row.color ? (
                <span aria-hidden className="h-2.5 w-2.5 rounded-[3px]" style={{ background: row.color }} />
              ) : null}
              {row.label}
            </span>
            <span className="font-semibold tabular-nums text-ink">{row.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Legend row above a chart: swatch + name (+ optional total), in text ink. */
export function ChartLegend({ items }: { items: TooltipRow[] }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5 text-ink-muted">
          <span aria-hidden className="h-2.5 w-2.5 rounded-[3px]" style={{ background: item.color }} />
          {item.label}
          {item.value ? <span className="font-semibold tabular-nums text-ink">{item.value}</span> : null}
        </li>
      ))}
    </ul>
  );
}
