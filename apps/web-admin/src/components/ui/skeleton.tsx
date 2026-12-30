import { cn } from "@/lib/utils";

import { statGrid, titleBar } from "@/components/admin/header";

import { Card } from "./card";
import { tableHead } from "./table";

/**
 * Placeholder block while data loads: a muted well with a light band sweeping
 * across it. Hidden from screen readers; the page-level skeleton announces
 * "Loading…" once instead.
 */
export function Skeleton({
  className,
  style,
}: {
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <span
      aria-hidden
      style={style}
      className={cn("relative block overflow-hidden rounded-lg", "bg-surface-muted", className)}
    >
      <span className="absolute inset-0 animate-shimmer bg-gradient-to-r from-transparent via-surface-card/70 to-transparent" />
    </span>
  );
}

/** Placeholder stat tiles beneath the page header (without aria-label="Key numbers"). */
export function HeaderStatsSkeleton({ count }: { count: number }) {
  return (
    <div className={statGrid(count)}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex gap-3 rounded-2xl bg-surface-card p-4 shadow-rim">
          <Skeleton className="h-10 w-10 rounded-xl" />
          <div>
            <Skeleton className="h-3 w-20" />
            <Skeleton className="mt-2.5 h-6 w-24" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Mirrors AdminHeader (title bar + stat tiles) so nothing jumps when the page arrives. */
export function HeaderSkeleton({ section, title, stats = 0 }: { section: string; title: string; stats?: number }) {
  return (
    <>
      <header className={titleBar}>
        <div>
          <p className="text-caption">{section}</p>
          <h1 className="mt-1 text-display text-white">{title}</h1>
        </div>
      </header>
      {stats > 0 ? <HeaderStatsSkeleton count={stats} /> : null}
    </>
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
    <div className="border-t border-line">
      <table className="w-full text-left text-sm">
        <thead className={tableHead}>
          <tr>
            {columns.map((column) => (
              <th key={column}>{column}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line [&_td]:px-4 [&_td]:py-3 [&_td:first-child]:pl-5">
          {Array.from({ length: rows }, (_, r) => (
            <tr key={r}>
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

/** Mirrors TableCard: a title line, a note line, then the table edge to edge. */
export function TableCardSkeleton({ columns, rows, className }: { columns: string[]; rows?: number; className?: string }) {
  return (
    <Card className={cn("overflow-hidden p-0", className)}>
      <div className="px-5 py-4">
        <Skeleton className="h-4 w-48" />
        <Skeleton className="mt-2 h-3 w-80 max-w-full" />
      </div>
      <TableSkeleton columns={columns} rows={rows} />
    </Card>
  );
}

/** Mirrors Tabs. */
export function TabsSkeleton({ count }: { count: number }) {
  return (
    <div className="mb-4 flex gap-1 overflow-hidden rounded-2xl bg-surface-card p-1 shadow-rim">
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} className="h-10 w-28 rounded-xl" />
      ))}
    </div>
  );
}

/** A page of one list. */
export function ListPageSkeleton({
  section,
  title,
  columns,
  rows,
  stats,
  tabs = 0,
}: {
  section: string;
  title: string;
  columns: string[];
  rows?: number;
  /** Stat tiles in the header, matching the page. */
  stats?: number;
  tabs?: number;
}) {
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">Loading {title}…</span>
      <HeaderSkeleton section={section} title={title} stats={stats} />
      {tabs > 0 ? <TabsSkeleton count={tabs} /> : null}
      <TableCardSkeleton columns={columns} rows={rows} />
    </div>
  );
}
