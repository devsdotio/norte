import { CircleAlert, CreditCard, History, Hourglass, Inbox, ListChecks, Scale, SearchX, Wallet } from "lucide-react";
import Link from "next/link";

import { AdminHeader } from "@/components/admin/header";
import { PendingTopupsTable, ReviewedTopupsTable } from "@/components/credit/topups-table";
import {
  ReconciliationItemsTable,
  TopupsInReviewTable,
  XenditTopupsTable,
} from "@/components/credit/xendit-topups-table";
import { ListCard } from "@/components/ui/list-card";
import { EmptyState, Notice } from "@/components/ui/notice";
import { Tabs } from "@/components/ui/tabs";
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
                  value: String(pending.length),
                  note: `${peso(pending.reduce((sum, row) => sum + row.amountCentavos, 0))} to check`,
                  tone: pending.length > 0 ? "accent" : "default",
                },
                {
                  label: "Needs attention",
                  icon: CircleAlert,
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

      {settings && !manualOpen && !xenditOpen ? (
        <Notice tone="warning" title="Top-ups are closed" className="mb-4">
          Riders can&apos;t top up until Pay with GCash (Xendit) or manual GCash is switched on in{" "}
          <Link href="/settings" className="font-semibold underline">
            Settings
          </Link>
          {" "}(manual GCash also needs Norte&apos;s GCash name and number). Until then, add credit from the Riders
          page.
        </Notice>
      ) : null}
      {xenditError ? (
        <Notice tone="danger" title="Couldn't load Xendit payments" className="mb-4">
          {xenditError}
        </Notice>
      ) : null}

      <Tabs
        label="Top-up lists"
        tabs={[
          {
            id: "waiting",
            icon: <Hourglass />,
            label: "Waiting",
            waiting: pending.length,
            content: (
              <ListCard
                icon={Hourglass}
                title="Waiting for approval"
                description="Riders send GCash to Norte, then enter the amount and reference number. Find both in Norte's GCash history before you approve; approving adds the credit at once."
                error={loadError}
                empty={
                  pending.length === 0 ? (
                    <EmptyState icon={Inbox} title="No top-ups waiting">New requests from riders show up here.</EmptyState>
                  ) : null
                }
              >
                <PendingTopupsTable rows={pending} />
              </ListCard>
            ),
          },
          {
            id: "attention",
            icon: <CircleAlert />,
            label: "Needs attention",
            waiting: attention,
            content: (
              <div className="grid gap-4">
                <ListCard
                  icon={CircleAlert}
                  title="Payments that didn't match"
                  description="Xendit confirmed a different amount, currency or reference, so nothing is credited until you decide. Credit adds the amount Xendit says was paid; Close adds nothing."
                  error={xenditError}
                  empty={
                    inReview.length === 0 ? <EmptyState icon={ListChecks} title="No payments to review" /> : null
                  }
                >
                  <TopupsInReviewTable rows={inReview} />
                </ListCard>
                {xenditError ? null : (
                  <ListCard
                    icon={Scale}
                    title="Reconciliation findings"
                    description="Differences the daily check found between Xendit and Norte. Fix the credit on the Riders page if needed, then resolve the finding with a note."
                    empty={findings.length === 0 ? <EmptyState icon={Scale} title="Nothing to reconcile" /> : null}
                  >
                    <ReconciliationItemsTable rows={findings} />
                  </ListCard>
                )}
              </div>
            ),
          },
          {
            id: "xendit",
            icon: <CreditCard />,
            label: "Xendit payments",
            content: (
              <ListCard
                icon={CreditCard}
                title="Xendit payments"
                description={`The latest 100${filtered ? " that match the filter" : ""}. Norte adds the credit once Xendit confirms the payment; there is nothing to approve.`}
                error={xenditError}
                toolbar={<XenditFilterForm filter={filter} maxDay={manilaDay(now)} />}
                empty={
                  xendit.length > 0 ? null : filtered ? (
                    <EmptyState icon={SearchX} title="No payments match">Change the status or day, or clear the filter.</EmptyState>
                  ) : (
                    <EmptyState icon={CreditCard} title="No Xendit payments yet">Payments riders start in the app show up here.</EmptyState>
                  )
                }
              >
                <XenditTopupsTable rows={xendit} />
              </ListCard>
            ),
          },
          {
            id: "reviewed",
            icon: <History />,
            label: "Reviewed",
            content: (
              <ListCard
                icon={History}
                title="Recently reviewed"
                error={loadError}
                empty={
                  reviewed.length === 0 ? (
                    <EmptyState icon={History} title="Nothing reviewed yet">Approved and rejected top-ups show up here.</EmptyState>
                  ) : null
                }
              >
                <ReviewedTopupsTable rows={reviewed} />
              </ListCard>
            ),
          },
        ]}
      />
    </>
  );
}
