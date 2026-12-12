import { Bell, MapPin, Search } from "lucide-react";

import { cn } from "@/lib/utils";

export type HeaderStat = {
  label: string;
  value: string;
  /** Small line under the value, e.g. the time window. */
  note?: string;
  /** "accent" = Sunset Coral value: the number that needs someone to act. */
  tone?: "default" | "accent";
};

type AdminHeaderProps = {
  section: string;
  title: string;
  /** Page-level actions, right-aligned (e.g. a primary Button). */
  actions?: React.ReactNode;
  /** The page's key numbers, shown as raised tiles inside the header. */
  stats?: HeaderStat[];
};

/**
 * Page header: the web twin of the mobile AppHeader — a Graphite Navy block
 * pinned to the top of the window with soft rounded bottom corners, title in
 * display weight, and the page's numbers as raised tiles (mobile StatTile).
 *
 * Search and notifications are not wired yet. They are shown disabled with a
 * "soon" hint rather than as controls that silently do nothing, and there's
 * no made-up unread count.
 */
export function AdminHeader({ section, title, actions, stats }: AdminHeaderProps) {
  return (
    <header className="relative mb-6 animate-fade-in overflow-hidden rounded-b-4xl bg-graphite bg-sheen-dark px-5 pb-6 pt-5 text-white shadow-header lg:px-7">
      <HeaderGlow />
      <div className="relative flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <p className="flex items-center gap-2 text-caption text-graphite-fg">
          <span>{section}</span>
          <span aria-hidden className="h-1 w-1 rounded-full bg-graphite-muted" />
          <span className="inline-flex items-center gap-1">
            <MapPin aria-hidden className="h-3.5 w-3.5 text-accent" />
            Bogo City
          </span>
        </p>
        <div className="flex items-center gap-2">
          <label className="flex h-10 min-w-0 flex-1 cursor-not-allowed items-center gap-2 rounded-2xl bg-graphite-raised px-3 shadow-well-dark lg:w-64 lg:flex-none">
            <Search aria-hidden className="h-4 w-4 shrink-0 text-graphite-muted" />
            <span className="sr-only">Search (coming soon)</span>
            <input
              type="search"
              disabled
              placeholder="Search — coming soon"
              className="w-full min-w-0 cursor-not-allowed bg-transparent text-sm text-white outline-none placeholder:text-graphite-muted"
            />
          </label>
          <button
            type="button"
            disabled
            title="Notifications — coming soon"
            aria-label="Notifications (coming soon)"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-graphite-raised text-graphite-muted shadow-tile"
          >
            <Bell aria-hidden className="h-[18px] w-[18px]" />
          </button>
        </div>
      </div>

      <div className="relative mt-5 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <h1 className="text-display text-white">{title}</h1>
        {actions ? <div className="flex flex-wrap items-center gap-3">{actions}</div> : null}
      </div>

      {stats && stats.length > 0 ? (
        <dl
          className={cn(
            "relative mt-5 grid gap-2.5 sm:grid-cols-2",
            stats.length >= 5 ? "xl:grid-cols-5" : stats.length === 4 ? "xl:grid-cols-4" : stats.length === 3 ? "lg:grid-cols-3" : "",
          )}
        >
          {stats.map((stat, i) => (
            <StatTile key={stat.label} stat={stat} index={i} />
          ))}
        </dl>
      ) : null}
    </header>
  );
}

function StatTile({ stat, index }: { stat: HeaderStat; index: number }) {
  return (
    <div
      className={cn(
        "flex min-w-0 animate-rise-in flex-col rounded-2xl bg-graphite-raised bg-sheen-dark px-4 py-3.5 shadow-tile",
        `stagger-${Math.min(index + 1, 6)}`,
      )}
    >
      <dt className="text-caption text-graphite-muted">{stat.label}</dt>
      <dd
        className={cn(
          "mt-1 truncate text-title tabular-nums",
          stat.tone === "accent" ? "text-accent" : "text-white",
        )}
      >
        {stat.value}
      </dd>
      {stat.note ? <dd className="mt-0.5 truncate text-caption text-graphite-fg/80">{stat.note}</dd> : null}
    </div>
  );
}

/** Faint coral/blue light in the block's corner, like the sign-in hero. Decorative. */
export function HeaderGlow() {
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute -right-24 -top-32 h-72 w-72 rounded-full bg-info/25 blur-3xl"
    />
  );
}
