import {
  Banknote,
  CheckCircle2,
  ClipboardList,
  HandCoins,
  Hourglass,
  KeyRound,
  ListChecks,
  MapPinOff,
  MessageSquareWarning,
  PackageOpen,
  TriangleAlert,
} from "lucide-react";

import { AdminHeader } from "@/components/admin/header";
import { BudgetRequestsTable } from "@/components/errands/budget-requests-table";
import { CancelCasesTable } from "@/components/errands/cancel-cases-table";
import { ErrandsTable } from "@/components/errands/errands-table";
import { HandoffReviewsTable } from "@/components/errands/handoff-reviews-table";
import { MessageReportsTable } from "@/components/errands/message-reports-table";
import { PinReportsTable } from "@/components/errands/pin-reports-table";
import { ProblemReportsTable } from "@/components/errands/problem-reports-table";
import { filterSelectClass } from "@/components/ui/field";
import { ListCard } from "@/components/ui/list-card";
import { EmptyState, Notice } from "@/components/ui/notice";
import { NoMatches, SearchForm } from "@/components/ui/search-form";
import { TableCard } from "@/components/ui/table";
import { Tabs } from "@/components/ui/tabs";
import { fetchPendingBudgetRequests } from "@/lib/admin/budget-requests";
import { isOpenErrandStatus, RECENT_ERRANDS_SHOWN } from "@/lib/admin/errand-list";
import { fetchOpenMessageReports } from "@/lib/admin/errand-chat";
import { fetchOpenCancelCases, fetchOpsErrands, fetchReceipts, fetchSellerProofs } from "@/lib/admin/errands";
import { fetchOpenHandoffReviews } from "@/lib/admin/handoff-reviews";
import { matchesQuery, queryParam } from "@/lib/admin/list-search";
import { fetchDropoffPhotoUrls, fetchOpenPinReports } from "@/lib/admin/pin-reports";
import { fetchOpenProblemReports } from "@/lib/admin/problem-reports";
import type { SellerProofView } from "@/lib/admin/seller-proof-row";
import { friendlyAdminError } from "@/lib/friendly-error";

/** The status filter, in the order the select shows it. */
const SHOW = { open: "Open", delivered: "Delivered", cancelled: "Cancelled" } as const;

export const metadata = { title: "Errands" };

function pickRecord(map: Map<string, string>, ids: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const id of ids) {
    const url = map.get(id);
    if (url !== undefined) out[id] = url;
  }
  return out;
}

