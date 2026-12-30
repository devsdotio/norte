import { getAdminSession } from "@/lib/admin/session";
import { countPendingTopups } from "@/lib/admin/credit";
import { fetchDeliveryFromCentavos } from "@/lib/admin/fares";
import { countPendingKyc } from "@/lib/admin/kyc";
import { countPendingRidePermits } from "@/lib/admin/rides";
import { Sidebar } from "./sidebar";

/** A waiting-count badge, or nothing when there is none or it can't be read. */
async function badge(count: () => Promise<number>): Promise<number | undefined> {
  try {
    const value = await count();
    return value > 0 ? value : undefined;
  } catch {
    return undefined;
  }
}

/** The zone's delivery fee, or null when it can't be read. */
async function deliveryFee(): Promise<number | null> {
  try {
    return await fetchDeliveryFromCentavos();
  } catch {
    return null;
  }
}

export async function SidebarNav() {
  const session = await getAdminSession();
  const [kycBadge, topupBadge, deliveryFromCentavos, ridePermitBadge] = await Promise.all([
    badge(countPendingKyc),
    badge(countPendingTopups),
    deliveryFee(),
    badge(countPendingRidePermits),
  ]);

  return (
    <Sidebar
      displayName={session?.displayName ?? "Admin"}
      kycBadge={kycBadge}
      topupBadge={topupBadge}
      ridePermitBadge={ridePermitBadge}
      deliveryFromCentavos={deliveryFromCentavos}
    />
  );
}
