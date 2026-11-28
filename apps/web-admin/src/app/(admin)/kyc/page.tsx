import { AdminHeader } from "@/components/admin/header";
import { KycQueueTable } from "@/components/kyc/kyc-queue-table";
import { Card, CardTitle } from "@/components/ui/card";
import { fetchKycDocumentsForRiders } from "@/lib/admin/kyc-documents";
import { fetchKycQueue } from "@/lib/admin/kyc";

export default async function KycPage() {
  let rows: Awaited<ReturnType<typeof fetchKycQueue>> = [];
  let documentsByRider: Awaited<ReturnType<typeof fetchKycDocumentsForRiders>> = new Map();
  let loadError: string | null = null;

  try {
    rows = await fetchKycQueue();
    documentsByRider = await fetchKycDocumentsForRiders(rows.map((r) => r.profileId));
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
        <p className="mb-2 text-xs text-slate-500">
          Rejected riders stay in this list so you can undo a mistake or approve them later.
        </p>
        <p className="text-sm text-slate-600">
          Review uploads from rider onboarding (bucket{" "}
          <code className="text-xs">kyc-documents</code>). Previews load via web-admin proxy with correct
          image type (F1.4).
        </p>
        {loadError ? (
          <div className="mt-4 rounded-xl bg-red-50 p-4 text-sm text-red-800">{loadError}</div>
        ) : (
          <KycQueueTable rows={rows} documentsByRider={documentsByRider} />
        )}
      </Card>
    </>
  );
}