import { Search, SearchX } from "lucide-react";
import Link from "next/link";

import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/notice";

/** Search above a list. A plain GET form like OnlineFilterForm: the search lives in the URL. */
export function SearchForm({
  action,
  query,
  label,
  placeholder,
  filtered = query !== "",
  tab,
  children,
}: {
  action: string;
  query: string;
  /** Accessible name of the box. */
  label: string;
  placeholder: string;
  /** Shows Clear; pass it when `children` hold another filter. */
  filtered?: boolean;
  /** The tab this search sits on, so its results open there. */
  tab?: string;
  /** Extra filters, between the box and the button. */
  children?: React.ReactNode;
}) {
  return (
    <form method="get" action={action} role="search" className="flex flex-wrap items-center gap-2">
      {tab ? <input type="hidden" name="tab" value={tab} /> : null}
      <div className="relative min-w-0 flex-1 basis-60 sm:max-w-sm">
        <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
        <input
          type="search"
          name="q"
          key={query}
          defaultValue={query}
          aria-label={label}
          placeholder={placeholder}
          autoComplete="off"
          className="h-10 w-full rounded-xl border border-field bg-surface-card pl-9 pr-3 text-sm text-ink outline-none transition duration-fast placeholder:text-ink-muted focus:border-info focus:ring-4 focus:ring-info/15"
        />
      </div>
      {children}
      <button type="submit" className={buttonClass("outline", "sm", "h-10")}>
        Search
      </button>
      {filtered ? (
        <Link href={tab ? `${action}?tab=${tab}` : action} className={buttonClass("quiet", "sm", "h-10")}>
          Clear
        </Link>
      ) : null}
    </form>
  );
}

/** Nothing matched the search: say so, and offer the way back to the full list. */
export function NoMatches({ action, children }: { action: string; children: React.ReactNode }) {
  return (
    <EmptyState
      icon={SearchX}
      title="No matches"
      action={
        <Link href={action} className={buttonClass("outline", "sm")}>
          Clear search
        </Link>
      }
    >
      {children}
    </EmptyState>
  );
}
