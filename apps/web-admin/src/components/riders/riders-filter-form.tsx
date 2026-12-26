import { KycStatus } from "@norte/shared";
import Link from "next/link";

import { buttonClass } from "@/components/ui/button";
import { filterSelectClass } from "@/components/ui/field";
import { SearchForm } from "@/components/ui/search-form";
import { ridersHref, type PageWindow, type RidersFilter } from "@/lib/admin/riders-filter";

/** Search plus KYC status; the filter lives in the URL. */
export function RidersFilterForm({ filter }: { filter: RidersFilter }) {
  return (
    <SearchForm
      action="/riders"
      query={filter.q ?? ""}
      label="Search riders"
      placeholder="Name or phone, e.g. Juan or 0917…"
      filtered={filter.q !== null || filter.status !== null}
    >
      <select
        key={`status-${filter.status}`}
        name="status"
        defaultValue={filter.status ?? ""}
        aria-label="KYC status"
        className={filterSelectClass}
      >
        <option value="">Any KYC status</option>
        {Object.values(KycStatus).map((status) => (
          <option key={status} value={status}>
            {status.charAt(0).toUpperCase() + status.slice(1)}
          </option>
        ))}
      </select>
    </SearchForm>
  );
}

/** Previous / next links that keep the search. */
export function RidersPager({ filter, window, total }: { filter: RidersFilter; window: PageWindow; total: number }) {
  const first = window.from + 1;
  const last = Math.min(window.to + 1, total);
  return (
    <nav aria-label="Rider pages" className="flex items-center justify-between gap-2 text-xs text-ink-muted">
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
