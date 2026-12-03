import { AdminHeader } from "@/components/admin/header";
import { RidersTable } from "@/components/riders/riders-table";
import { Card, CardTitle } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { fetchRiders, type RiderListRow } from "@/lib/admin/riders";
import { friendlyAdminError } from "@/lib/friendly-error";

export default async function RidersPage() {
  let rows: RiderListRow[] = [];
  let loadError: string | null = null;

  try {
    rows = await fetchRiders();
  } catch (e) {
    loadError = friendlyAdminError(e, "We couldn't load the riders. Refresh the page to try again.");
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
          each rider can still spend on customers&apos; items, up to the limit for their vehicle tier.
        </p>

        {loadError ? (
          <Notice tone="danger" title="Couldn't load riders" className="mt-4">
            {loadError}
          </Notice>
        ) : (
          <RidersTable rows={rows} />
        )}
      </Card>
    </>
  );
}
