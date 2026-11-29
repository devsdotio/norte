import { getAdminSession } from "@/lib/admin/session";
import { countPendingKyc } from "@/lib/admin/kyc";
import { Sidebar } from "./sidebar";

export async function SidebarNav() {
  const session = await getAdminSession();
  let kycBadge: number | undefined;
  try {
    const count = await countPendingKyc();
    kycBadge = count > 0 ? count : undefined;
  } catch {
    kycBadge = undefined;
  }

  return <Sidebar displayName={session?.displayName ?? "Admin"} kycBadge={kycBadge} />;
}