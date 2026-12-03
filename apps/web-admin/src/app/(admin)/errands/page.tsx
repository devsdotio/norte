import { AdminHeader } from "@/components/admin/header";
import { ErrandsTable } from "@/components/errands/errands-table";
import { Card, CardTitle } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { fetchRecentErrands } from "@/lib/admin/errands";
import { friendlyAdminError } from "@/lib/friendly-error";

export default async function ErrandsPage() {
  let rows: Awaited<ReturnType<typeof fetchRecentErrands>> = [];
  let loadError: string | null = null;

  try {
    rows = await fetchRecentErrands();
  } catch (e) {
    loadError = friendlyAdminError(e, "We couldn't load the errands. Refresh the page to try again.");
  }

  return (
    <>
      <AdminHeader section="Operations" title="Errands" />
      <Card>
        <CardTitle className="mb-1">Active &amp; recent errands</CardTitle>
        <p className="mb-2 text-xs text-ink-muted">
          The latest {rows.length || 50} requests, newest first.
          Status filters and re-dispatch land in a later pass.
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
