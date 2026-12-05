import { cn } from "@/lib/utils";

import { HeaderGlow } from "@/components/admin/header";

import { Card } from "./card";
import { tableHead } from "./table";

/**
 * Placeholder block while data loads: a muted well with a light band sweeping
 * across it. Hidden from screen readers; the page-level skeleton announces
 * "Loading…" once instead.
 */
export function Skeleton({
  className,
  dark,
  style,
}: {
  className?: string;
  /** On a graphite surface. */
  dark?: boolean;
  style?: React.CSSProperties;
}) {
  return (
    <span
      aria-hidden
      style={style}
      className={cn("relative block overflow-hidden rounded-lg", dark ? "bg-graphite-raised" : "bg-surface-muted", className)}
    >
      <span
        className={cn(
          "absolute inset-0 animate-shimmer bg-gradient-to-r from-transparent to-transparent",
          dark ? "via-white/10" : "via-surface-card/70",
        )}
      />
    </span>
  );
}

/** Mirrors AdminHeader (graphite block + stat tiles) so nothing jumps when the page arrives. */
export function HeaderSkeleton({ section, title, stats = 0 }: { section: string; title: string; stats?: number }) {
  return (
    <header className="relative mb-6 overflow-hidden rounded-b-4xl bg-graphite bg-sheen-dark px-5 pb-6 pt-5 text-white shadow-header lg:px-7">
      <HeaderGlow />
      <div className="relative flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <p className="text-caption text-graphite-fg">{section}</p>
        <div className="flex items-center gap-2">
          <Skeleton dark className="h-10 w-64 max-w-full rounded-2xl" />
          <Skeleton dark className="h-10 w-10 rounded-2xl" />
        </div>
      </div>
      <h1 className="relative mt-5 text-display text-white">{title}</h1>
      {stats > 0 ? (
        <div className={cn("relative mt-5 grid gap-2.5 sm:grid-cols-2", stats >= 4 ? "xl:grid-cols-4" : stats === 3 ? "lg:grid-cols-3" : "")}>
          {Array.from({ length: stats }, (_, i) => (
            <div key={i} className="rounded-2xl bg-graphite-raised px-4 py-3.5 shadow-tile">
              <Skeleton dark className="h-3 w-20 bg-white/10" />
              <Skeleton dark className="mt-2.5 h-6 w-24 bg-white/10" />
            </div>
          ))}
        </div>
      ) : null}
    </header>
  );
}

/** Table-shaped skeleton inside the same frame as TableFrame. */
export function TableSkeleton({
  columns,
  rows = 6,
  rowHeight = "h-4",
}: {
  columns: string[];
  rows?: number;
  /** Height class for the main line of each cell. */
  rowHeight?: string;
}) {
  return (
    <div className="mt-4 overflow-hidden rounded-2xl bg-surface-card shadow-well">
      <table className="w-full text-left text-sm">
        <thead className={tableHead}>
          <tr>
            {columns.map((column) => (
              <th key={column}>{column}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line [&_td]:px-4 [&_td]:py-3.5">
          {Array.from({ length: rows }, (_, r) => (
            <tr key={r} className={cn("animate-fade-in", `stagger-${Math.min(r, 6)}`)}>
              {columns.map((column, c) => (
                <td key={column}>
                  <Skeleton className={cn(rowHeight, c === 0 ? "w-32" : c % 2 ? "w-20" : "w-24")} />
                  {c === 0 ? <Skeleton className="mt-1.5 h-3 w-20" /> : null}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** One card with a title line, a note line and a table skeleton. */
export function ListPageSkeleton({
  section,
  title,
  columns,
  rows,
  stats,
}: {
  section: string;
  title: string;
  columns: string[];
  rows?: number;
  /** Stat tiles in the header, matching the page. */
  stats?: number;
}) {
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">Loading {title}…</span>
      <HeaderSkeleton section={section} title={title} stats={stats} />
      <Card>
        <Skeleton className="h-4 w-48" />
        <Skeleton className="mt-2 h-3 w-80 max-w-full" />
        <TableSkeleton columns={columns} rows={rows} />
      </Card>
    </div>
  );
}
