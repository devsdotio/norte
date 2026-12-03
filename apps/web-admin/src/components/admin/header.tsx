import { Bell, MapPin, Search } from "lucide-react";

type AdminHeaderProps = {
  section: string;
  title: string;
  /** Page-level actions, right-aligned (e.g. a primary Button). */
  actions?: React.ReactNode;
};

/*
 * Search and notifications are not wired yet. They are shown disabled with a
 * "soon" hint rather than as controls that silently do nothing, and there's
 * no made-up unread count.
 */
export function AdminHeader({ section, title, actions }: AdminHeaderProps) {
  return (
    <header className="mb-6 flex animate-fade-in flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
      <div>
        <p className="text-micro uppercase text-ink-muted">{section}</p>
        <h1 className="mt-1 text-title text-ink">{title}</h1>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {actions}
        <span className="inline-flex h-11 items-center gap-2 rounded-2xl bg-surface-card bg-sheen-light px-3 text-sm font-medium text-ink-muted shadow-button-outline">
          <MapPin aria-hidden className="h-4 w-4 text-accent" />
          Bogo City
        </span>
        <label className="flex h-11 min-w-[200px] flex-1 cursor-not-allowed items-center gap-2 rounded-2xl bg-surface-muted px-3 shadow-well lg:max-w-xs">
          <Search aria-hidden className="h-4 w-4 text-ink-subtle" />
          <span className="sr-only">Search (coming soon)</span>
          <input
            type="search"
            disabled
            placeholder="Search — coming soon"
            className="w-full cursor-not-allowed bg-transparent text-sm outline-none placeholder:text-ink-subtle"
          />
        </label>
        <button
          type="button"
          disabled
          title="Notifications — coming soon"
          aria-label="Notifications (coming soon)"
          className="flex h-11 w-11 items-center justify-center rounded-2xl bg-surface-card bg-sheen-light text-ink-subtle shadow-button-outline"
        >
          <Bell aria-hidden className="h-[18px] w-[18px]" />
        </button>
      </div>
    </header>
  );
}
