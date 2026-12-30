import {
  Ban,
  CalendarDays,
  CircleCheck,
  Gauge,
  History,
  MapPinOff,
  MessageSquareText,
  PackageCheck,
  Phone,
  Sparkles,
  Star,
  UserRound,
  UserX,
} from "lucide-react";

import { when } from "@/components/credit/money";
import { RatingCell, RatingHistorySection } from "@/components/ratings/rating-history";
import { Badge } from "@/components/ui/badge";
import { Avatar, Details, KeyFacts, Person, SheetSection, Timeline } from "@/components/ui/details";
import { DetailsSheet } from "@/components/ui/modal";
import { EmptyState } from "@/components/ui/notice";
import { TableFrame, rowActions, tableBody, tableHead } from "@/components/ui/table";
import type { CustomerRow, CustomerStatusEvent } from "@/lib/admin/customers";
import { EMPTY_RATING_SUMMARY, type RatingSummary } from "@/lib/admin/rating-history";
import { cn, formatPhone } from "@/lib/utils";

import { CustomerStatusControl } from "./customer-status-control";

function StatusBadge({ row }: { row: CustomerRow }) {
  return (
    <Badge tone={row.status === "suspended" ? "danger" : "success"} icon={row.status === "suspended" ? Ban : CircleCheck}>
      {row.status === "suspended" ? "Suspended" : "Active"}
    </Badge>
  );
}

function NewBadge() {
  return (
    <Badge tone="info" icon={Sparkles}>
      New
    </Badge>
  );
}

export function CustomersTable({
  rows,
  events,
  ratingsReceived,
  ratingsGiven,
  highlightId,
}: {
  rows: CustomerRow[];
  /** Missing when history couldn't be loaded. */
  events?: Map<string, CustomerStatusEvent[]>;
  /** Missing when ratings couldn't be loaded. */
  ratingsReceived?: Map<string, RatingSummary>;
  /** Missing when ratings couldn't be loaded. */
  ratingsGiven?: Map<string, RatingSummary>;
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
    <TableFrame minWidth={860} label="Customers">
      <thead className={tableHead}>
        <tr>
          <th>Customer</th>
          <th>Joined</th>
          <th>Status</th>
          <th className="text-right">Delivered</th>
          <th className="text-right">No-shows</th>
          <th className="text-right">Wrong pins</th>
          <th className="text-right">Rating</th>
          <th>
            <span className="sr-only">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody className={tableBody}>
        {ordered.map((row) => {
          const control = <CustomerStatusControl customerId={row.id} name={row.name} status={row.status} />;
          return (
            <tr
              key={row.id}
              id={`customer-${row.id}`}
              aria-current={row.id === highlightId ? "true" : undefined}
              className={cn(row.id === highlightId && "bg-info-soft/60")}
            >
              <td>
                <DetailsSheet
                  trigger={<Person avatar name={row.name} phone={row.phone} />}
                  icon={<Avatar name={row.name} className="h-full w-full rounded-2xl text-sm" />}
                  title={row.name}
                  description={
                    <span className="flex flex-wrap gap-1.5">
                      <StatusBadge row={row} />
                      {row.delivered === 0 ? <NewBadge /> : null}
                    </span>
                  }
                  footer={control}
                >
                  <SheetSection icon={Gauge} title="Track record">
                    <KeyFacts
                      items={[
                        { icon: PackageCheck, label: "Delivered", value: row.delivered },
                        { icon: UserX, label: "No-shows", value: row.noShows, tone: row.noShows > 0 ? "danger" : "default" },
                        {
                          icon: MapPinOff,
                          label: "Wrong pins",
                          value: row.wrongPins,
                          note: row.flagged ? "review their pins" : null,
                          tone: row.flagged ? "warning" : "default",
                        },
                      ]}
                    />
                    <p className="mt-3 text-xs text-ink-muted">
                      No-shows are cancelled errands ops settled as the customer&apos;s fault. Riders see delivered and
                      no-shows; only admins see wrong-pin reports.
                    </p>
                  </SheetSection>
                  <SheetSection icon={Star} title="Ratings from riders">
                    <RatingHistorySection
                      summary={ratingsReceived ? (ratingsReceived.get(row.id) ?? EMPTY_RATING_SUMMARY) : undefined}
                      mode="customer_received"
                      emptyTitle="No rider ratings yet"
                      emptyHint="Ratings riders leave after delivered errands appear here."
                    />
                  </SheetSection>
                  <SheetSection icon={MessageSquareText} title="Feedback given to riders">
                    <RatingHistorySection
                      summary={ratingsGiven ? (ratingsGiven.get(row.id) ?? EMPTY_RATING_SUMMARY) : undefined}
                      mode="customer_given"
                      emptyTitle="No feedback given yet"
                      emptyHint="Ratings and notes this customer left for riders appear here."
                    />
                  </SheetSection>
                  <SheetSection icon={UserRound} title="Account">
                    <Details
                      items={[
                        ["Phone", row.phone ? formatPhone(row.phone) : "—", Phone],
                        ["Joined", when(row.joinedAt), CalendarDays],
                      ]}
                    />
                  </SheetSection>
                  <SheetSection icon={History} title="Suspend history">
                    {events ? (
                      <Timeline
                        items={(events.get(row.id) ?? []).map((item) => ({
                          id: item.id,
                          title: item.to === "suspended" ? "Suspended" : "Reinstated",
                          bad: item.to === "suspended",
                          when: when(item.createdAt),
                          note: item.reason,
                        }))}
                      />
                    ) : (
                      <p className="text-sm text-ink-muted">Couldn&apos;t be loaded. Refresh the page to try again.</p>
                    )}
                  </SheetSection>
                </DetailsSheet>
              </td>
              <td className="whitespace-nowrap text-ink-muted">{when(row.joinedAt)}</td>
              <td>
                <StatusBadge row={row} />
              </td>
              <td className="text-right tabular-nums">
                {row.delivered > 0 ? <span className="font-semibold">{row.delivered}</span> : <NewBadge />}
              </td>
              <td
                className="text-right tabular-nums text-ink-muted"
              >
                {row.noShows > 0 ? (
                  <Badge tone="danger" icon={UserX}>
                    {row.noShows}
                  </Badge>
                ) : (
                  row.noShows
                )}
              </td>
              <td className="whitespace-nowrap text-right tabular-nums">
                {row.flagged ? (
                  <Badge tone="warning" icon={MapPinOff}>
                    {row.wrongPins} · review
                  </Badge>
                ) : (
                  <span className="text-ink-muted">{row.wrongPins}</span>
                )}
              </td>
              <td className="text-right">
                <RatingCell summary={ratingsReceived?.get(row.id)} />
              </td>
              <td className={rowActions}>{control}</td>
            </tr>
          );
        })}
      </tbody>
    </TableFrame>
  );
}
