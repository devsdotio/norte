import { cn } from "@/lib/utils";

import { Card } from "./card";
import { tableHead } from "./table";

/**
 * Placeholder block while data loads: a muted well with a light band sweeping
 * across it. Hidden from screen readers; the page-level skeleton announces
 * "Loading…" once instead.
 */
export function Skeleton({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("relative block overflow-hidden rounded-lg bg-surface-muted", className)}
    >
      <span className="absolute inset-0 animate-shimmer bg-gradient-to-r from-transparent via-surface-card/70 to-transparent" />
    </span>
  );
}

/** Mirrors AdminHeader so the title doesn't jump when the page arrives. */
export function HeaderSkeleton({ section, title }: { section: string; title: string }) {
  return (
    <header className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
      <div>
        <p className="text-micro uppercase text-ink-muted">{section}</p>
        <h1 className="mt-1 text-title text-ink">{title}</h1>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Skeleton className="h-11 w-28 rounded-2xl" />
        <Skeleton className="h-11 w-60 rounded-2xl" />
        <Skeleton className="h-11 w-11 rounded-2xl" />
      </div>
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
}: {
  section: string;
  title: string;
  columns: string[];
  rows?: number;
}) {
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">Loading {title}…</span>
      <HeaderSkeleton section={section} title={title} />
      <Card>
        <Skeleton className="h-4 w-48" />
        <Skeleton className="mt-2 h-3 w-80 max-w-full" />
        <TableSkeleton columns={columns} rows={rows} />
      </Card>
    </div>
  );
}
