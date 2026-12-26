import { TopupStatus, topupStatusAdminLabel } from "@norte/shared";
import Link from "next/link";

import { buttonClass } from "@/components/ui/button";
import { filterSelectClass } from "@/components/ui/field";
import type { XenditFilter } from "@/lib/admin/xendit-filter";

/** A plain GET form: the filter lives in the URL, so it works without client code and can be shared. */
export function XenditFilterForm({ filter, maxDay }: { filter: XenditFilter; maxDay: string }) {
  const active = filter.status !== null || filter.day !== null;
  return (
    <form method="get" action="/topups" className="flex flex-wrap items-end gap-2">
      {/* Comes back to this tab. */}
      <input type="hidden" name="tab" value="xendit" />
      <div className="flex flex-col gap-1">
        <label htmlFor="xendit-status" className="text-xs font-semibold text-ink">
          Status
        </label>
        <select id="xendit-status" key={`status-${filter.status}`} name="status" defaultValue={filter.status ?? ""} className={filterSelectClass}>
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
        <input id="xendit-day" key={`day-${filter.day}`} name="day" type="date" max={maxDay} defaultValue={filter.day ?? ""} className={filterSelectClass} />
      </div>
      <button type="submit" className={buttonClass("outline", "sm", "h-10")}>
        Filter
      </button>
      {active ? (
        <Link href="/topups?tab=xendit" className={buttonClass("quiet", "sm", "h-10")}>
          Clear
        </Link>
      ) : null}
    </form>
  );
}
