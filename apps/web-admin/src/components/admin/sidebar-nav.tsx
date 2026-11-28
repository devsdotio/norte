import { countPendingKyc } from "@/lib/admin/kyc";
import { Sidebar } from "./sidebar";

export async function SidebarNav() {
  let kycBadge: number | undefined;
  try {
    const count = await countPendingKyc();
    kycBadge = count > 0 ? count : undefined;
  } catch {
    kycBadge = undefined;
  }

  return <Sidebar kycBadge={kycBadge} />;
}