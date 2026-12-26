import { Banknote, ClipboardList, HandCoins, Hourglass, KeyRound, MapPinOff, MessageSquareWarning, PackageOpen } from "lucide-react";

import { AdminHeader } from "@/components/admin/header";
import { BudgetRequestsTable } from "@/components/errands/budget-requests-table";
import { CancelCasesTable } from "@/components/errands/cancel-cases-table";
import { ErrandsTable } from "@/components/errands/errands-table";
import { HandoffReviewsTable } from "@/components/errands/handoff-reviews-table";
import { MessageReportsTable } from "@/components/errands/message-reports-table";
import { PinReportsTable } from "@/components/errands/pin-reports-table";
import { Card, CardTitle } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { NoMatches, SearchForm } from "@/components/ui/search-form";
import { fetchPendingBudgetRequests } from "@/lib/admin/budget-requests";
import { isOpenErrandStatus, RECENT_ERRANDS_SHOWN } from "@/lib/admin/errand-list";
import { fetchOpenMessageReports } from "@/lib/admin/errand-chat";
import { fetchOpenCancelCases, fetchOpsErrands, fetchReceipts } from "@/lib/admin/errands";
import { fetchOpenHandoffReviews } from "@/lib/admin/handoff-reviews";
import { matchesQuery, queryParam } from "@/lib/admin/list-search";
import { fetchDropoffPhotoUrls, fetchOpenPinReports } from "@/lib/admin/pin-reports";
import { friendlyAdminError } from "@/lib/friendly-error";

/** The status filter, in the order the select shows it. */
const SHOW = { open: "Open", delivered: "Delivered", cancelled: "Cancelled" } as const;

export const metadata = { title: "Errands" };

