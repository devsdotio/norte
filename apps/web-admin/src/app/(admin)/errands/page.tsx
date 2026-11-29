import { AdminHeader } from "@/components/admin/header";
import { ErrandsTable } from "@/components/errands/errands-table";
import { Card, CardTitle } from "@/components/ui/card";
import { fetchRecentErrands } from "@/lib/admin/errands";

export default async function ErrandsPage() {
  let rows: Awaited<ReturnType<typeof fetchRecentErrands>> = [];
  let loadError: string | null = null;

  try {
    rows = await fetchRecentErrands();
  } catch (e) {
    loadError =
      e instanceof Error
        ? e.message
        : "Could not load errands. Check SUPABASE_SERVICE_ROLE_KEY in .env.local.";
  }

  return (
    <>
      <AdminHeader section="Operations" title="Errands" />
      <Card>
        <CardTitle className="mb-1">Active &amp; recent errands</CardTitle>
        <p className="mb-2 text-xs text-slate-500">
          Latest {rows.length || 50} requests from <code>public.errands</code>, newest first.
          Status filters and re-dispatch land in a later pass.
        </p>

        {loadError ? (
          <div className="mt-4 rounded-xl bg-red-50 p-4 text-sm text-red-800">{loadError}</div>
        ) : (
          <ErrandsTable rows={rows} />
        )}
      </Card>
    </>
  );
}
