import { getAdminSession } from "@/lib/admin/session";
import { countPendingTopups } from "@/lib/admin/credit";
import { countPendingKyc } from "@/lib/admin/kyc";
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

export async function SidebarNav() {
  const session = await getAdminSession();
  const [kycBadge, topupBadge] = await Promise.all([badge(countPendingKyc), badge(countPendingTopups)]);

  return <Sidebar displayName={session?.displayName ?? "Admin"} kycBadge={kycBadge} topupBadge={topupBadge} />;
}
