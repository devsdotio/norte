import { MapPin, type LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

export type HeaderStat = {
  label: string;
  value: string;
  /** Small line under the value, e.g. the time window. */
  note?: string;
  icon?: LucideIcon;
  /** Where the number is handled: a page, or a section of this one (#id). */
  href?: string;
  /** "accent" = Sunset Coral icon: the number that needs someone to act. */
  tone?: "default" | "accent";
};

type AdminHeaderProps = {
  section: string;
  title: string;
  /** Page-level actions, right-aligned (e.g. a primary Button). */
  actions?: React.ReactNode;
  /** The page's key numbers, as tiles under the title bar. */
  stats?: HeaderStat[];
};

/** Columns for a row of stat tiles; the skeleton uses the same so nothing jumps. */
export function statGrid(count: number): string {
  return cn(
    "mb-4 grid gap-3 sm:grid-cols-2",
    count >= 6 ? "lg:grid-cols-3 2xl:grid-cols-6" : count === 5 ? "lg:grid-cols-5" : count === 4 ? "xl:grid-cols-4" : count === 3 ? "lg:grid-cols-3" : "",
  );
}

/** The flat Electric Blue title bar, shared with the skeleton. */
export const titleBar = "sticky top-0 z-20 mb-4 flex flex-wrap items-end justify-between gap-3 rounded-b-2xl bg-info px-5 py-5 text-white lg:px-6";

/** Page header: a sticky flat Electric Blue title bar, then the page's numbers as outlined tiles scrolling beneath it. */
export function AdminHeader({ section, title, actions, stats }: AdminHeaderProps) {
  return (
    <>
      <header className={titleBar}>
        <div>
          <p className="flex items-center gap-2 text-caption">
            {section}
            <span aria-hidden className="h-1 w-1 rounded-full bg-white/60" />
            <span className="inline-flex items-center gap-1">
              <MapPin aria-hidden className="h-3.5 w-3.5" />
              Bogo City
            </span>
          </p>
          <h1 className="mt-1 text-display text-white">{title}</h1>
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-3">{actions}</div> : null}
      </header>

      {stats && stats.length > 0 ? <AdminHeaderStats stats={stats} /> : null}
    </>
  );
}

/** Outlined key-number tiles beneath the sticky blue title bar. Exported for progressive Dashboard streaming. */
export function AdminHeaderStats({ stats }: { stats: HeaderStat[] }) {
  return (
    <ul className={statGrid(stats.length)} aria-label="Key numbers">
      {stats.map((stat) => (
        <li key={stat.label}>
          <StatTile stat={stat} />
        </li>
      ))}
    </ul>
  );
}

function StatTile({ stat }: { stat: HeaderStat }) {
  const Icon = stat.icon;
  const tile = "flex h-full min-w-0 items-start gap-3 rounded-2xl bg-surface-card p-4 shadow-rim";
  const body = (
    <>
      {Icon ? (
        <span
          className={cn(
            "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
            stat.tone === "accent" ? "bg-accent text-accent-fg" : "bg-info-soft text-info-ink",
          )}
        >
          <Icon aria-hidden className="h-[18px] w-[18px]" />
        </span>
      ) : null}
      <span className="min-w-0 flex-1">
        <span className="block text-caption text-ink-muted">{stat.label}</span>
        <span className="block break-words text-title tabular-nums text-ink">{stat.value}</span>
        {stat.note ? <span className="mt-0.5 block text-xs text-ink-muted">{stat.note}</span> : null}
      </span>
    </>
  );
  // A plain anchor: these are jumps within a page.
  return stat.href ? (
    <a href={stat.href} className={cn(tile, "transition-colors duration-fast hover:bg-surface-lavender")}>
      {body}
    </a>
  ) : (
    <div className={tile}>{body}</div>
  );
}
