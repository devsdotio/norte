import { AdminHeader } from "@/components/admin/header";
import { KycQueueTable } from "@/components/kyc/kyc-queue-table";
import { Card, CardTitle } from "@/components/ui/card";
import { fetchKycQueue } from "@/lib/admin/kyc";

export default async function KycPage() {
  let rows: Awaited<ReturnType<typeof fetchKycQueue>> = [];
  let loadError: string | null = null;

  try {
    rows = await fetchKycQueue();
  } catch (e) {
    loadError =
      e instanceof Error
        ? e.message
        : "Could not load queue. Check SUPABASE_SERVICE_ROLE_KEY in .env.local.";
  }

  return (
    <>
      <AdminHeader section="Trust" title="KYC queue" />
      <Card>
        <CardTitle className="mb-1">Riders awaiting review</CardTitle>
        <p className="text-sm text-slate-600">
          Sprint 1 pilot: admin approves rider profiles so they appear in matching (F1.4, F7.4).
          Document storage comes next.
        </p>
        {loadError ? (
          <div className="mt-4 rounded-xl bg-red-50 p-4 text-sm text-red-800">{loadError}</div>
        ) : (
          <KycQueueTable rows={rows} />
        )}
      </Card>
    </>
  );
}