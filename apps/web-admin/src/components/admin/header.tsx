import { Bell, ChevronDown, Search } from "lucide-react";

type AdminHeaderProps = {
  section: string;
  title: string;
};

export function AdminHeader({ section, title }: AdminHeaderProps) {
  return (
    <header className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{section}</p>
        <h1 className="font-display text-2xl font-bold tracking-tight text-brand-graphite">{title}</h1>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2 rounded-2xl border border-surface-muted bg-white px-3 py-2 text-sm text-slate-600 shadow-soft">
          <span>Bogo City</span>
          <ChevronDown className="h-4 w-4 text-slate-400" />
        </div>
        <div className="flex min-w-[200px] flex-1 items-center gap-2 rounded-2xl border border-surface-muted bg-white px-3 py-2 shadow-soft lg:max-w-xs">
          <Search className="h-4 w-4 text-slate-400" />
          <input
            type="search"
            placeholder="Search riders, errands…"
            className="w-full bg-transparent text-sm outline-none placeholder:text-slate-400"
          />
        </div>
        <button
          type="button"
          className="relative flex h-10 w-10 items-center justify-center rounded-2xl border border-surface-muted bg-white shadow-soft"
          aria-label="Notifications"
        >
          <Bell className="h-[18px] w-[18px] text-slate-600" />
          <span className="absolute -right-0.5 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-service-pabili text-[10px] font-bold text-white">
            3
          </span>
        </button>
      </div>
    </header>
  );
}