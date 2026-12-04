import { AdminHeader } from "@/components/admin/header";
import { CancelCasesTable } from "@/components/errands/cancel-cases-table";
import { ErrandsTable } from "@/components/errands/errands-table";
import { Card, CardTitle } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { fetchOpenCancelCases, fetchRecentErrands } from "@/lib/admin/errands";
import { friendlyAdminError } from "@/lib/friendly-error";

export default async function ErrandsPage() {
  const [errands, cases] = await Promise.allSettled([fetchRecentErrands(), fetchOpenCancelCases()]);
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

  return (
    <>
      <AdminHeader section="Operations" title="Errands" />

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
          <ErrandsTable rows={rows} />
        )}
      </Card>
    </>
  );
}