export default async function ErrandsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[]; show?: string | string[] }>;
}) {
  const params = await searchParams;
  const query = queryParam(params.q);
  const show = queryParam(params.show);
  const [errands, cases, pins, reports, budgets, handoffs] = await Promise.allSettled([
    fetchOpsErrands(),
    fetchOpenCancelCases(),
    fetchOpenPinReports(),
    fetchOpenMessageReports(),
    fetchPendingBudgetRequests(),
    fetchOpenHandoffReviews(),
  ]);
  const openHandoffs = handoffs.status === "fulfilled" ? handoffs.value : [];
  const handoffsError =
    handoffs.status === "rejected"
      ? friendlyAdminError(handoffs.reason, "We couldn't load the handoff reviews. Refresh the page to try again.")
      : null;
  // The rider's photo at the door, for each handoff under review (the "not here" ones are not delivered yet).
  const handoffPhotos = Object.fromEntries(
    await fetchDropoffPhotoUrls([...new Set(openHandoffs.map((h) => h.errandId))]).catch(() => new Map<string, string>()),
  );
  const pendingBudgets = budgets.status === "fulfilled" ? budgets.value : [];
  const budgetsError =
    budgets.status === "rejected"
      ? friendlyAdminError(budgets.reason, "We couldn't load the budget requests. Refresh the page to try again.")
      : null;
  const rows = errands.status === "fulfilled" ? errands.value.rows : [];
  const openCount = errands.status === "fulfilled" ? errands.value.openCount : 0;
  const stuckCount = rows.filter((r) => r.stuck).length;
  const loadError =
    errands.status === "rejected"
      ? friendlyAdminError(errands.reason, "We couldn't load the errands. Refresh the page to try again.")
      : null;
  const openCases = cases.status === "fulfilled" ? cases.value : [];
  const casesError =
    cases.status === "rejected"
      ? friendlyAdminError(cases.reason, "We couldn't load the errands to settle. Refresh the page to try again.")
      : null;
  const openPins = pins.status === "fulfilled" ? pins.value : [];
  const pinsError =
    pins.status === "rejected"
      ? friendlyAdminError(pins.reason, "We couldn't load the wrong-pin reports. Refresh the page to try again.")
      : null;
  const openReports = reports.status === "fulfilled" ? reports.value : [];
  const reportsError =
    reports.status === "rejected"
      ? friendlyAdminError(reports.reason, "We couldn't load the reported messages. Refresh the page to try again.")
      : null;
  // ADR-031: drop-off photos for delivered errands (links last an hour; a refresh renews them).
  const photoUrls = Object.fromEntries(
    await fetchDropoffPhotoUrls(rows.filter((r) => r.status === "delivered").map((r) => r.id)).catch(
      () => new Map<string, string>(),
    ),
  );

  // Receipts for both tables. If they can't be read, say so: a missing receipt would look like none was sent.
  const receiptIds = [...new Set([...rows.map((r) => r.id), ...openCases.map((c) => c.errandId)])];
  const receiptMap = await fetchReceipts(receiptIds).catch(() => null);
  const receipts = Object.fromEntries(receiptMap ?? []);

  const filtered = query !== "" || show in SHOW;
  const shown = rows.filter(
    (r) =>
      (show === "open" ? isOpenErrandStatus(r.status) : !(show in SHOW) || r.status === show) &&
      matchesQuery(query, [r.customerName, r.riderName, r.dropoffLandmark]),
  );

  return (
    <>
      <AdminHeader
        section="Operations"
        title="Errands"
        stats={[
          { label: "Open now", icon: PackageOpen, href: "#errands", value: loadError ? "—" : String(openCount), note: "every open errand" },
          {
            label: "Stuck",
            icon: Hourglass,
            href: stuckCount > 0 ? "#errands" : undefined,
            value: loadError ? "—" : String(stuckCount),
            note: "no status change for 2 h",
            tone: stuckCount > 0 ? "accent" : "default",
          },
          {
            label: "To settle",
            icon: HandCoins,
            href: openCases.length > 0 ? "#to-settle" : undefined,
            value: casesError ? "—" : String(openCases.length),
            note: "cancelled after shopping",
            tone: openCases.length > 0 ? "accent" : "default",
          },
          {
            label: "Wrong pins",
            icon: MapPinOff,
            href: openPins.length > 0 ? "#wrong-pins" : undefined,
            value: pinsError ? "—" : String(openPins.length),
            note: "reports to review",
            tone: openPins.length > 0 ? "accent" : "default",
          },
          {
            label: "Handoffs",
            icon: KeyRound,
            href: openHandoffs.length > 0 ? "#handoffs" : undefined,
            value: handoffsError ? "—" : String(openHandoffs.length),
            note: "without the code",
            tone: openHandoffs.length > 0 ? "accent" : "default",
          },
          {
            label: "Reported messages",
            icon: MessageSquareWarning,
            href: openReports.length > 0 ? "#reports" : undefined,
            value: reportsError ? "—" : String(openReports.length),
            note: "chats to review",
            tone: openReports.length > 0 ? "accent" : "default",
          },
        ]}
      />

      {receiptMap ? null : (
        <Notice tone="danger" title="Couldn't load receipts" className="mb-4">
          Receipt amounts and photos are missing from the tables below. Refresh the page to try again.
        </Notice>
      )}

      {budgetsError ? (
        <Notice tone="danger" title="Couldn't load budget requests" className="mb-4">
          {budgetsError}
        </Notice>
      ) : pendingBudgets.length > 0 ? (
        <Card id="budgets" className="mb-4">
          <CardTitle icon={Banknote} className="mb-1">Waiting for a bigger budget ({pendingBudgets.length})</CardTitle>
          <p className="mb-2 text-xs text-ink-muted">
            The rider is in the store and the items cost more than 110% of the customer&apos;s budget. The customer
            answers in the app; if they call instead, answer for them here with what they said.
          </p>
          <BudgetRequestsTable rows={pendingBudgets} />
        </Card>
      ) : null}

      {casesError ? (
        <Notice tone="danger" title="Couldn't load errands to settle" className="mb-4">
          {casesError}
        </Notice>
      ) : openCases.length > 0 ? (
        <Card id="to-settle" className="mb-4">
          <CardTitle icon={HandCoins} className="mb-1">To settle ({openCases.length})</CardTitle>
          <p className="mb-2 text-xs text-ink-muted">
            Pabili errands cancelled after the rider started shopping with their own cash (the amount
            was taken off the rider&apos;s declared cash), and Padeliver errands cancelled after the
            rider headed to the pickup (the parcel may be with them). Contact the rider, sort it out,
            then record what happened.
          </p>
          <CancelCasesTable rows={openCases} receipts={receipts} />
        </Card>
      ) : null}

      {handoffsError ? (
        <Notice tone="danger" title="Couldn't load handoff reviews" className="mb-4">
          {handoffsError}
        </Notice>
      ) : openHandoffs.length > 0 ? (
        <Card id="handoffs" className="mb-4">
          <CardTitle icon={KeyRound} className="mb-1">Handoff review ({openHandoffs.length})</CardTitle>
          <p className="mb-2 text-xs text-ink-muted">
            The rider couldn&apos;t get the customer&apos;s handoff code at the door. &ldquo;Left with someone
            else&rdquo; is already delivered: check with the customer. &ldquo;Not here&rdquo; and &ldquo;Refused&rdquo;
            are still open: call both, then cancel the errand below (it opens a case to settle) or ask the rider to try
            again, and close the review.
          </p>
          <HandoffReviewsTable rows={openHandoffs} photoUrls={handoffPhotos} />
        </Card>
      ) : null}

      {pinsError ? (
        <Notice tone="danger" title="Couldn't load wrong-pin reports" className="mb-4">
          {pinsError}
        </Notice>
      ) : openPins.length > 0 ? (
        <Card id="wrong-pins" className="mb-4">
          <CardTitle icon={MapPinOff} className="mb-1">Wrong pins ({openPins.length})</CardTitle>
          <p className="mb-2 text-xs text-ink-muted">
            Riders said a pin was in the wrong place. The fee stayed as quoted. Compare the
            customer&apos;s pin with where the rider was, follow up, then mark it reviewed. Customers
            with repeated reports are flagged.
          </p>
          <PinReportsTable rows={openPins} />
        </Card>
      ) : null}

      {reportsError ? (
        <Notice tone="danger" title="Couldn't load reported messages" className="mb-4">
          {reportsError}
        </Notice>
      ) : openReports.length > 0 ? (
        <Card id="reports" className="mb-4">
          <CardTitle icon={MessageSquareWarning} className="mb-1">Reported messages ({openReports.length})</CardTitle>
          <p className="mb-2 text-xs text-ink-muted">
            A customer or rider reported something the other person wrote. Read the chat, follow up, then mark it
            reviewed. A rider can be suspended on the Riders page.
          </p>
          <MessageReportsTable rows={openReports} />
        </Card>
      ) : null}

      <Card id="errands">
        <CardTitle icon={ClipboardList} className="mb-1">Open &amp; recent errands</CardTitle>
        <p className="text-xs text-ink-muted">
          Every open errand, however old (stuck ones first), then the latest {RECENT_ERRANDS_SHOWN} delivered or
          cancelled; search looks through these only. Cancel ends an open errand when nobody else can, e.g. the rider
          stopped answering.
        </p>

        {loadError ? (
          <Notice tone="danger" title="Couldn't load errands" className="mt-4">
            {loadError}
          </Notice>
        ) : (
          <>
            {rows.length > 0 ? (
              <SearchForm
                action="/errands"
                query={query}
                label="Search these errands"
                placeholder="Customer, rider or drop-off"
                filtered={filtered}
              >
                <select
                  name="show"
                  key={show}
                  defaultValue={show in SHOW ? show : ""}
                  aria-label="Status"
                  className="h-10 rounded-xl border border-field bg-surface-card px-3 text-sm text-ink outline-none transition duration-fast focus:border-info focus:ring-4 focus:ring-info/15"
                >
                  <option value="">All statuses</option>
                  {Object.entries(SHOW).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </SearchForm>
            ) : null}
            {filtered && shown.length === 0 && rows.length > 0 ? (
              <NoMatches action="/errands">Try another name or place, or show all statuses.</NoMatches>
            ) : (
              <ErrandsTable rows={shown} photoUrls={photoUrls} receipts={receipts} />
            )}
          </>
        )}
      </Card>
    </>
  );
}
