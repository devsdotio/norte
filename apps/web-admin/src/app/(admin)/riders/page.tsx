import { PHASE1_BOGO } from "@norte/shared";

import { AdminHeader } from "@/components/admin/header";
import { RidersTable } from "@/components/riders/riders-table";
import { Card, CardTitle } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { fetchCreditBalances, fetchPaymentSettings, type CreditBalance } from "@/lib/admin/credit";
import { fetchRiders, type RiderListRow } from "@/lib/admin/riders";
import { friendlyAdminError } from "@/lib/friendly-error";

export default async function RidersPage() {
  let rows: RiderListRow[] = [];
  let loadError: string | null = null;
  let credit: Map<string, CreditBalance> | undefined;
  let minOnlineCentavos: number | null = null;
  let creditError: string | null = null;

  try {
    rows = await fetchRiders();
  } catch (e) {
    loadError = friendlyAdminError(e, "We couldn't load the riders. Refresh the page to try again.");
  }

  // Credit is its own read: if it fails, the rest of the page still works.
  if (!loadError) {
    try {
      const [balances, settings] = await Promise.all([
        fetchCreditBalances(rows.map((row) => row.id)),
        fetchPaymentSettings(),
      ]);
      credit = balances;
      minOnlineCentavos = settings.minOnlineCreditCentavos;
    } catch (e) {
      creditError = friendlyAdminError(e, "We couldn't load riders' credit. Refresh the page to try again.");
    }
  }

  const online = rows.filter((row) => row.online).length;
  const approved = rows.filter((row) => row.kycStatus === "approved").length;

  return (
    <>
      <AdminHeader section="Fleet" title="Riders" />
      <Card>
        <CardTitle className="mb-1">Riders &amp; float</CardTitle>
        <p className="mb-2 text-xs text-ink-muted">
          {rows.length} riders · {online} online now · {approved} approved. &ldquo;Available&rdquo; is how much cash
          each rider can still spend on customers&apos; items, up to the limit for their vehicle tier. &ldquo;Credit&rdquo;
          is prepaid commission: Norte takes {Math.round(PHASE1_BOGO.commissionRateOnDelivery * 100)}% of each delivery fee
          from it.
        </p>

        {loadError ? (
          <Notice tone="danger" title="Couldn't load riders" className="mt-4">
            {loadError}
          </Notice>
        ) : (
          <>
            {creditError ? (
              <Notice tone="warning" title="Credit not shown" className="mt-2">
                {creditError}
              </Notice>
            ) : null}
            <RidersTable rows={rows} credit={credit} minOnlineCentavos={minOnlineCentavos} />
          </>
        )}
      </Card>
    </>
  );
}
