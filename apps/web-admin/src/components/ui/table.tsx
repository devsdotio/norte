import { cn } from "@/lib/utils";

/**
 * Data table frame shared by the admin lists: a recessed well holding a white
 * sheet, a sticky lavender header, quiet row hover.
 */
export function TableFrame({
  minWidth,
  label,
  className,
  children,
}: {
  /** Horizontal scroll kicks in below this width (px). */
  minWidth: number;
  /** Accessible name for the table. */
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      // Focusable so keyboard users can scroll a wide table sideways.
      tabIndex={0}
      role="region"
      aria-label={label}
      className={cn("mt-4 overflow-x-auto rounded-2xl bg-surface-card shadow-well", className)}
    >
      <table className="w-full text-left text-sm" style={{ minWidth }}>
        {children}
      </table>
    </div>
  );
}

export const tableHead =
  "sticky top-0 bg-surface-lavender text-xs font-semibold text-ink-muted [&_th]:whitespace-nowrap [&_th]:px-4 [&_th]:py-3 [&_th]:font-semibold";

export const tableBody =
  "divide-y divide-line [&_td]:px-4 [&_td]:py-3 [&_tr]:text-ink [&_tr]:transition-colors [&_tr]:duration-fast [&_tr:hover]:bg-surface/70";
