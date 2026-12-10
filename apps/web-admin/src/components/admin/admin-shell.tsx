import { NavPendingProvider, PendingMain } from "./navigation-pending";
import { SidebarNav } from "./sidebar-nav";

export function AdminShell({ children }: { children: React.ReactNode }) {
  return (
    <NavPendingProvider>
      <div className="flex min-h-screen gap-3 bg-surface lg:gap-4">
        <SidebarNav />
        <PendingMain>{children}</PendingMain>
      </div>
    </NavPendingProvider>
  );
}
