import type { LucideIcon } from "lucide-react";

import { Card, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/** A list as one surface: title and actions, search, the table edge to edge, then paging. */
export function TableCard({
  icon,
  title,
  description,
  actions,
  toolbar,
  footer,
  className,
  children,
}: {
  icon?: LucideIcon;
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  toolbar?: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Card className={cn("overflow-hidden p-0", className)}>
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
        <div className="min-w-0 max-w-3xl">
          <CardTitle icon={icon}>{title}</CardTitle>
          {description ? <p className="mt-1 text-xs text-ink-muted">{description}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {toolbar ? <div className="px-5 pb-4">{toolbar}</div> : null}
      {children}
      {footer ? <div className="border-t border-line px-5 py-3">{footer}</div> : null}
    </Card>
  );
}

/**
 * The scrolling part of a table. Long tables scroll inside it, so the column names stay in view.
 * `boxed` draws its own edge, for a table that isn't in a TableCard.
 */
export function TableFrame({
  minWidth,
  label,
  boxed = false,
  children,
}: {
  /** Horizontal scroll kicks in below this width (px). */
  minWidth: number;
  /** Accessible name for the table. */
  label: string;
  boxed?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      // Focusable so keyboard users can scroll a wide table sideways.
      tabIndex={0}
      role="region"
      aria-label={label}
      className={cn(
        "max-h-[calc(100dvh-8rem)] overflow-auto border-line focus-visible:-outline-offset-2",
        // Inset by the card's hairline, so the grey header doesn't paint over it.
        boxed ? "rounded-xl border" : "mx-px border-t",
      )}
    >
      <table className="w-full text-left text-sm" style={{ minWidth }}>
        {children}
      </table>
    </div>
  );
}

export const tableHead =
  "sticky top-0 z-10 bg-surface text-xs text-ink-muted [&_th]:whitespace-nowrap [&_th]:px-4 [&_th]:py-2.5 [&_th]:font-medium [&_th:first-child]:pl-5 [&_th:last-child]:pr-5";

/** Rows are positioned so a DetailsSheet button can cover them; links and `rowActions` sit above it. */
export const tableBody =
  "divide-y divide-line [&_td]:px-4 [&_td]:py-3 [&_td:first-child]:pl-5 [&_td:last-child]:pr-5 [&_td_a]:relative [&_td_a]:z-[1] " +
  "[&_tr]:relative [&_tr]:text-ink [&_tr]:transition-colors [&_tr]:duration-fast [&_tr:hover]:bg-surface/70";

/** The last cell of a row, holding its buttons. */
export const rowActions = "relative z-[1] whitespace-nowrap text-right [&>button+button]:ml-1.5";
