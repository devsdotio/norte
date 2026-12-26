import { PHASE1_BOGO } from "@norte/shared";

import { BadgeCheck, Bike, Radio, WalletMinimal } from "lucide-react";

import { AdminHeader } from "@/components/admin/header";
import { RidersFilterForm, RidersPager } from "@/components/riders/riders-filter-form";
import { RidersTable } from "@/components/riders/riders-table";
import { Card, CardTitle } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { NoMatches } from "@/components/ui/search-form";
import { fetchCreditBalances, fetchPaymentSettings, type CreditBalance } from "@/lib/admin/credit";
import { fetchRiders, fetchRiderTotals, type RiderPage, type RiderTotals } from "@/lib/admin/riders";
import { parseRidersFilter, RIDERS_PER_PAGE } from "@/lib/admin/riders-filter";
import { friendlyAdminError } from "@/lib/friendly-error";

export const metadata = { title: "Riders" };

export default async function RidersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[]; status?: string | string[]; page?: string | string[] }>;
}) {
  const filter = parseRidersFilter(await searchParams);
  let page: RiderPage | null = null;
  let totals: RiderTotals | null = null;
  let loadError: string | null = null;
  let credit: Map<string, CreditBalance> | undefined;
  let minOnlineCentavos: number | null = null;
  let creditError: string | null = null;

  try {
    [page, totals] = await Promise.all([fetchRiders(filter), fetchRiderTotals()]);
  } catch (e) {
    loadError = friendlyAdminError(e, "We couldn't load the riders. Refresh the page to try again.");
  }

  const rows = page?.rows ?? [];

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

  const lowCredit =
    credit && minOnlineCentavos != null
      ? rows.filter((row) => {
          const balance = credit?.get(row.id);
          return balance != null && balance.availableCentavos < (minOnlineCentavos ?? 0);
        }).length
      : null;

  return (
    <>
      <AdminHeader
        section="Fleet"
        title="Riders"
        stats={
          loadError || !totals
            ? undefined
            : [
                { label: "Riders", icon: Bike, value: String(totals.riders), note: "all profiles" },
                { label: "Online now", icon: Radio, value: String(totals.online), note: "location in the last 5 min" },
                { label: "Approved", icon: BadgeCheck, value: String(totals.approved), note: "KYC approved" },
                {
                  label: "Low credit",
                  icon: WalletMinimal,
                  value: lowCredit == null ? "—" : String(lowCredit),
                  note: "on this page, below the minimum to go online",
                  tone: lowCredit ? "accent" : "default",
                },
              ]
        }
      />
      <Card>
        <CardTitle icon={Bike} className="mb-1">Riders &amp; float</CardTitle>
        <p className="mb-2 text-xs text-ink-muted">
          Newest first, {RIDERS_PER_PAGE} a page. &ldquo;Available&rdquo; is how much cash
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
            <RidersFilterForm filter={filter} />
            {page?.total === 0 && (filter.q || filter.status) ? (
              <NoMatches action="/riders">No rider has that name, phone or status.</NoMatches>
            ) : (
              <RidersTable rows={rows} credit={credit} minOnlineCentavos={minOnlineCentavos} />
            )}
            {page ? <RidersPager filter={{ ...filter, page: page.window.page }} window={page.window} total={page.total} /> : null}
          </>
        )}
      </Card>
    </>
  );
}
