import { AdminHeader } from "@/components/admin/header";
import { CancelCasesTable } from "@/components/errands/cancel-cases-table";
import { ErrandsTable } from "@/components/errands/errands-table";
import { PinReportsTable } from "@/components/errands/pin-reports-table";
import { Card, CardTitle } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { ACTIVE_ERRAND_STATUSES } from "@/lib/admin/dashboard";
import { fetchOpenCancelCases, fetchRecentErrands } from "@/lib/admin/errands";
import { fetchDropoffPhotoUrls, fetchOpenPinReports } from "@/lib/admin/pin-reports";
import { friendlyAdminError } from "@/lib/friendly-error";

export default async function ErrandsPage() {
  const [errands, cases, pins] = await Promise.allSettled([
    fetchRecentErrands(),
    fetchOpenCancelCases(),
    fetchOpenPinReports(),
  ]);
  const rows = errands.status === "fulfilled" ? errands.value : [];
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
  // ADR-031: drop-off photos for delivered errands (links last an hour; a refresh renews them).
  const photoUrls = Object.fromEntries(
    await fetchDropoffPhotoUrls(rows.filter((r) => r.status === "delivered").map((r) => r.id)).catch(
      () => new Map<string, string>(),
    ),
  );

  const active = rows.filter((r) => (ACTIVE_ERRAND_STATUSES as readonly string[]).includes(r.status)).length;
  const delivered = rows.filter((r) => r.status === "delivered").length;

  return (
    <>
      <AdminHeader
        section="Operations"
        title="Errands"
        stats={[
          { label: "Active now", value: loadError ? "—" : String(active), note: `of the latest ${rows.length}` },
          { label: "Delivered", value: loadError ? "—" : String(delivered), note: "in this list" },
          {
            label: "To settle",
            value: casesError ? "—" : String(openCases.length),
            note: "cancelled after shopping",
            tone: openCases.length > 0 ? "accent" : "default",
          },
          {
            label: "Wrong pins",
            value: pinsError ? "—" : String(openPins.length),
            note: "reports to review",
            tone: openPins.length > 0 ? "accent" : "default",
          },
        ]}
      />

      {casesError ? (
        <Notice tone="danger" title="Couldn't load errands to settle" className="mb-4">
          {casesError}
        </Notice>
      ) : openCases.length > 0 ? (
        <Card className="mb-4">
          <CardTitle className="mb-1">To settle ({openCases.length})</CardTitle>
          <p className="mb-2 text-xs text-ink-muted">
            Pabili errands cancelled after the rider started shopping with their own cash. The amount
            was taken off the rider&apos;s declared cash. Contact the rider, sort it out, then record
            what happened.
          </p>
          <CancelCasesTable rows={openCases} />
        </Card>
      ) : null}

      {pinsError ? (
        <Notice tone="danger" title="Couldn't load wrong-pin reports" className="mb-4">
          {pinsError}
        </Notice>
      ) : openPins.length > 0 ? (
        <Card className="mb-4">
          <CardTitle className="mb-1">Wrong pins ({openPins.length})</CardTitle>
          <p className="mb-2 text-xs text-ink-muted">
            Riders said a pin was in the wrong place. The fee stayed as quoted. Compare the
            customer&apos;s pin with where the rider was, follow up, then mark it reviewed. Customers
            with repeated reports are flagged.
          </p>
          <PinReportsTable rows={openPins} />
        </Card>
      ) : null}

      <Card>
        <CardTitle className="mb-1">Active &amp; recent errands</CardTitle>
        <p className="mb-2 text-xs text-ink-muted">
          The latest {rows.length || 50} requests, newest first.
          Cancel ends an open errand when nobody else can (e.g. the rider stopped
          answering); status filters and re-dispatch land in a later pass.
        </p>

        {loadError ? (
          <Notice tone="danger" title="Couldn't load errands" className="mt-4">
            {loadError}
          </Notice>
        ) : (
          <ErrandsTable rows={rows} photoUrls={photoUrls} />
        )}
      </Card>
    </>
  );
}
