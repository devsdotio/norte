import { NavPendingProvider, PendingMain } from "./navigation-pending";
import { SidebarNav } from "./sidebar-nav";

export function AdminShell({ children }: { children: React.ReactNode }) {
  return (
    <NavPendingProvider>
      <div className="flex min-h-screen gap-2.5 bg-surface p-2 lg:gap-3 lg:p-2.5">
        <SidebarNav />
        <PendingMain>{children}</PendingMain>
      </div>
    </NavPendingProvider>
  );
}
