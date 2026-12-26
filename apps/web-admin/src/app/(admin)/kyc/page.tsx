import { KycStatus } from "@norte/shared";

import { CircleX, FileClock, ShieldCheck, Undo2 } from "lucide-react";

import { AdminHeader } from "@/components/admin/header";
import { KycQueueTable } from "@/components/kyc/kyc-queue-table";
import { Card, CardTitle } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { fetchKycDocumentsForRiders, fetchRiderVehicleDetails } from "@/lib/admin/kyc-documents";
import { fetchKycReuseFlags } from "@/lib/admin/kyc-duplicates";
import { fetchKycQueue } from "@/lib/admin/kyc";
import { friendlyAdminError } from "@/lib/friendly-error";

export const metadata = { title: "KYC queue" };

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
    loadError = friendlyAdminError(e, "We couldn't load the review queue. Refresh the page to try again.");
  }

  const count = (status: string) => rows.filter((row) => row.kycStatus === status).length;

  return (
    <>
      <AdminHeader
        section="Trust"
        title="KYC queue"
        stats={
          loadError
            ? undefined
            : [
                {
                  label: "Waiting for review",
                  icon: FileClock,
                  value: String(count(KycStatus.Pending)),
                  note: "new or updated",
                  tone: count(KycStatus.Pending) > 0 ? "accent" : "default",
                },
                { label: "Sent back", icon: Undo2, value: String(count(KycStatus.Resubmit)), note: "waiting on the rider" },
                { label: "Rejected", icon: CircleX, value: String(count(KycStatus.Rejected)), note: "kept here so it can be undone" },
              ]
        }
      />
      <Card>
        <CardTitle icon={ShieldCheck} className="mb-1">Riders awaiting review</CardTitle>
        <p className="max-w-3xl text-xs text-ink-muted">
          Open a rider&apos;s photos to zoom, rotate and compare them side by side with what they
          typed. Approve every photo, then the rider. ID, license or plate numbers already held by
          another rider are blocked on submit; duplicate flags are extra hints. Rejected riders stay
          here so a mistake can be undone.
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
