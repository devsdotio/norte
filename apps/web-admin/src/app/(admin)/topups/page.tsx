import { CircleAlert, CreditCard, History, Hourglass, Inbox, ListChecks, Scale, SearchX, Wallet } from "lucide-react";
import Link from "next/link";

import { AdminHeader } from "@/components/admin/header";
import { PendingTopupsTable, ReviewedTopupsTable } from "@/components/credit/topups-table";
import {
  ReconciliationItemsTable,
  TopupsInReviewTable,
  OnlineTopupsTable,
} from "@/components/credit/online-topups-table";
import { ListCard } from "@/components/ui/list-card";
import { EmptyState, Notice } from "@/components/ui/notice";
import { Tabs } from "@/components/ui/tabs";
import {
  fetchOpenReconciliationItems,
  fetchPaymentSettings,
  fetchPendingTopups,
  fetchReviewedTopups,
  fetchTopupsInReview,
  fetchOnlineTopups,
  type PaymentSettings,
  type ReconciliationItemRow,
  type TopupRow,
  type OnlineTopupRow,
} from "@/lib/admin/credit";
import { peso } from "@/components/credit/money";
import { OnlineFilterForm } from "@/components/credit/online-filter-form";
import { manilaDay } from "@/lib/admin/dashboard-series";
import { parseOnlineFilter } from "@/lib/admin/online-filter";
import { friendlyAdminError } from "@/lib/friendly-error";

export const metadata = { title: "Top-ups" };

export default async function TopupsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string | string[]; day?: string | string[] }>;
}) {
  const now = new Date();
  const filter = parseOnlineFilter(await searchParams, now);
  const filtered = filter.status !== null || filter.day !== null;
  let pending: TopupRow[] = [];
  let reviewed: TopupRow[] = [];
  let settings: PaymentSettings | null = null;
  let loadError: string | null = null;
  let online: OnlineTopupRow[] = [];
  let inReview: OnlineTopupRow[] = [];
  let findings: ReconciliationItemRow[] = [];
  let onlineError: string | null = null;

  // Separate reads: the online sections failing doesn't hide the manual queue.
  const [manual, onlineResult] = await Promise.allSettled([
    Promise.all([fetchPendingTopups(), fetchReviewedTopups(), fetchPaymentSettings()]),
    Promise.all([fetchOnlineTopups(filter), fetchTopupsInReview(), fetchOpenReconciliationItems()]),
  ]);
  if (manual.status === "fulfilled") {
    [pending, reviewed, settings] = manual.value;
  } else {
    loadError = friendlyAdminError(manual.reason, "We couldn't load the top-ups. Refresh the page to try again.");
  }
  if (onlineResult.status === "fulfilled") {
    [online, inReview, findings] = onlineResult.value;
  } else {
    onlineError = friendlyAdminError(onlineResult.reason, "We couldn't load the online payments. Refresh the page to try again.");
  }

  const manualOpen = Boolean(settings?.gcashNumber) && settings?.manualTopupsEnabled !== false;
  const onlineOpen = settings?.onlineTopupsEnabled === true;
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
                  value: onlineError ? "—" : String(attention),
                  note: "PayMongo reviews and findings",
                  tone: attention > 0 ? "accent" : "default",
                },
                {
                  label: "Top-ups",
                  icon: Wallet,
                  value: manualOpen || onlineOpen ? "Open" : "Closed",
                  note: `PayMongo ${onlineOpen ? "on" : "off"} · manual GCash ${manualOpen ? "on" : "off"}`,
                },
              ]
        }
      />

      {settings && !manualOpen && !onlineOpen ? (
        <Notice tone="warning" title="Top-ups are closed" className="mb-4">
          Riders can&apos;t top up until Pay online (PayMongo) or manual GCash is switched on in{" "}
          <Link href="/settings" className="font-semibold underline">
            Settings
          </Link>
          {" "}(manual GCash also needs Norte&apos;s GCash name and number). Until then, add credit from the Riders
          page.
        </Notice>
      ) : null}
      {onlineError ? (
        <Notice tone="danger" title="Couldn't load PayMongo payments" className="mb-4">
          {onlineError}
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
                  description="PayMongo confirmed a different amount, currency or reference, so nothing is credited until you decide. Credit adds the amount PayMongo says was paid; Close adds nothing."
                  error={onlineError}
                  empty={
                    inReview.length === 0 ? <EmptyState icon={ListChecks} title="No payments to review" /> : null
                  }
                >
                  <TopupsInReviewTable rows={inReview} />
                </ListCard>
                {onlineError ? null : (
                  <ListCard
                    icon={Scale}
                    title="Reconciliation findings"
                    description="Differences the daily check found between PayMongo and Norte. Fix the credit on the Riders page if needed, then resolve the finding with a note."
                    empty={findings.length === 0 ? <EmptyState icon={Scale} title="Nothing to reconcile" /> : null}
                  >
                    <ReconciliationItemsTable rows={findings} />
                  </ListCard>
                )}
              </div>
            ),
          },
          {
            id: "online",
            icon: <CreditCard />,
            label: "PayMongo payments",
            content: (
              <ListCard
                icon={CreditCard}
                title="PayMongo payments"
                description={`The latest 100${filtered ? " that match the filter" : ""}. Norte adds the credit once PayMongo confirms the payment; there is nothing to approve.`}
                error={onlineError}
                toolbar={<OnlineFilterForm filter={filter} maxDay={manilaDay(now)} />}
                empty={
                  online.length > 0 ? null : filtered ? (
                    <EmptyState icon={SearchX} title="No payments match">Change the status or day, or clear the filter.</EmptyState>
                  ) : (
                    <EmptyState icon={CreditCard} title="No PayMongo payments yet">Payments riders start in the app show up here.</EmptyState>
                  )
                }
              >
                <OnlineTopupsTable rows={online} />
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
