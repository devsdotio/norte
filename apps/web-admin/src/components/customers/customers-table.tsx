import { UserRound } from "lucide-react";

import { when } from "@/components/credit/money";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/notice";
import { TableFrame, tableBody, tableHead } from "@/components/ui/table";
import type { CustomerRow, CustomerStatusEvent } from "@/lib/admin/customers";
import { cn } from "@/lib/utils";

import { CustomerStatusControl } from "./customer-status-control";

/** Collapsible suspend / reinstate history (customer_status_events), newest first. */
function History({ events }: { events: CustomerStatusEvent[] }) {
  if (events.length === 0) return null;
  return (
    <details className="mt-1 text-xs">
      <summary className="cursor-pointer select-none rounded-md py-1 text-ink-muted hover:text-ink">
        History ({events.length})
      </summary>
      <ol className="mt-1.5 space-y-1.5 border-l border-line pl-3">
        {events.map((item) => (
          <li key={item.id}>
            <p className={item.to === "suspended" ? "font-semibold text-danger" : "font-semibold text-ink"}>
              {item.to === "suspended" ? "Suspended" : "Reinstated"}
            </p>
            <p className="text-ink-muted">{when(item.createdAt)}</p>
            {item.reason ? <p className="text-ink-muted">“{item.reason}”</p> : null}
          </li>
        ))}
      </ol>
    </details>
  );
}

export function CustomersTable({
  rows,
  events,
  highlightId,
}: {
  rows: CustomerRow[];
  /** Missing when history couldn't be loaded. */
  events?: Map<string, CustomerStatusEvent[]>;
  /** From `?highlight=<id>` (links on cases and pin reports): shown first and tinted. */
  highlightId?: string | null;
}) {
  if (rows.length === 0) {
    return (
      <EmptyState icon={UserRound} title="No customers yet">
        Customers appear here after they sign up in the app.
      </EmptyState>
    );
  }

  const ordered = highlightId
    ? [...rows.filter((r) => r.id === highlightId), ...rows.filter((r) => r.id !== highlightId)]
    : rows;

  return (
    <TableFrame minWidth={900} label="Customers">
      <thead className={tableHead}>
        <tr>
          <th>Customer</th>
          <th>Joined</th>
          <th>Status</th>
          <th>Delivered</th>
          <th>No-shows</th>
          <th>Wrong pins</th>
          <th className="text-right">Account</th>
        </tr>
      </thead>
      <tbody className={tableBody}>
        {ordered.map((row) => (
          <tr
            key={row.id}
            id={`customer-${row.id}`}
            aria-current={row.id === highlightId ? "true" : undefined}
            className={cn(row.id === highlightId && "bg-info-soft/60")}
          >
            <td>
              <p className="font-semibold">{row.name}</p>
              <p className="text-xs text-ink-muted">{row.phone ?? "—"}</p>
              <History events={events?.get(row.id) ?? []} />
            </td>
            <td className="text-ink-muted">{when(row.joinedAt)}</td>
            <td>
              <Badge tone={row.status === "suspended" ? "danger" : "success"}>
                {row.status === "suspended" ? "Suspended" : "Active"}
              </Badge>
            </td>
            <td className="tabular-nums">
              {row.delivered > 0 ? row.delivered : <span className="text-ink-muted">New customer</span>}
            </td>
            <td className={cn("tabular-nums", row.noShows > 0 ? "font-semibold text-danger" : "text-ink-muted")}>
              {row.noShows}
            </td>
            <td className="tabular-nums">
              <span className={row.flagged ? "font-semibold text-danger" : "text-ink-muted"}>{row.wrongPins}</span>
              {row.flagged ? (
                <Badge tone="warning" className="ml-2">
                  Review pins
                </Badge>
              ) : null}
            </td>
            <td className="text-right">
              <CustomerStatusControl customerId={row.id} status={row.status} />
            </td>
          </tr>
        ))}
      </tbody>
    </TableFrame>
  );
}
