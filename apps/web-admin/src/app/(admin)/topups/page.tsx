import { CircleAlert, CreditCard, History, Hourglass, Inbox, ListChecks, Scale, SearchX, Wallet } from "lucide-react";
import Link from "next/link";

import { AdminHeader } from "@/components/admin/header";
import { PendingTopupsTable, ReviewedTopupsTable } from "@/components/credit/topups-table";
import {
  ReconciliationItemsTable,
  TopupsInReviewTable,
  XenditTopupsTable,
} from "@/components/credit/xendit-topups-table";
import { Card, CardTitle } from "@/components/ui/card";
import { EmptyState, Notice } from "@/components/ui/notice";
import {
  fetchOpenReconciliationItems,
  fetchPaymentSettings,
  fetchPendingTopups,
  fetchReviewedTopups,
  fetchTopupsInReview,
  fetchXenditTopups,
  type PaymentSettings,
  type ReconciliationItemRow,
  type TopupRow,
  type XenditTopupRow,
} from "@/lib/admin/credit";
import { peso } from "@/components/credit/money";
import { XenditFilterForm } from "@/components/credit/xendit-filter-form";
import { manilaDay } from "@/lib/admin/dashboard-series";
import { parseXenditFilter } from "@/lib/admin/xendit-filter";
import { friendlyAdminError } from "@/lib/friendly-error";

export const metadata = { title: "Top-ups" };

