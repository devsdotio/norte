import Link from "next/link";

import { AdminHeader } from "@/components/admin/header";
import { PendingTopupsTable, ReviewedTopupsTable } from "@/components/credit/topups-table";
import { Card, CardTitle } from "@/components/ui/card";
import { EmptyState, Notice } from "@/components/ui/notice";
import {
  fetchPaymentSettings,
  fetchPendingTopups,
  fetchReviewedTopups,
  type PaymentSettings,
  type TopupRow,
} from "@/lib/admin/credit";
import { peso } from "@/components/credit/money";
import { friendlyAdminError } from "@/lib/friendly-error";

export default async function TopupsPage() {
  let pending: TopupRow[] = [];
  let reviewed: TopupRow[] = [];
  let settings: PaymentSettings | null = null;
  let loadError: string | null = null;

  try {
    [pending, reviewed, settings] = await Promise.all([
      fetchPendingTopups(),
      fetchReviewedTopups(),
      fetchPaymentSettings(),
    ]);
  } catch (e) {
    loadError = friendlyAdminError(e, "We couldn't load the top-ups. Refresh the page to try again.");
  }

  const topupsOpen = Boolean(settings?.gcashNumber);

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
                  value: String(pending.length),
                  note: `${peso(pending.reduce((sum, row) => sum + row.amountCentavos, 0))} to check`,
                  tone: pending.length > 0 ? "accent" : "default",
                },
                { label: "Recently reviewed", value: String(reviewed.length), note: "approved or rejected" },
                {
                  label: "GCash top-ups",
                  value: topupsOpen ? "Open" : "Closed",
                  note: topupsOpen ? "riders can send" : "set Norte GCash in Settings",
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
          {!topupsOpen ? (
            <Notice tone="warning" title="Top-ups are closed" className="mb-4">
              Riders can&apos;t send top-ups until Norte&apos;s GCash name and number are set in{" "}
              <Link href="/settings" className="font-semibold underline">
                Settings
              </Link>
              . Until then, add credit from the Riders page.
            </Notice>
          ) : null}

          <Card>
            <CardTitle className="mb-1">Waiting for approval</CardTitle>
            <p className="mb-2 text-xs text-ink-muted">
              Riders send GCash to Norte, then enter the amount and the reference number from their GCash receipt.
              Find the same reference and amount in Norte&apos;s GCash history before you approve. Approving adds
              the credit at once.
            </p>
            {pending.length === 0 ? (
              <EmptyState title="No top-ups waiting">New requests from riders show up here.</EmptyState>
            ) : (
              <PendingTopupsTable rows={pending} />
            )}
          </Card>

          <Card className="mt-4">
            <CardTitle className="mb-2">Recently reviewed</CardTitle>
            {reviewed.length === 0 ? (
              <EmptyState title="Nothing reviewed yet">Approved and rejected top-ups show up here.</EmptyState>
            ) : (
              <ReviewedTopupsTable rows={reviewed} />
            )}
          </Card>
        </>
      )}
    </>
  );
}
