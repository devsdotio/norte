import { FileBadge, Users } from "lucide-react";

import { AdminHeader } from "@/components/admin/header";
import { RidePermitQueue } from "@/components/rides/ride-permit-queue";
import { Notice } from "@/components/ui/notice";
import { fetchRidePermitQueue, type RidePermitQueueRider } from "@/lib/admin/rides";
import { friendlyAdminError } from "@/lib/friendly-error";

export const metadata = { title: "Ride permits" };

/** F4.1 — drivers' ride permits waiting for review (`admin_review_ride_permit`). Nobody can book a ride yet. */
export default async function RidePermitsPage() {
  let riders: RidePermitQueueRider[] = [];
  let loadError: string | null = null;

  try {
    riders = await fetchRidePermitQueue({ status: "pending" });
  } catch (e) {
    loadError = friendlyAdminError(e, "We couldn't load the ride permits. Refresh the page to try again.");
  }

  const permits = riders.reduce((sum, rider) => sum + rider.permits.length, 0);

  return (
    <>
      <AdminHeader
        section="Fleet"
        title="Ride permits"
        stats={
          loadError
            ? undefined
            : [
                {
                  label: "Permits waiting",
                  icon: FileBadge,
                  value: String(permits),
                  note: "new or re-uploaded",
                  tone: permits > 0 ? "accent" : "default",
                },
                { label: "Riders", icon: Users, value: String(riders.length), note: "with permits to review" },
              ]
        }
      />
      {loadError ? (
        <Notice tone="danger" title="Couldn't load ride permits">
          {loadError}
        </Notice>
      ) : (
        <RidePermitQueue riders={riders} />
      )}
    </>
  );
}
