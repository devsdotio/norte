import { AdminHeader } from "@/components/admin/header";
import { KycQueueTable } from "@/components/kyc/kyc-queue-table";
import { Card, CardTitle } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { fetchKycDocumentsForRiders, fetchRiderVehicleDetails } from "@/lib/admin/kyc-documents";
import { fetchKycReuseFlags } from "@/lib/admin/kyc-duplicates";
import { fetchKycQueue } from "@/lib/admin/kyc";

export default async function KycPage() {
  let rows: Awaited<ReturnType<typeof fetchKycQueue>> = [];
  let documentsByRider: Awaited<ReturnType<typeof fetchKycDocumentsForRiders>> = new Map();
  let vehicleByRider: Awaited<ReturnType<typeof fetchRiderVehicleDetails>> = new Map();
  let reuseByRider: Awaited<ReturnType<typeof fetchKycReuseFlags>> = new Map();
  let loadError: string | null = null;

  try {
    rows = await fetchKycQueue();
    const riderIds = rows.map((row) => row.profileId);
    const [documents, vehicles, reuse] = await Promise.all([
      fetchKycDocumentsForRiders(riderIds),
      fetchRiderVehicleDetails(riderIds),
      fetchKycReuseFlags(riderIds),
    ]);
    documentsByRider = documents;
    vehicleByRider = vehicles;
    reuseByRider = reuse;
  } catch (e) {
    loadError =
      e instanceof Error
        ? e.message
        : "Could not load queue. Check SUPABASE_SERVICE_ROLE_KEY in apps/web-admin/.env.";
  }

  return (
    <>
      <AdminHeader section="Trust" title="KYC queue" />
      <Card>
        <CardTitle className="mb-1">Riders awaiting review</CardTitle>
        <p className="mb-2 text-xs text-ink-muted">
          Rejected riders stay in this list so you can undo a mistake. Undo the reject before approving.
        </p>
        <p className="text-sm text-ink-muted">
          Review each document (license front/back, OR, CR, government ID) and the unit details
          against what the rider typed. The verification selfie is taken in-app and must be
          compared to the license before you approve. A rider can only be approved once every
          required document is approved. A government ID, license or plate already held by another
          rider is blocked when the rider submits; the flags below are extra hints to check.
        </p>
        {loadError ? (
          <Notice tone="danger" title="Couldn't load the KYC queue" className="mt-4">
            {loadError}
          </Notice>
        ) : (
          <KycQueueTable
            rows={rows}
            documentsByRider={documentsByRider}
            vehicleByRider={vehicleByRider}
            reuseByRider={reuseByRider}
          />
        )}
      </Card>
    </>
  );
}
