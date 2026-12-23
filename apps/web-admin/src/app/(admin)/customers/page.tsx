import { AdminHeader } from "@/components/admin/header";
import { CustomersTable } from "@/components/customers/customers-table";
import { Card, CardTitle } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import {
  CUSTOMERS_SHOWN,
  fetchCustomerStatusEvents,
  fetchCustomers,
  type CustomerRow,
  type CustomerStatusEvent,
} from "@/lib/admin/customers";
import { friendlyAdminError } from "@/lib/friendly-error";

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ highlight?: string | string[] }>;
}) {
  const { highlight } = await searchParams;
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
                  value: more ? `${CUSTOMERS_SHOWN}+` : String(rows.length),
                  note: more ? `newest ${CUSTOMERS_SHOWN} shown` : "signed up or ordered",
                },
                {
                  label: "Suspended",
                  value: String(suspended),
                  note: "can't order",
                  tone: suspended ? "accent" : "default",
                },
                {
                  label: "No-shows",
                  value: String(noShows),
                  note: flagged ? `${flagged} flagged for wrong pins` : "cases settled as the customer's fault",
                  tone: noShows ? "accent" : "default",
                },
              ]
        }
      />
      <Card>
        <CardTitle className="mb-1">Customers</CardTitle>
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
            <CustomersTable rows={rows} events={events} highlightId={highlightId} />
          </>
        )}
      </Card>
    </>
  );
}
