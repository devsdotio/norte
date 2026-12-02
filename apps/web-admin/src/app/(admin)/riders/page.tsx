import { AdminHeader } from "@/components/admin/header";
import { RidersTable } from "@/components/riders/riders-table";
import { Card, CardTitle } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { fetchRiders, type RiderListRow } from "@/lib/admin/riders";

export default async function RidersPage() {
  let rows: RiderListRow[] = [];
  let loadError: string | null = null;

  try {
    rows = await fetchRiders();
  } catch (e) {
    loadError =
      e instanceof Error
        ? e.message
        : "Could not load riders. Check SUPABASE_SERVICE_ROLE_KEY in .env.local.";
  }

  const online = rows.filter((row) => row.online).length;
  const approved = rows.filter((row) => row.kycStatus === "approved").length;

  return (
    <>
      <AdminHeader section="Fleet" title="Riders" />
      <Card>
        <CardTitle className="mb-1">Riders &amp; float</CardTitle>
        <p className="mb-2 text-xs text-ink-muted">
          {rows.length} rider profiles · {online} online · {approved} KYC-approved. Available float
          uses the tier cap from <code>@norte/shared</code>.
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
