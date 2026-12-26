import { PHASE1_BOGO } from "@norte/shared";

import { BadgeCheck, Bike, Radio, WalletMinimal } from "lucide-react";

import { AdminHeader } from "@/components/admin/header";
import { RidersTable } from "@/components/riders/riders-table";
import { Card, CardTitle } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { NoMatches, SearchForm } from "@/components/ui/search-form";
import { fetchCreditBalances, fetchPaymentSettings, type CreditBalance } from "@/lib/admin/credit";
import { matchesQuery, queryParam } from "@/lib/admin/list-search";
import { fetchRiders, type RiderListRow } from "@/lib/admin/riders";
import { friendlyAdminError } from "@/lib/friendly-error";

export const metadata = { title: "Riders" };

export default async function RidersPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const query = queryParam((await searchParams).q);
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

  const online = rows.filter((row) => row.presence === "online").length;
  const approved = rows.filter((row) => row.kycStatus === "approved").length;
  const lowCredit =
    credit && minOnlineCentavos != null
      ? rows.filter((row) => {
          const balance = credit?.get(row.id);
          return balance != null && balance.availableCentavos < (minOnlineCentavos ?? 0);
        }).length
      : null;

  const shown = rows.filter((row) => matchesQuery(query, [row.name, row.phone]));

  return (
    <>
      <AdminHeader
        section="Fleet"
        title="Riders"
        stats={
          loadError
            ? undefined
            : [
                { label: "Riders", icon: Bike, value: String(rows.length), note: "all profiles" },
                { label: "Online now", icon: Radio, value: String(online), note: "location in the last 5 min" },
                { label: "Approved", icon: BadgeCheck, value: String(approved), note: "KYC approved" },
                {
                  label: "Low credit",
                  icon: WalletMinimal,
                  value: lowCredit == null ? "—" : String(lowCredit),
                  note: "below the minimum to go online",
                  tone: lowCredit ? "accent" : "default",
                },
              ]
        }
      />
      <Card>
        <CardTitle icon={Bike} className="mb-1">Riders &amp; float</CardTitle>
        <p className="mb-2 text-xs text-ink-muted">
          &ldquo;Available&rdquo; is how much cash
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
            {rows.length > 0 ? (
              <SearchForm
                action="/riders"
                query={query}
                label="Search riders"
                placeholder="Name or phone, e.g. 0917 123 4567"
              />
            ) : null}
            {query && shown.length === 0 && rows.length > 0 ? (
              <NoMatches action="/riders">No rider in this list has that name or phone.</NoMatches>
            ) : (
              <RidersTable rows={shown} credit={credit} minOnlineCentavos={minOnlineCentavos} />
            )}
          </>
        )}
      </Card>
    </>
  );
}