export default async function ErrandsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[]; show?: string | string[] }>;
}) {
  const params = await searchParams;
  const query = queryParam(params.q);
  const show = queryParam(params.show);
  const [errands, cases, pins, reports, budgets, handoffs, problems] = await Promise.allSettled([
    fetchOpsErrands(),
    fetchOpenCancelCases(),
    fetchOpenPinReports(),
    fetchOpenMessageReports(),
    fetchPendingBudgetRequests(),
    fetchOpenHandoffReviews(),
    fetchOpenProblemReports(),
  ]);
  const openProblems = problems.status === "fulfilled" ? problems.value : [];
  const problemsError =
    problems.status === "rejected"
      ? friendlyAdminError(problems.reason, "We couldn't load the problem reports. Refresh the page to try again.")
      : null;
  const openHandoffs = handoffs.status === "fulfilled" ? handoffs.value : [];
  const handoffsError =
    handoffs.status === "rejected"
      ? friendlyAdminError(handoffs.reason, "We couldn't load the handoff reviews. Refresh the page to try again.")
      : null;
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

  const problemErrandIds = [...new Set(openProblems.map((r) => r.errandId))];
  const handoffErrandIds = [...new Set(openHandoffs.map((h) => h.errandId))];
  const deliveredErrandIds = rows.filter((r) => r.status === "delivered").map((r) => r.id);
  const allDropoffPhotoIds = [...new Set([...problemErrandIds, ...handoffErrandIds, ...deliveredErrandIds])];
  // Receipts for both tables. If they can't be read, say so: a missing receipt would look like none was sent.
  const receiptIds = [
    ...new Set([...rows.map((r) => r.id), ...openCases.map((c) => c.errandId), ...openProblems.map((r) => r.errandId)]),
  ];
  // F3.4: Padeliver seller-paid proofs, for the errand sheet and the problem reports. Only Padelivers can have one.
  const sellerProofIds = [
    ...new Set([
      ...rows.filter((r) => r.kind === "padeliver").map((r) => r.id),
      ...openProblems.map((r) => r.errandId),
    ]),
  ];

  // Fetch all drop-off photos, receipts and seller proofs in one parallel wave (ADR-031, F3.4, F7.4).
  const [dropoffPhotoMap, receiptMap, sellerProofMap] = await Promise.all([
    fetchDropoffPhotoUrls(allDropoffPhotoIds).catch(() => new Map<string, string>()),
    fetchReceipts(receiptIds).catch(() => null),
    fetchSellerProofs(sellerProofIds).catch(() => new Map<string, SellerProofView>()),
  ]);
  const problemDropoffs = pickRecord(dropoffPhotoMap, problemErrandIds);
  const handoffPhotos = pickRecord(dropoffPhotoMap, handoffErrandIds);
  const photoUrls = pickRecord(dropoffPhotoMap, deliveredErrandIds);
  const receipts = Object.fromEntries(receiptMap ?? []);
  const sellerProofs = Object.fromEntries(sellerProofMap);

  const waiting =
    openCases.length +
    pendingBudgets.length +
    openHandoffs.length +
    openPins.length +
    openReports.length +
    openProblems.length;
  // A list that couldn't be read looks empty on its tab, so say it above the tabs too.
  const someError = casesError ?? budgetsError ?? handoffsError ?? pinsError ?? reportsError ?? problemsError;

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
          { label: "Open now", icon: PackageOpen, value: loadError ? "—" : String(openCount), note: "every open errand" },
          {
            label: "Stuck",
            icon: Hourglass,
            value: loadError ? "—" : String(stuckCount),
            note: "no status change for 2 h",
            tone: stuckCount > 0 ? "accent" : "default",
          },
          {
            label: "Waiting on ops",
            icon: ListChecks,
            value: someError ? "—" : String(waiting),
            note: "to settle, answer or review, in the tabs below",
            tone: waiting > 0 ? "accent" : "default",
          },
        ]}
      />

      {receiptMap ? null : (
        <Notice tone="danger" title="Couldn't load receipts" className="mb-4">
          Receipt amounts and photos are missing from the tables below. Refresh the page to try again.
        </Notice>
      )}

      {someError ? (
        <Notice tone="danger" title="Some lists couldn't be loaded" className="mb-4">
          {[
            casesError && "To settle",
            budgetsError && "Budgets",
            handoffsError && "Handoffs",
            pinsError && "Wrong pins",
            reportsError && "Reported messages",
            problemsError && "Problems",
          ]
            .filter(Boolean)
            .join(", ")}
          : rows may be waiting there. Refresh the page to try again.
        </Notice>
      ) : null}

      <Tabs
        label="Errand lists"
        tabs={[
          {
            id: "errands",
            icon: <ClipboardList />,
            label: "All errands",
            content: loadError ? (
              <Notice tone="danger" title="Couldn't load errands">
                {loadError}
              </Notice>
            ) : (
              <TableCard
                icon={ClipboardList}
                title="Open & recent errands"
                description={`Every open errand, stuck ones first, then the latest ${RECENT_ERRANDS_SHOWN} delivered or cancelled. Search looks through these only.`}
                toolbar={
                  rows.length > 0 ? (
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
                        className={filterSelectClass}
                      >
                        <option value="">All statuses</option>
                        {Object.entries(SHOW).map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </SearchForm>
                  ) : null
                }
              >
                {filtered && shown.length === 0 && rows.length > 0 ? (
                  <NoMatches action="/errands">Try another name or place, or show all statuses.</NoMatches>
                ) : (
                  <ErrandsTable rows={shown} photoUrls={photoUrls} receipts={receipts} sellerProofs={sellerProofs} />
                )}
              </TableCard>
            ),
          },
          {
            id: "to-settle",
            icon: <HandCoins />,
            label: "To settle",
            waiting: openCases.length,
            content: (
              <ListCard
                icon={HandCoins}
                title="Cancelled errands to settle"
                description="The errand was cancelled after the rider paid for goods or went to get the parcel. Contact the rider, sort it out, then record what happened."
                error={casesError}
                empty={openCases.length === 0 ? <EmptyState icon={CheckCircle2} title="Nothing to settle" /> : null}
              >
                <CancelCasesTable rows={openCases} receipts={receipts} />
              </ListCard>
            ),
          },
          {
            id: "problems",
            icon: <TriangleAlert />,
            label: "Problems",
            waiting: openProblems.length,
            content: (
              <ListCard
                icon={TriangleAlert}
                title="Problems after delivery"
                description="The customer reported a missing or wrong item, damage or an overcharge within 48 hours. Check the receipt, the photos and the chat, call both, then close it with what happened. The customer sees your reason. Norte moves no money."
                error={problemsError}
                empty={openProblems.length === 0 ? <EmptyState icon={CheckCircle2} title="No problems reported" /> : null}
              >
                <ProblemReportsTable
                  rows={openProblems}
                  dropoffPhotos={problemDropoffs}
                  sellerProofs={sellerProofs}
                  receiptPhotos={Object.fromEntries(openProblems.map((r) => [r.errandId, receipts[r.errandId]?.url ?? null]))}
                />
              </ListCard>
            ),
          },
          {
            id: "budgets",
            icon: <Banknote />,
            label: "Budgets",
            waiting: pendingBudgets.length,
            content: (
              <ListCard
                icon={Banknote}
                title="Waiting for a bigger budget"
                description="The rider is in the store and the items cost more than 110% of the budget. The customer answers in the app; if they call instead, answer for them here."
                error={budgetsError}
                empty={pendingBudgets.length === 0 ? <EmptyState icon={CheckCircle2} title="No budget requests waiting" /> : null}
              >
                <BudgetRequestsTable rows={pendingBudgets} />
              </ListCard>
            ),
          },
          {
            id: "handoffs",
            icon: <KeyRound />,
            label: "Handoffs",
            waiting: openHandoffs.length,
            content: (
              <ListCard
                icon={KeyRound}
                title="Handoffs without the code"
                description={
                  <>
                    &ldquo;Left with someone else&rdquo; is already delivered: check with the customer. &ldquo;Not
                    here&rdquo; and &ldquo;Refused&rdquo; are still open: call both, then cancel the errand under All
                    errands or ask the rider to try again, and close the review.
                  </>
                }
                error={handoffsError}
                empty={openHandoffs.length === 0 ? <EmptyState icon={CheckCircle2} title="No handoffs to review" /> : null}
              >
                <HandoffReviewsTable rows={openHandoffs} photoUrls={handoffPhotos} />
              </ListCard>
            ),
          },
          {
            id: "wrong-pins",
            icon: <MapPinOff />,
            label: "Wrong pins",
            waiting: openPins.length,
            content: (
              <ListCard
                icon={MapPinOff}
                title="Wrong pins"
                description="Compare the customer's pin with where the rider was, follow up, then mark it reviewed. The fee stayed as quoted. Customers with repeated reports are flagged."
                error={pinsError}
                empty={openPins.length === 0 ? <EmptyState icon={CheckCircle2} title="No wrong pins to review" /> : null}
              >
                <PinReportsTable rows={openPins} />
              </ListCard>
            ),
          },
          {
            id: "reports",
            icon: <MessageSquareWarning />,
            label: "Reported messages",
            waiting: openReports.length,
            content: (
              <ListCard
                icon={MessageSquareWarning}
                title="Reported messages"
                description="Read the chat, follow up, then mark it reviewed. A rider can be suspended on the Riders page."
                error={reportsError}
                empty={openReports.length === 0 ? <EmptyState icon={CheckCircle2} title="No reported messages" /> : null}
              >
                <MessageReportsTable rows={openReports} />
              </ListCard>
            ),
          },
        ]}
      />
    </>
  );
}
