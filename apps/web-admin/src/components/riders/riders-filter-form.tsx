import { KycStatus } from "@norte/shared";
import Link from "next/link";

import { buttonClass } from "@/components/ui/button";
import { ridersHref, type PageWindow, type RidersFilter } from "@/lib/admin/riders-filter";

const fieldClass =
  "h-9 rounded-xl border border-field bg-surface-card px-2.5 text-xs text-ink outline-none " +
  "transition duration-fast focus:border-info focus:ring-4 focus:ring-info/15";

/** A plain GET form: the search lives in the URL, so it works without client code and can be shared. */
export function RidersFilterForm({ filter }: { filter: RidersFilter }) {
  const active = filter.q !== null || filter.status !== null;
  return (
    <form method="get" action="/riders" className="mb-3 flex flex-wrap items-end gap-2">
      <div className="flex flex-col gap-1">
        <label htmlFor="riders-q" className="text-xs font-semibold text-ink">
          Name or phone
        </label>
        <input
          id="riders-q"
          key={`q-${filter.q}`}
          name="q"
          type="search"
          maxLength={60}
          defaultValue={filter.q ?? ""}
          placeholder="e.g. Juan or 0917…"
          className={`${fieldClass} w-56`}
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="riders-status" className="text-xs font-semibold text-ink">
          KYC status
        </label>
        <select id="riders-status" key={`status-${filter.status}`} name="status" defaultValue={filter.status ?? ""} className={`${fieldClass} capitalize`}>
          <option value="">All</option>
          {Object.values(KycStatus).map((status) => (
            <option key={status} value={status}>
              {status}
            </option>
          ))}
        </select>
      </div>
      <button type="submit" className={buttonClass("outline", "sm")}>
        Search
      </button>
      {active ? (
        <Link href="/riders" className={buttonClass("quiet", "sm")}>
          Clear
        </Link>
      ) : null}
    </form>
  );
}

/** Previous / next links that keep the search. */
export function RidersPager({ filter, window, total }: { filter: RidersFilter; window: PageWindow; total: number }) {
  if (total === 0) return null;
  const first = window.from + 1;
  const last = Math.min(window.to + 1, total);
  return (
    <nav aria-label="Rider pages" className="mt-3 flex items-center justify-between gap-2 text-xs text-ink-muted">
      <span>
        {first}–{last} of {total}
      </span>
      {window.lastPage > 1 ? (
        <span className="flex gap-2">
          {window.hasPrev ? (
            <Link href={ridersHref({ ...filter, page: window.page - 1 })} className={buttonClass("outline", "sm")}>
              Previous
            </Link>
          ) : null}
          <span className="self-center">
            Page {window.page} of {window.lastPage}
          </span>
          {window.hasNext ? (
            <Link href={ridersHref({ ...filter, page: window.page + 1 })} className={buttonClass("outline", "sm")}>
              Next
            </Link>
          ) : null}
        </span>
      ) : null}
    </nav>
  );
}
