import { TopupStatus, topupStatusAdminLabel } from "@norte/shared";
import Link from "next/link";

import { buttonClass } from "@/components/ui/button";
import type { XenditFilter } from "@/lib/admin/xendit-filter";

const fieldClass =
  "h-9 rounded-xl border border-transparent bg-surface-muted px-2.5 text-xs text-ink shadow-well outline-none " +
  "transition duration-fast focus:border-info focus:bg-surface-card focus:shadow-none focus:ring-4 focus:ring-info/15";

/** A plain GET form: the filter lives in the URL, so it works without client code and can be shared. */
export function XenditFilterForm({ filter, maxDay }: { filter: XenditFilter; maxDay: string }) {
  const active = filter.status !== null || filter.day !== null;
  return (
    <form method="get" action="/topups" className="mb-3 flex flex-wrap items-end gap-2">
      <div className="flex flex-col gap-1">
        <label htmlFor="xendit-status" className="text-xs font-semibold text-ink">
          Status
        </label>
        <select id="xendit-status" name="status" defaultValue={filter.status ?? ""} className={fieldClass}>
          <option value="">All</option>
          {Object.values(TopupStatus).map((status) => (
            <option key={status} value={status}>
              {status === TopupStatus.Pending ? "Waiting for payment" : topupStatusAdminLabel[status]}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="xendit-day" className="text-xs font-semibold text-ink">
          Started on (Manila)
        </label>
        <input id="xendit-day" name="day" type="date" max={maxDay} defaultValue={filter.day ?? ""} className={fieldClass} />
      </div>
      <button type="submit" className={buttonClass("outline", "sm")}>
        Filter
      </button>
      {active ? (
        <Link href="/topups" className={buttonClass("quiet", "sm")}>
          Clear
        </Link>
      ) : null}
    </form>
  );
}
