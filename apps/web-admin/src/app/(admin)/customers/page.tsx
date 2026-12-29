import { Ban, Star, UserRound, UserRoundX } from "lucide-react";

import { AdminHeader } from "@/components/admin/header";
import { CustomersTable } from "@/components/customers/customers-table";
import { RatingsFeedTable } from "@/components/ratings/rating-history";
import { Notice } from "@/components/ui/notice";
import { NoMatches, SearchForm } from "@/components/ui/search-form";
import { TableCard } from "@/components/ui/table";
import { Tabs } from "@/components/ui/tabs";
import {
  CUSTOMERS_SHOWN,
  fetchCustomerStatusEvents,
  fetchCustomers,
  type CustomerRow,
  type CustomerStatusEvent,
} from "@/lib/admin/customers";
import { matchesQuery, queryParam } from "@/lib/admin/list-search";
import type { RatingHistoryEntry, RatingSummary } from "@/lib/admin/rating-history";
import { fetchRatingsForRatees, fetchRatingsGivenBy, fetchRecentRatingsFeed } from "@/lib/admin/ratings";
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
  let ratingsReceived: Map<string, RatingSummary> | undefined;
  let ratingsGiven: Map<string, RatingSummary> | undefined;
  let ratingsFeed: { entries: RatingHistoryEntry[]; lowCount: number } | undefined;
  let ratingsError: string | null = null;

  try {
    ({ rows, more } = await fetchCustomers());
  } catch (e) {
    loadError = friendlyAdminError(e, "We couldn't load the customers. Refresh the page to try again.");
  }

  // History and ratings load separately: if either fails, the list and controls still work.
  if (!loadError) {
    const customerIds = rows.map((row) => row.id);
    const [eventsResult, ratingsResult] = await Promise.allSettled([
      fetchCustomerStatusEvents(customerIds),
      Promise.all([
        fetchRatingsForRatees(customerIds, "rider"),
        fetchRatingsGivenBy(customerIds, "customer"),
        fetchRecentRatingsFeed("rider", 150),
      ]),
    ]);

    if (eventsResult.status === "fulfilled") {
      events = eventsResult.value;
    } else {
      eventsError = friendlyAdminError(
        eventsResult.reason,
        "We couldn't load the suspend history. Refresh the page to try again.",
      );
    }

    if (ratingsResult.status === "fulfilled") {
      [ratingsReceived, ratingsGiven, ratingsFeed] = ratingsResult.value;
    } else {
      ratingsError = friendlyAdminError(
        ratingsResult.reason,
        "We couldn't load ratings and feedback. Refresh the page to try again.",
      );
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
      {eventsError ? (
        <Notice tone="warning" title="History not shown" className="mb-4">
          {eventsError}
        </Notice>
      ) : null}
      {ratingsError ? (
        <Notice tone="warning" title="Ratings not shown" className="mb-4">
          {ratingsError}
        </Notice>
      ) : null}
      {loadError ? (
        <Notice tone="danger" title="Couldn't load customers">
          {loadError}
        </Notice>
      ) : (
        <Tabs
          label="Customers sections"
          tabs={[
            {
              id: "all",
              icon: <UserRound />,
              label: "All customers",
              content: (
                <TableCard
                  icon={UserRound}
                  title="All customers"
                  description="Open a customer to see their track record, ratings, feedback given to riders and suspend history. A suspended customer can't order until reinstated."
                  toolbar={
                    rows.length > 0 ? (
                      <SearchForm
                        action="/customers"
                        query={query}
                        label="Search customers"
                        placeholder="Name or phone, e.g. 0917 123 4567"
                      />
                    ) : null
                  }
                >
                  {query && shown.length === 0 && rows.length > 0 ? (
                    <NoMatches action="/customers">
                      No customer {more ? `among the newest ${CUSTOMERS_SHOWN} ` : ""}has that name or phone.
                    </NoMatches>
                  ) : (
                    <CustomersTable
                      rows={shown}
                      events={events}
                      ratingsReceived={ratingsReceived}
                      ratingsGiven={ratingsGiven}
                      highlightId={highlightId}
                    />
                  )}
                </TableCard>
              ),
            },
            {
              id: "feedback",
              icon: <Star />,
              label: "Ratings & feedback",
              waiting: ratingsFeed?.lowCount ?? 0,
              content: (
                <TableCard
                  icon={Star}
                  title="Ratings & feedback"
                  description="Blind ratings riders left about customers after delivered errands, newest first. Written notes are visible to admins only. Badge counts low ratings (2★ or below)."
                >
                  {ratingsError ? (
                    <Notice tone="danger" title="Couldn't load ratings">
                      {ratingsError}
                    </Notice>
                  ) : (
                    <RatingsFeedTable entries={ratingsFeed?.entries ?? []} subject="customer" />
                  )}
                </TableCard>
              ),
            },
          ]}
        />
      )}
    </>
  );
}