export default async function TopupsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string | string[]; day?: string | string[] }>;
}) {
  const now = new Date();
  const filter = parseXenditFilter(await searchParams, now);
  const filtered = filter.status !== null || filter.day !== null;
  let pending: TopupRow[] = [];
  let reviewed: TopupRow[] = [];
  let settings: PaymentSettings | null = null;
  let loadError: string | null = null;
  let xendit: XenditTopupRow[] = [];
  let inReview: XenditTopupRow[] = [];
  let findings: ReconciliationItemRow[] = [];
  let xenditError: string | null = null;

  // Separate reads: the Xendit sections failing doesn't hide the manual queue.
  const [manual, online] = await Promise.allSettled([
    Promise.all([fetchPendingTopups(), fetchReviewedTopups(), fetchPaymentSettings()]),
    Promise.all([fetchXenditTopups(filter), fetchTopupsInReview(), fetchOpenReconciliationItems()]),
  ]);
  if (manual.status === "fulfilled") {
    [pending, reviewed, settings] = manual.value;
  } else {
    loadError = friendlyAdminError(manual.reason, "We couldn't load the top-ups. Refresh the page to try again.");
  }
  if (online.status === "fulfilled") {
    [xendit, inReview, findings] = online.value;
  } else {
    xenditError = friendlyAdminError(online.reason, "We couldn't load the Xendit payments. Refresh the page to try again.");
  }

  const manualOpen = Boolean(settings?.gcashNumber) && settings?.manualTopupsEnabled !== false;
  const xenditOpen = settings?.xenditTopupsEnabled === true;
  const attention = inReview.length + findings.length;

  return (
    <>
      <AdminHeader
        section="Money"
        title="Top-ups"
        stats={
          loadError
            ? undefined
            : [
                {
                  label: "Waiting",
                  icon: Hourglass,
                  href: "#waiting",
                  value: String(pending.length),
                  note: `${peso(pending.reduce((sum, row) => sum + row.amountCentavos, 0))} to check`,
                  tone: pending.length > 0 ? "accent" : "default",
                },
                {
                  label: "Needs attention",
                  icon: CircleAlert,
                  href: xenditError ? undefined : "#attention",
                  value: xenditError ? "—" : String(attention),
                  note: "Xendit reviews and findings",
                  tone: attention > 0 ? "accent" : "default",
                },
                {
                  label: "Top-ups",
                  icon: Wallet,
                  value: manualOpen || xenditOpen ? "Open" : "Closed",
                  note: `Xendit ${xenditOpen ? "on" : "off"} · manual GCash ${manualOpen ? "on" : "off"}`,
                },
              ]
        }
      />

      {loadError ? (
        <Notice tone="danger" title="Couldn't load top-ups">
          {loadError}
        </Notice>
      ) : (
        <>
          {!manualOpen && !xenditOpen ? (
            <Notice tone="warning" title="Top-ups are closed" className="mb-4">
              Riders can&apos;t top up until Pay with GCash (Xendit) or manual GCash is switched on in{" "}
              <Link href="/settings" className="font-semibold underline">
                Settings
              </Link>
              {" "}(manual GCash also needs Norte&apos;s GCash name and number). Until then, add credit from the Riders
              page.
            </Notice>
          ) : null}
        </>
      )}

      {loadError ? null : (
        <Card id="waiting" className="mb-4">
          <CardTitle icon={Hourglass} className="mb-1">Waiting for approval</CardTitle>
          <p className="mb-2 text-xs text-ink-muted">
            Riders send GCash to Norte, then enter the amount and the reference number from their GCash receipt.
            Find the same reference and amount in Norte&apos;s GCash history before you approve. Approving adds
            the credit at once.
          </p>
          {pending.length === 0 ? (
            <EmptyState icon={Inbox} title="No top-ups waiting">New requests from riders show up here.</EmptyState>
          ) : (
            <PendingTopupsTable rows={pending} />
          )}
        </Card>
      )}

      {xenditError ? (
        <Notice tone="danger" title="Couldn't load Xendit payments" className="mb-4">
          {xenditError}
        </Notice>
      ) : (
        <>
          <Card id="attention" className="mb-4">
            <CardTitle icon={CircleAlert} className="mb-1">Needs attention</CardTitle>
            <p className="mb-2 text-xs text-ink-muted">
              Payments Xendit confirmed with a different amount, currency or reference are not credited until you
              decide. Credit adds the amount Xendit says was paid; Close adds nothing. Both keep your note.
            </p>
            {inReview.length === 0 ? (
              <EmptyState icon={ListChecks} title="No payments to review">Payments that didn&apos;t match show up here.</EmptyState>
            ) : (
              <TopupsInReviewTable rows={inReview} />
            )}
            <h3 className="mb-2 mt-5 text-sm font-semibold text-ink">Reconciliation findings</h3>
            <p className="mb-2 text-xs text-ink-muted">
              Differences the daily check found between Xendit and Norte. Fix the credit on the Riders page if needed,
              then resolve the finding with a note of what you did.
            </p>
            {findings.length === 0 ? (
              <EmptyState icon={Scale} title="Nothing to reconcile">Differences from the daily check show up here.</EmptyState>
            ) : (
              <ReconciliationItemsTable rows={findings} />
            )}
          </Card>

          <Card className="mb-4">
            <CardTitle icon={CreditCard} className="mb-1">Xendit payments</CardTitle>
            <p className="mb-2 text-xs text-ink-muted">
              The latest 100{filtered ? " that match the filter" : ""}. Norte adds the credit once it confirms the
              payment with Xendit; there is nothing to approve. Xendit&apos;s fee is Norte&apos;s cost and is never
              taken off the rider&apos;s credit.
            </p>
            <XenditFilterForm filter={filter} maxDay={manilaDay(now)} />
            {xendit.length === 0 ? (
              filtered ? (
                <EmptyState icon={SearchX} title="No payments match">Change the status or day, or clear the filter.</EmptyState>
              ) : (
                <EmptyState icon={CreditCard} title="No Xendit payments yet">Payments riders start in the app show up here.</EmptyState>
              )
            ) : (
              <XenditTopupsTable rows={xendit} />
            )}
          </Card>
        </>
      )}

      {loadError ? null : (
        <Card>
          <CardTitle icon={History} className="mb-2">Recently reviewed</CardTitle>
          {reviewed.length === 0 ? (
            <EmptyState icon={History} title="Nothing reviewed yet">Approved and rejected top-ups show up here.</EmptyState>
          ) : (
            <ReviewedTopupsTable rows={reviewed} />
          )}
        </Card>
      )}
    </>
  );
}
