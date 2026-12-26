import { Ban, UserRound, UserRoundX } from "lucide-react";

import { AdminHeader } from "@/components/admin/header";
import { CustomersTable } from "@/components/customers/customers-table";
import { Card, CardTitle } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { NoMatches, SearchForm } from "@/components/ui/search-form";
import {
  CUSTOMERS_SHOWN,
  fetchCustomerStatusEvents,
  fetchCustomers,
  type CustomerRow,
  type CustomerStatusEvent,
} from "@/lib/admin/customers";
import { matchesQuery, queryParam } from "@/lib/admin/list-search";
import { friendlyAdminError } from "@/lib/friendly-error";

export const metadata = { title: "Customers" };

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ highlight?: string | string[]; q?: string | string[] }>;
}) {
  const { highlight, q } = await searchParams;
  const query = queryParam(q);
  const highlightId = typeof highlight === "string" ? highlight : null;

  let rows: CustomerRow[] = [];
  let more = false;
  let loadError: string | null = null;
  let events: Map<string, CustomerStatusEvent[]> | undefined;
  let eventsError: string | null = null;

  try {
    ({ rows, more } = await fetchCustomers());
  } catch (e) {
    loadError = friendlyAdminError(e, "We couldn't load the customers. Refresh the page to try again.");
  }

  // History is its own read: if it fails, the list and controls still work.
  if (!loadError) {
    try {
      events = await fetchCustomerStatusEvents(rows.map((row) => row.id));
    } catch (e) {
      eventsError = friendlyAdminError(e, "We couldn't load the suspend history. Refresh the page to try again.");
    }
  }

  const suspended = rows.filter((row) => row.status === "suspended").length;
  const noShows = rows.reduce((sum, row) => sum + row.noShows, 0);
  const flagged = rows.filter((row) => row.flagged).length;

  const shown = rows.filter((row) => matchesQuery(query, [row.name, row.phone]));

  return (
    <>
      <AdminHeader
        section="Operations"
        title="Customers"
        stats={
          loadError
            ? undefined
            : [
                {
                  label: "Customers",
                  icon: UserRound,
                  value: more ? `${CUSTOMERS_SHOWN}+` : String(rows.length),
                  note: more ? `newest ${CUSTOMERS_SHOWN} shown` : "signed up or ordered",
                },
                {
                  label: "Suspended",
                  icon: Ban,
                  value: String(suspended),
                  note: "can't order",
                  tone: suspended ? "accent" : "default",
                },
                {
                  label: "No-shows",
                  icon: UserRoundX,
                  value: String(noShows),
                  note: flagged ? `${flagged} flagged for wrong pins` : "cases settled as the customer's fault",
                  tone: noShows ? "accent" : "default",
                },
              ]
        }
      />
      <Card>
        <CardTitle icon={UserRound} className="mb-1">Customers</CardTitle>
        <p className="mb-2 text-xs text-ink-muted">
          &ldquo;No-shows&rdquo; are cancelled errands ops settled as the customer&apos;s fault. Riders see the
          delivered count and no-shows; only admins see wrong-pin reports. A suspended customer can&apos;t order until
          reinstated.
        </p>

        {loadError ? (
          <Notice tone="danger" title="Couldn't load customers" className="mt-4">
            {loadError}
          </Notice>
        ) : (
          <>
            {eventsError ? (
              <Notice tone="warning" title="History not shown" className="mt-2">
                {eventsError}
              </Notice>
            ) : null}
            {rows.length > 0 ? (
              <SearchForm
                action="/customers"
                query={query}
                label="Search customers"
                placeholder="Name or phone, e.g. 0917 123 4567"
              />
            ) : null}
            {query && shown.length === 0 && rows.length > 0 ? (
              <NoMatches action="/customers">
                No customer {more ? `among the newest ${CUSTOMERS_SHOWN} ` : ""}has that name or phone.
              </NoMatches>
            ) : (
              <CustomersTable rows={shown} events={events} highlightId={highlightId} />
            )}
          </>
        )}
      </Card>
    </>
  );
}
